import type { OmdbResponse } from "./client.js";

function parseOmdbNumber(value: string | undefined): number | undefined {
  if (!value || value === "N/A") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Maps OMDb's raw string fields (which use the "N/A" sentinel for missing
 * data) into our numeric shape. imdbRating is on the same 0-10 scale as
 * TMDb's rating; Metascore is 0-100 and not directly comparable to it.
 */
export function toImdbScores(raw: OmdbResponse | undefined): { imdbRating?: number; metascore?: number } {
  return {
    imdbRating: parseOmdbNumber(raw?.imdbRating),
    metascore: parseOmdbNumber(raw?.Metascore),
  };
}
