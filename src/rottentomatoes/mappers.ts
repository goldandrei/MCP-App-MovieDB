import type { RottenTomatoesHit, RottenTomatoesRawData } from "./client.js";

/**
 * Picks the right Algolia hit for a movie lookup: filters to type "movie"
 * (the index also carries TV shows), prefers an exact (case/whitespace
 * insensitive) title match over a partial one, and narrows by year among
 * exact matches when given (e.g. disambiguating the 1999 "Fight Club" from
 * an unrelated 2023 movie of the same name). Falls back to Algolia's own
 * top-ranked hit — its relevance ranking substitutes for the popularity
 * signal TMDb's equivalent (selectTitleMatch) uses, which Algolia hits don't carry.
 */
export function selectRottenTomatoesMatch(hits: RottenTomatoesHit[], title: string, year?: string): RottenTomatoesHit | undefined {
  const movies = hits.filter((hit) => hit.type === "movie");
  const normalizedTitle = title.trim().toLocaleLowerCase();
  const exactMatches = movies.filter((hit) => hit.title.trim().toLocaleLowerCase() === normalizedTitle);
  const pool = exactMatches.length > 0 ? exactMatches : movies;
  if (year !== undefined) {
    const yearMatch = pool.find((hit) => String(hit.releaseYear) === year);
    if (yearMatch) return yearMatch;
  }
  return pool[0];
}

function parseRtNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Maps Rotten Tomatoes' raw score sub-objects into our numeric shape. Both fields are 0-100. */
export function toRottenTomatoesScores(raw: RottenTomatoesRawData | undefined): { tomatometerScore?: number; audienceScore?: number } {
  return {
    tomatometerScore: parseRtNumber(raw?.criticsScore?.score),
    audienceScore: parseRtNumber(raw?.audienceScore?.score),
  };
}
