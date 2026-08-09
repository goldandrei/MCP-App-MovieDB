import { tmdbGet, isTmdbConfigurationError } from "./client.js";
import { buildDiscoverParams, type DiscoverFilters } from "./queryBuilder.js";
import {
  selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, extractYear, isFutureRelease, toWatchProviders, hasReleaseData, sortCollectionParts,
  type TmdbMovieSummary, type TmdbMovieDetail, type TmdbWatchProvidersRegion, type CollectionSort,
} from "./mappers.js";
import { resolveGenreId, listGenreNames } from "./genres.js";
import { resolvePersonId } from "./people.js";
import { fetchOmdbData } from "../omdb/client.js";
import { toImdbScores } from "../omdb/mappers.js";
import { fetchRottenTomatoesData } from "../rottentomatoes/client.js";
import { toRottenTomatoesScores } from "../rottentomatoes/mappers.js";
import type { MovieDetail, MovieSummary, WatchProviders } from "../data/movie.js";

export type DiscoverPage = { results: TmdbMovieSummary[]; total_pages: number };

/**
 * Pure decision step for `discoverMovies`'s pagination loop: given what's been
 * collected so far and the page that was just fetched, returns the merged
 * accumulator plus whether the loop should stop (limit reached, `total_pages`
 * exhausted, or the page came back empty).
 */
export function accumulateDiscoverPage(
  collected: TmdbMovieSummary[],
  page: number,
  data: DiscoverPage,
  limit: number,
): { collected: TmdbMovieSummary[]; done: boolean } {
  const merged = [...collected, ...data.results];
  const done = merged.length >= limit || page >= data.total_pages || data.results.length === 0;
  return { collected: merged, done };
}

/**
 * Drives the pagination loop off the *unfiltered* page (so a page that
 * happens to filter down to nothing doesn't get misread as "TMDb is out of
 * results"), while separately accumulating only the entries that pass
 * `filter` for the final list. A filtered feed may end up returning fewer
 * than `limit` if some fetched pages' entries mostly get filtered out —
 * an acceptable trade-off over re-fetching further pages just to compensate.
 */
async function paginate(
  fetchPage: (page: number) => Promise<DiscoverPage>,
  limit: number,
  filter: (raw: TmdbMovieSummary) => boolean = () => true,
): Promise<MovieSummary[]> {
  let rawCollected: TmdbMovieSummary[] = [];
  let filteredCollected: TmdbMovieSummary[] = [];
  let page = 1;
  for (;;) {
    const data = await fetchPage(page);
    filteredCollected = [...filteredCollected, ...data.results.filter(filter)];
    const step = accumulateDiscoverPage(rawCollected, page, data, limit);
    rawCollected = step.collected;
    if (step.done) break;
    page += 1;
  }
  return filteredCollected.slice(0, limit).map(toMovieSummary);
}

export async function discoverMovies(filters: Omit<DiscoverFilters, "page">, limit: number): Promise<MovieSummary[]> {
  return paginate((page) => tmdbGet<DiscoverPage>("/discover/movie", buildDiscoverParams({ ...filters, page })), limit);
}

export type DiscoverCriteria = {
  genre?: string;
  person?: string;
  sortBy: "popularity" | "rating" | "newest" | "oldest";
  minYear?: number;
  maxYear?: number;
  limit: number;
};

export type DiscoverCriteriaResult =
  | { ok: true; movies: MovieSummary[] }
  | { ok: false; error: string };

/**
 * Shared genre/person-name resolution + discover call, used by both
 * search-movies and shortlist-movies' criteria-based candidate gathering —
 * a single source of truth so the two tools can't silently drift in how
 * they interpret the same filter shape.
 */
export async function discoverMoviesByCriteria(criteria: DiscoverCriteria): Promise<DiscoverCriteriaResult> {
  let genreId: number | undefined;
  if (criteria.genre) {
    genreId = resolveGenreId(criteria.genre);
    if (genreId === undefined) {
      return { ok: false, error: `Unknown genre "${criteria.genre}". Valid genres: ${listGenreNames().join(", ")}.` };
    }
  }
  let personId: number | undefined;
  if (criteria.person) {
    personId = await resolvePersonId(criteria.person);
    if (personId === undefined) {
      return { ok: false, error: `No person found matching "${criteria.person}".` };
    }
  }
  const movies = await discoverMovies(
    { genreId, personId, sortBy: criteria.sortBy, minYear: criteria.minYear, maxYear: criteria.maxYear },
    criteria.limit,
  );
  return { ok: true, movies };
}

export async function getSimilarMovies(movieId: number, limit: number): Promise<MovieSummary[]> {
  return paginate((page) => tmdbGet<DiscoverPage>(`/movie/${movieId}/recommendations`, { page: String(page) }), limit);
}

export async function getTrendingMovies(timeWindow: "day" | "week", limit: number): Promise<MovieSummary[]> {
  return paginate((page) => tmdbGet<DiscoverPage>(`/trending/movie/${timeWindow}`, { page: String(page) }), limit);
}

export async function getNowPlayingMovies(region: string, limit: number): Promise<MovieSummary[]> {
  return paginate((page) => tmdbGet<DiscoverPage>("/movie/now_playing", { region, page: String(page) }), limit);
}

export async function getUpcomingMovies(region: string, limit: number): Promise<MovieSummary[]> {
  return paginate(
    (page) => tmdbGet<DiscoverPage>("/movie/upcoming", { region, page: String(page) }),
    limit,
    (raw) => isFutureRelease(raw.release_date),
  );
}

export async function getWatchProviders(movieId: number, movieTitle: string, region: string): Promise<WatchProviders> {
  const data = await tmdbGet<{ results: Record<string, TmdbWatchProvidersRegion> }>(`/movie/${movieId}/watch/providers`);
  return toWatchProviders(data.results[region], movieTitle, region);
}

export async function searchMovieByTitle(title: string, year?: number): Promise<number | undefined> {
  const { results } = await tmdbGet<{ results: Array<{ id: number; title: string; popularity: number; release_date?: string | null }> }>("/search/movie", { query: title });
  return selectTitleMatch(results, title, year)?.id;
}

/**
 * `includeCriticScores` is opt-in (default false) rather than always-on:
 * this function is shared by resolveShortlistEntry (fans out to up to 25
 * movies per shortlist-movies call) and where-to-watch (only needs the
 * title) — enriching every call with OMDb/Rotten Tomatoes would burn
 * through OMDb's free-tier quota and hammer Rotten Tomatoes for data those
 * callers throw away. Only get-movie-details actually surfaces these
 * fields, so only it opts in. OMDb and Rotten Tomatoes are fetched in
 * parallel — both depend only on fields already on `raw` (imdb_id, title,
 * release_date), with no dependency between the two calls.
 */
export async function getMovieById(id: number, includeCriticScores = false): Promise<MovieDetail | undefined> {
  const raw = await tmdbGet<TmdbMovieDetail>(`/movie/${id}`, { append_to_response: "credits" });
  if (!raw) return undefined;
  if (!includeCriticScores) return toMovieDetail(raw);
  const [omdbData, rtData] = await Promise.all([
    fetchOmdbData(raw.imdb_id),
    fetchRottenTomatoesData(raw.title, extractYear(raw.release_date)),
  ]);
  return { ...toMovieDetail(raw), ...toImdbScores(omdbData), ...toRottenTomatoesScores(rtData) };
}

export async function findCollection(name: string): Promise<{ id: number; name: string } | undefined> {
  const { results } = await tmdbGet<{ results: Array<{ id: number; name: string }> }>("/search/collection", { query: name });
  return results[0];
}

export async function getCollectionMovies(collectionId: number, sortBy: CollectionSort, limit: number): Promise<MovieSummary[]> {
  const data = await tmdbGet<{ parts: TmdbMovieSummary[] }>(`/collection/${collectionId}`);
  const sorted = sortCollectionParts(data.parts.filter(hasReleaseData), sortBy);
  return sorted.slice(0, limit).map(toMovieSummary);
}

export type ShortlistEntryInput = { movie_id?: number; title?: string; year?: number };

/**
 * Resolves one shortlist entry to a full movie summary. Returns undefined
 * (rather than throwing) when the entry has neither a usable movie_id nor a
 * title, when title/id resolution comes up empty, or when TMDb itself fails
 * for this one entry (e.g. a stale/invalid movie_id 404s) — the caller is
 * responsible for treating that as "skip this one", not a fatal error. A
 * genuine server-configuration error (missing/invalid TMDB_API_KEY) still
 * propagates so it can surface to the operator.
 */
export async function resolveShortlistEntry(entry: ShortlistEntryInput): Promise<MovieSummary | undefined> {
  try {
    let movieId = entry.movie_id;
    if (movieId === undefined) {
      if (!entry.title) return undefined;
      movieId = await searchMovieByTitle(entry.title, entry.year);
      if (movieId === undefined) return undefined;
    }
    const movie = await getMovieById(movieId);
    return movie ? toMovieSummaryFromDetail(movie) : undefined;
  } catch (error) {
    if (isTmdbConfigurationError(error)) throw error;
    return undefined;
  }
}
