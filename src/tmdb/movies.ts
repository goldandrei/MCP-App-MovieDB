import { tmdbGet } from "./client.js";
import { buildDiscoverParams, type DiscoverFilters } from "./queryBuilder.js";
import { selectTitleMatch, toMovieSummary, toMovieDetail, type TmdbMovieSummary, type TmdbMovieDetail } from "./mappers.js";
import type { MovieDetail, MovieSummary } from "../data/movie.js";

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

async function paginate(fetchPage: (page: number) => Promise<DiscoverPage>, limit: number): Promise<MovieSummary[]> {
  let collected: TmdbMovieSummary[] = [];
  let page = 1;
  for (;;) {
    const data = await fetchPage(page);
    const step = accumulateDiscoverPage(collected, page, data, limit);
    collected = step.collected;
    if (step.done) break;
    page += 1;
  }
  return collected.slice(0, limit).map(toMovieSummary);
}

export async function discoverMovies(filters: Omit<DiscoverFilters, "page">, limit: number): Promise<MovieSummary[]> {
  return paginate((page) => tmdbGet<DiscoverPage>("/discover/movie", buildDiscoverParams({ ...filters, page })), limit);
}

export async function getSimilarMovies(movieId: number, limit: number): Promise<MovieSummary[]> {
  return paginate((page) => tmdbGet<DiscoverPage>(`/movie/${movieId}/recommendations`, { page: String(page) }), limit);
}

export async function searchMovieByTitle(title: string): Promise<number | undefined> {
  const { results } = await tmdbGet<{ results: Array<{ id: number; title: string; popularity: number }> }>("/search/movie", { query: title });
  return selectTitleMatch(results, title)?.id;
}

export async function getMovieById(id: number): Promise<MovieDetail | undefined> {
  const raw = await tmdbGet<TmdbMovieDetail>(`/movie/${id}`, { append_to_response: "credits" });
  return raw ? toMovieDetail(raw) : undefined;
}
