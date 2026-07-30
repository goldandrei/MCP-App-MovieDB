import { genreNamesFromIds } from "./genres.js";
import type { MovieDetail, MovieSummary, WatchProviders } from "../data/movie.js";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

export type TmdbMovieSummary = {
  id: number;
  title: string;
  release_date?: string | null;
  vote_average?: number | null;
  genre_ids?: number[];
  poster_path?: string | null;
  overview?: string | null;
};

export type TmdbMovieDetail = {
  id: number;
  title: string;
  release_date?: string | null;
  runtime?: number | null;
  overview?: string | null;
  genres?: Array<{ name: string }>;
  poster_path?: string | null;
  vote_average?: number | null;
  imdb_id?: string | null;
  credits?: {
    cast?: Array<{ name: string; order?: number }>;
    crew?: Array<{ name: string; job?: string }>;
  };
};

export function imdbUrl(imdbId: string | null | undefined): string | undefined {
  return imdbId ? `https://www.imdb.com/title/${imdbId}/` : undefined;
}

export function posterUrl(path: string | null | undefined, size: "w342" | "w500"): string | undefined {
  return path ? `${TMDB_IMAGE_BASE}/${size}${path}` : undefined;
}

export function providerLogoUrl(path: string | null | undefined): string | undefined {
  return path ? `${TMDB_IMAGE_BASE}/w45${path}` : undefined;
}

/** True only for a release date strictly after `today` — excludes both past and same-day releases. */
export function isFutureRelease(releaseDate: string | null | undefined, today: Date = new Date()): boolean {
  if (!releaseDate) return false;
  return releaseDate > today.toISOString().slice(0, 10);
}

/**
 * Filters out placeholder entries TMDb collections sometimes include for an
 * announced-but-unscheduled sequel/reboot (empty release_date, zero votes) —
 * they'd otherwise show up as a nonsense zero-rated, year-less list entry.
 */
export function hasReleaseData(raw: { release_date?: string | null }): boolean {
  return Boolean(raw.release_date);
}

export type CollectionSort = "popularity" | "rating" | "newest" | "oldest";

/** Sorts a collection's movies client-side — TMDb returns a franchise's parts unsorted. */
export function sortCollectionParts<T extends { vote_average?: number | null; popularity?: number | null; release_date?: string | null }>(
  parts: T[],
  sortBy: CollectionSort,
): T[] {
  const sorted = [...parts];
  switch (sortBy) {
    case "popularity": return sorted.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    case "rating": return sorted.sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0));
    case "newest": return sorted.sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
    case "oldest": return sorted.sort((a, b) => (a.release_date ?? "").localeCompare(b.release_date ?? ""));
  }
}

export function extractYear(releaseDate: string | null | undefined): string | undefined {
  return releaseDate && releaseDate.length >= 4 ? releaseDate.slice(0, 4) : undefined;
}

export function roundRating(voteAverage: number | null | undefined): number | undefined {
  return typeof voteAverage === "number" ? Math.round(voteAverage * 10) / 10 : undefined;
}

export function selectBestMatch<T extends { popularity: number }>(results: T[]): T | undefined {
  if (results.length === 0) return undefined;
  return results.reduce((best, candidate) => (candidate.popularity > best.popularity ? candidate : best));
}

/**
 * Like {@link selectBestMatch}, but for title lookups: an exact (case/whitespace
 * insensitive) title match is always preferred over a more popular partial match
 * (e.g. searching "Giant" must not resolve to "Jack the Giant Slayer" just because
 * it's more popular). Falls back to popularity-based selection when no exact match
 * exists, and breaks ties among multiple exact matches (e.g. a remake) by popularity —
 * unless `year` is given and one of the exact matches was released that year, which
 * takes priority over popularity (e.g. disambiguating "Highlander" 1986 from its
 * lower-popularity sequels/reboots that share the exact same title).
 */
export function selectTitleMatch<T extends { title: string; popularity: number; release_date?: string | null }>(
  results: T[],
  query: string,
  year?: number,
): T | undefined {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const exactMatches = results.filter((candidate) => candidate.title.trim().toLocaleLowerCase() === normalizedQuery);
  const pool = exactMatches.length > 0 ? exactMatches : results;
  if (year !== undefined) {
    const yearMatches = pool.filter((candidate) => candidate.release_date?.startsWith(String(year)));
    if (yearMatches.length > 0) return selectBestMatch(yearMatches);
  }
  return selectBestMatch(pool);
}

export function toMovieSummary(raw: TmdbMovieSummary): MovieSummary {
  return {
    id: raw.id,
    title: raw.title,
    year: extractYear(raw.release_date),
    rating: roundRating(raw.vote_average),
    genres: genreNamesFromIds(raw.genre_ids ?? []),
    posterUrl: posterUrl(raw.poster_path, "w342"),
    overview: raw.overview ?? undefined,
  };
}

export type TmdbWatchProvider = { provider_id: number; provider_name: string; logo_path?: string | null };
export type TmdbWatchProvidersRegion = {
  flatrate?: TmdbWatchProvider[];
  rent?: TmdbWatchProvider[];
  buy?: TmdbWatchProvider[];
  free?: TmdbWatchProvider[];
};

// TMDb's watch/providers response never includes a per-provider deep link (only
// a generic aggregator page for the whole region), so this maps TMDb's stable
// provider_id (verified against real API responses) to that provider's own
// search page for well-known services. Providers outside this small, verified
// set are left without a link rather than guessing an unverified URL pattern.
const PROVIDER_SEARCH_URL: Record<number, (title: string) => string> = {
  8: (title) => `https://www.netflix.com/search?q=${encodeURIComponent(title)}`,
  10: (title) => `https://www.amazon.com/s?k=${encodeURIComponent(title)}&i=instant-video`,
  2: (title) => `https://tv.apple.com/search?term=${encodeURIComponent(title)}`,
  3: (title) => `https://play.google.com/store/search?q=${encodeURIComponent(title)}&c=movies`,
  192: (title) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} movie`)}`,
};

export function providerSearchUrl(providerId: number, movieTitle: string): string | undefined {
  return PROVIDER_SEARCH_URL[providerId]?.(movieTitle);
}

function mapProviders(providers: TmdbWatchProvider[] | undefined, movieTitle: string): WatchProviders["flatrate"] {
  return (providers ?? []).map((provider) => ({
    name: provider.provider_name,
    logoUrl: providerLogoUrl(provider.logo_path),
    searchUrl: providerSearchUrl(provider.provider_id, movieTitle),
  }));
}

export function toWatchProviders(raw: TmdbWatchProvidersRegion | undefined, movieTitle: string, region: string): WatchProviders {
  return {
    movieTitle,
    region,
    flatrate: mapProviders(raw?.flatrate, movieTitle),
    rent: mapProviders(raw?.rent, movieTitle),
    buy: mapProviders(raw?.buy, movieTitle),
    free: mapProviders(raw?.free, movieTitle),
  };
}

export function toMovieDetail(raw: TmdbMovieDetail): MovieDetail {
  const director = raw.credits?.crew?.find((member) => member.job === "Director")?.name;
  const cast = [...(raw.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
    .slice(0, 5)
    .map((member) => member.name);
  return {
    id: raw.id,
    title: raw.title,
    year: extractYear(raw.release_date),
    rating: roundRating(raw.vote_average),
    runtimeMinutes: raw.runtime ?? undefined,
    genres: (raw.genres ?? []).map((genre) => genre.name),
    director,
    cast,
    overview: raw.overview ?? undefined,
    posterUrl: posterUrl(raw.poster_path, "w500"),
    imdbUrl: imdbUrl(raw.imdb_id),
  };
}

export function toMovieSummaryFromDetail(detail: MovieDetail): MovieSummary {
  return {
    id: detail.id,
    title: detail.title,
    year: detail.year,
    rating: detail.rating,
    genres: detail.genres,
    posterUrl: detail.posterUrl,
    overview: detail.overview,
  };
}

/** Keeps the first occurrence of each `id`, preserving order — used to collapse duplicate entries in a shortlist. */
export function dedupeById<T extends { id: number }>(items: T[]): T[] {
  const seen = new Set<number>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}
