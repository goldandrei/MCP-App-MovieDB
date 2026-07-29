import { tmdbGet } from "./client.js";
import { buildDiscoverParams, type DiscoverFilters } from "./queryBuilder.js";
import { selectBestMatch, toMovieSummary, toMovieDetail, type TmdbMovieSummary, type TmdbMovieDetail } from "./mappers.js";
import type { MovieDetail, MovieSummary } from "../data/movie.js";

export async function discoverMovies(filters: Omit<DiscoverFilters, "page">, limit: number): Promise<MovieSummary[]> {
  const collected: TmdbMovieSummary[] = [];
  let page = 1;
  while (collected.length < limit) {
    const params = buildDiscoverParams({ ...filters, page });
    const data = await tmdbGet<{ results: TmdbMovieSummary[]; total_pages: number }>("/discover/movie", params);
    collected.push(...data.results);
    if (page >= data.total_pages || data.results.length === 0) break;
    page += 1;
  }
  return collected.slice(0, limit).map(toMovieSummary);
}

export async function searchMovieByTitle(title: string): Promise<number | undefined> {
  const { results } = await tmdbGet<{ results: Array<{ id: number; title: string; popularity: number }> }>("/search/movie", { query: title });
  return selectBestMatch(results)?.id;
}

export async function getMovieById(id: number): Promise<MovieDetail | undefined> {
  const raw = await tmdbGet<TmdbMovieDetail>(`/movie/${id}`, { append_to_response: "credits" });
  return raw ? toMovieDetail(raw) : undefined;
}
