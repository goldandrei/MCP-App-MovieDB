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
 * exists, and breaks ties among multiple exact matches (e.g. a remake) by popularity.
 */
export function selectTitleMatch<T extends { title: string; popularity: number }>(results: T[], query: string): T | undefined {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const exactMatches = results.filter((candidate) => candidate.title.trim().toLocaleLowerCase() === normalizedQuery);
  return exactMatches.length > 0 ? selectBestMatch(exactMatches) : selectBestMatch(results);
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
  link?: string;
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
    link: raw?.link,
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
