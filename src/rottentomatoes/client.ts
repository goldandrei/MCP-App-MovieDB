import { selectRottenTomatoesMatch } from "./mappers.js";

export type RottenTomatoesHit = {
  title: string;
  vanity: string;
  rtId: number;
  type: string;
  releaseYear?: number;
};

export type RottenTomatoesRawData = {
  criticsScore?: { score?: string };
  audienceScore?: { score?: string };
};

// These are Rotten Tomatoes' own public, search-only search-page credentials
// (the same ones any browser loading rottentomatoes.com/search receives) —
// not an operator secret. If RT rotates this key or renames the "content_rt"
// index, every lookup will start failing (silently, via the normal
// graceful-degradation path below) until this is updated in code.
const ALGOLIA_APP_ID = "79FRDP12PN";
const ALGOLIA_SEARCH_KEY = "175588f6e5f8319b27702e4cc4013561";
const ALGOLIA_QUERY_URL = `https://${ALGOLIA_APP_ID}-dsn.algolia.net/1/indexes/content_rt/query`;
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const REVIEWS_DATA_PATTERN = /<script type="application\/json" data-json="reviewsData">(.*?)<\/script>/s;

async function searchRottenTomatoesSlug(title: string, year: string | undefined): Promise<string | undefined> {
  try {
    const response = await fetch(ALGOLIA_QUERY_URL, {
      method: "POST",
      headers: {
        "X-Algolia-Application-Id": ALGOLIA_APP_ID,
        "X-Algolia-API-Key": ALGOLIA_SEARCH_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: title, hitsPerPage: 5 }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`Rotten Tomatoes search failed (${response.status}) for "${title}"`);
      return undefined;
    }
    const data = await response.json() as { hits: RottenTomatoesHit[] };
    return selectRottenTomatoesMatch(data.hits, title, year)?.vanity;
  } catch (error) {
    console.error("Rotten Tomatoes search failed", error);
    return undefined;
  }
}

/**
 * Fetches Rotten Tomatoes' critics/audience scores for one movie, by title
 * (and optional year, to disambiguate a same-titled remake/reboot — RT has
 * no stable id we already know, unlike OMDb's imdb_id lookup). RT is optional
 * enrichment, not a hard dependency — every failure mode (no Algolia match,
 * network error, non-2xx, missing/malformed reviewsData block) returns
 * undefined rather than throwing, so a problem here can never fail the
 * caller's request.
 */
export async function fetchRottenTomatoesData(title: string, year: string | undefined): Promise<RottenTomatoesRawData | undefined> {
  const vanity = await searchRottenTomatoesSlug(title, year);
  if (!vanity) return undefined;
  try {
    const response = await fetch(`https://www.rottentomatoes.com/m/${encodeURIComponent(vanity)}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`Rotten Tomatoes page fetch failed (${response.status}) for "${vanity}"`);
      return undefined;
    }
    const html = await response.text();
    const match = html.match(REVIEWS_DATA_PATTERN);
    if (!match) {
      console.error(`Rotten Tomatoes reviewsData block not found for "${vanity}"`);
      return undefined;
    }
    return JSON.parse(match[1]) as RottenTomatoesRawData;
  } catch (error) {
    console.error("Rotten Tomatoes page fetch failed", error);
    return undefined;
  }
}
