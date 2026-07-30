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
  const best = (() => {
    if (year !== undefined) {
      const yearMatch = pool.find((hit) => String(hit.releaseYear) === year);
      if (yearMatch) return yearMatch;
    }
    return pool[0];
  })();
  if (best === undefined || !isCorroborated(best, normalizedTitle, year)) return undefined;
  return best;
}

/**
 * Final corroboration gate: RT has no shared id with our TMDb-resolved movie
 * (unlike OMDb's exact imdb_id lookup), so an uncorroborated "best" candidate
 * from the selection logic above could still be a different film entirely.
 * Accept it only if its title matches exactly, or its release year is within
 * ±1 of the requested year (to absorb festival-vs-wide-release date drift) —
 * otherwise the score is omitted via the same graceful-degradation path used
 * for every other RT failure mode.
 */
function isCorroborated(hit: RottenTomatoesHit, normalizedTitle: string, year?: string): boolean {
  const titleMatches = hit.title.trim().toLocaleLowerCase() === normalizedTitle;
  if (titleMatches) return true;
  if (year === undefined || hit.releaseYear === undefined) return false;
  return Math.abs(hit.releaseYear - Number(year)) <= 1;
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
