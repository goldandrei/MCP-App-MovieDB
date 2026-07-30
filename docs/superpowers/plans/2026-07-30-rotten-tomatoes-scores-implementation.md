# Rotten Tomatoes Scores Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add real Rotten Tomatoes Tomatometer (critics) and audience score to `get-movie-details`, alongside the TMDb rating and OMDb's IMDb rating/Metascore already shipped.

**Architecture:** A new `src/rottentomatoes/` module (mirroring the existing `src/omdb/` client+mappers split) resolves a movie's title/year to an RT page via a public Algolia search index, then fetches that page and extracts a server-rendered JSON block containing both scores. `getMovieById`'s existing `includeCriticScores` flag now fetches OMDb and Rotten Tomatoes data in parallel.

**Tech Stack:** TypeScript, Zod, `node:test` for unit tests, Algolia REST API (public search-only key), plain HTTP fetch against rottentomatoes.com (no headless browser).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-07-30-rotten-tomatoes-scores-design.md`.
- **`get-movie-details` only**, via the existing `includeCriticScores` flag on `getMovieById` — no other tool is touched.
- **No new env var or config.** The Algolia App ID (`79FRDP12PN`) and public search-only key (`175588f6e5f8319b27702e4cc4013561`) are hardcoded constants — they are not operator secrets, they're the same public credentials any browser loading rottentomatoes.com's search already receives.
- Every failure mode — no Algolia hit, Algolia network error/non-2xx, the page fetch failing/non-2xx, the `reviewsData` script tag missing or its JSON failing to parse — returns `undefined` and is logged via `console.error`, **never thrown**. `get-movie-details` must never fail because of Rotten Tomatoes.
- `tomatometerScore` and `audienceScore` are both 0-100 scale (same as `metascore`, distinct from the 0-10 `rating`/`imdbRating` scale).
- `fetchOmdbData` and `fetchRottenTomatoesData` run in **parallel** via `Promise.all` inside `getMovieById`'s `includeCriticScores` branch — not sequential.
- The RT page fetch uses a realistic, static `User-Agent` header (never rotated/randomized) — plain client identification, not evasion tooling.
- ESM imports use explicit `.js` extensions even from `.ts`/`.tsx` source (existing convention throughout `src/`).
- Pure logic (`selectRottenTomatoesMatch`, `toRottenTomatoesScores`) is unit-tested (`node:test`/`node:assert/strict`, matching `tests/omdb.test.ts`'s style). Code that calls a live network API directly (`fetchRottenTomatoesData`, including its internal Algolia search step) is **not** unit-tested — verified manually against the live site instead, matching this codebase's established convention (see `README.md`).

---

### Task 1: Rotten Tomatoes client + mapper (pure, testable in isolation)

**Files:**
- Create: `src/rottentomatoes/client.ts`
- Create: `src/rottentomatoes/mappers.ts`
- Test: `tests/rottentomatoes.test.ts`

**Interfaces:**
- Produces: `RottenTomatoesHit` type, `RottenTomatoesRawData` type, and `fetchRottenTomatoesData(title: string, year: string | undefined): Promise<RottenTomatoesRawData | undefined>` (`src/rottentomatoes/client.ts`) — consumed by Task 2's `getMovieById`.
- Produces: `selectRottenTomatoesMatch(hits: RottenTomatoesHit[], title: string, year?: string): RottenTomatoesHit | undefined` and `toRottenTomatoesScores(raw: RottenTomatoesRawData | undefined): { tomatometerScore?: number; audienceScore?: number }` (`src/rottentomatoes/mappers.ts`) — `toRottenTomatoesScores` is consumed by Task 2's `getMovieById`; `selectRottenTomatoesMatch` is consumed internally by this task's own `client.ts`.

- [ ] **Step 1: Write the failing tests**

Create `tests/rottentomatoes.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { selectRottenTomatoesMatch, toRottenTomatoesScores } from "../src/rottentomatoes/mappers.js";
import type { RottenTomatoesHit } from "../src/rottentomatoes/client.js";

test("selectRottenTomatoesMatch prefers an exact title match among movie-type hits", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Female Fight Club", vanity: "female_fight_squad", rtId: 771474908, type: "tv", releaseYear: 2016 },
    { title: "Fight Club", vanity: "fight_club", rtId: 13153, type: "movie", releaseYear: 1999 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club")?.vanity, "fight_club");
});

test("selectRottenTomatoesMatch filters out tv hits, keeping only movies", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Fight Club", vanity: "fight_club_the_series", rtId: 1, type: "tv", releaseYear: 1999 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club"), undefined);
});

test("selectRottenTomatoesMatch disambiguates same-titled movies by year (the real \"Fight Club\" 1999 vs 2023 case)", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Fight Club", vanity: "fight_club", rtId: 13153, type: "movie", releaseYear: 1999 },
    { title: "Fight Club", vanity: "fight_club_2023", rtId: 900043194, type: "movie", releaseYear: 2023 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club", "2023")?.vanity, "fight_club_2023");
});

test("selectRottenTomatoesMatch falls back to Algolia's own top-ranked hit when no year is given or no year matches", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Fight Club", vanity: "fight_club", rtId: 13153, type: "movie", releaseYear: 1999 },
    { title: "Fight Club", vanity: "fight_club_2023", rtId: 900043194, type: "movie", releaseYear: 2023 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club")?.vanity, "fight_club");
});

test("selectRottenTomatoesMatch returns undefined for an empty hit list", () => {
  assert.equal(selectRottenTomatoesMatch([], "Fight Club"), undefined);
});

test("toRottenTomatoesScores parses valid score strings", () => {
  const scores = toRottenTomatoesScores({ criticsScore: { score: "81" }, audienceScore: { score: "96" } });
  assert.deepEqual(scores, { tomatometerScore: 81, audienceScore: 96 });
});

test("toRottenTomatoesScores maps missing score sub-objects to undefined", () => {
  const scores = toRottenTomatoesScores({});
  assert.deepEqual(scores, { tomatometerScore: undefined, audienceScore: undefined });
});

test("toRottenTomatoesScores returns both fields undefined when the fetch failed or was skipped", () => {
  const scores = toRottenTomatoesScores(undefined);
  assert.deepEqual(scores, { tomatometerScore: undefined, audienceScore: undefined });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL — `../src/rottentomatoes/mappers.js` and `../src/rottentomatoes/client.js` do not exist yet (module resolution error via `tsx --test`).

- [ ] **Step 3: Implement `src/rottentomatoes/client.ts`**

```ts
import { selectRottenTomatoesMatch } from "./mappers.js";

export type RottenTomatoesHit = {
  title: string;
  vanity: string;
  rtId: number;
  type: "movie" | "tv";
  releaseYear?: number;
};

export type RottenTomatoesRawData = {
  criticsScore?: { score?: string };
  audienceScore?: { score?: string };
};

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
    const response = await fetch(`https://www.rottentomatoes.com/m/${vanity}`, {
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
```

`client.ts` imports `selectRottenTomatoesMatch` from `mappers.ts`, and `mappers.ts` (Step 4) imports only *types* back from `client.ts` — types are erased at compile time, so this is not a runtime circular dependency.

- [ ] **Step 4: Implement `src/rottentomatoes/mappers.ts`**

```ts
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
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test`
Expected: PASS (all 8 new tests in `tests/rottentomatoes.test.ts`, plus the existing 60 unchanged).

- [ ] **Step 6: Commit**

```bash
git add src/rottentomatoes/client.ts src/rottentomatoes/mappers.ts tests/rottentomatoes.test.ts
git commit -m "feat: add Rotten Tomatoes client and score mapper"
```

---

### Task 2: Wire Rotten Tomatoes scores into get-movie-details

**Files:**
- Modify: `src/data/movie.ts:13-27` (`movieDetailSchema`)
- Modify: `src/tmdb/movies.ts:1-9` (imports), `src/tmdb/movies.ts:91-105` (`getMovieById`)
- Modify: `src/components/MovieDetailCard.tsx:43-49` (the `.meta` paragraph)

**Interfaces:**
- Consumes: `fetchRottenTomatoesData` (Task 1, `src/rottentomatoes/client.js`), `toRottenTomatoesScores` (Task 1, `src/rottentomatoes/mappers.js`).
- Produces: `MovieDetail` now includes optional `tomatometerScore: number` and `audienceScore: number` — consumed by `MovieDetailCard.tsx` and returned in `get-movie-details`'s `structuredContent.movie`.

This task has no automated tests (network-calling integration, matching this codebase's convention). Verify manually at the end via the running dev server.

- [ ] **Step 1: Extend `movieDetailSchema` in `src/data/movie.ts`**

Change lines 13-27 from:

```ts
export const movieDetailSchema = z.object({
  id: z.number(),
  title: z.string(),
  year: z.string().optional(),
  rating: z.number().optional(),
  imdbRating: z.number().optional(),
  metascore: z.number().optional(),
  runtimeMinutes: z.number().optional(),
  genres: z.array(z.string()).default([]),
  director: z.string().optional(),
  cast: z.array(z.string()).default([]),
  overview: z.string().optional(),
  posterUrl: z.string().url().optional(),
  imdbUrl: z.string().url().optional(),
});
```

to:

```ts
export const movieDetailSchema = z.object({
  id: z.number(),
  title: z.string(),
  year: z.string().optional(),
  rating: z.number().optional(),
  imdbRating: z.number().optional(),
  metascore: z.number().optional(),
  tomatometerScore: z.number().optional(),
  audienceScore: z.number().optional(),
  runtimeMinutes: z.number().optional(),
  genres: z.array(z.string()).default([]),
  director: z.string().optional(),
  cast: z.array(z.string()).default([]),
  overview: z.string().optional(),
  posterUrl: z.string().url().optional(),
  imdbUrl: z.string().url().optional(),
});
```

- [ ] **Step 2: Typecheck to confirm the schema change alone compiles**

Run: `npm run typecheck:tests`
Expected: no errors (the new fields are optional, so nothing that builds a `MovieDetail` object elsewhere breaks).

- [ ] **Step 3: Extend `getMovieById` in `src/tmdb/movies.ts`**

Change the import block on lines 1-9 from:

```ts
import { tmdbGet, isTmdbConfigurationError } from "./client.js";
import { buildDiscoverParams, type DiscoverFilters } from "./queryBuilder.js";
import {
  selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, isFutureRelease, toWatchProviders, hasReleaseData, sortCollectionParts,
  type TmdbMovieSummary, type TmdbMovieDetail, type TmdbWatchProvidersRegion, type CollectionSort,
} from "./mappers.js";
import { fetchOmdbData } from "../omdb/client.js";
import { toImdbScores } from "../omdb/mappers.js";
import type { MovieDetail, MovieSummary, WatchProviders } from "../data/movie.js";
```

to:

```ts
import { tmdbGet, isTmdbConfigurationError } from "./client.js";
import { buildDiscoverParams, type DiscoverFilters } from "./queryBuilder.js";
import {
  selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, extractYear, isFutureRelease, toWatchProviders, hasReleaseData, sortCollectionParts,
  type TmdbMovieSummary, type TmdbMovieDetail, type TmdbWatchProvidersRegion, type CollectionSort,
} from "./mappers.js";
import { fetchOmdbData } from "../omdb/client.js";
import { toImdbScores } from "../omdb/mappers.js";
import { fetchRottenTomatoesData } from "../rottentomatoes/client.js";
import { toRottenTomatoesScores } from "../rottentomatoes/mappers.js";
import type { MovieDetail, MovieSummary, WatchProviders } from "../data/movie.js";
```

Then change `getMovieById` (currently lines 91-105) from:

```ts
/**
 * `includeCriticScores` is opt-in (default false) rather than always-on:
 * this function is shared by resolveShortlistEntry (fans out to up to 25
 * movies per shortlist-movies call) and where-to-watch (only needs the
 * title) — enriching every call with OMDb would burn through OMDb's
 * free-tier quota for data those callers throw away. Only get-movie-details
 * actually surfaces these fields, so only it opts in.
 */
export async function getMovieById(id: number, includeCriticScores = false): Promise<MovieDetail | undefined> {
  const raw = await tmdbGet<TmdbMovieDetail>(`/movie/${id}`, { append_to_response: "credits" });
  if (!raw) return undefined;
  if (!includeCriticScores) return toMovieDetail(raw);
  const omdbData = await fetchOmdbData(raw.imdb_id);
  return { ...toMovieDetail(raw), ...toImdbScores(omdbData) };
}
```

to:

```ts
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
```

- [ ] **Step 4: Update `MovieDetailCard.tsx`'s rating display**

Change lines 43-49 from:

```tsx
          <p className="meta">
            {movie.rating !== undefined && <span>TMDb ⭐ {movie.rating}</span>}
            {movie.imdbRating !== undefined && <span>IMDb ⭐ {movie.imdbRating}</span>}
            {movie.metascore !== undefined && <span>Metacritic {movie.metascore}</span>}
            {movie.runtimeMinutes !== undefined && <span>{movie.runtimeMinutes} min</span>}
            {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
          </p>
```

to:

```tsx
          <p className="meta">
            {movie.rating !== undefined && <span>TMDb ⭐ {movie.rating}</span>}
            {movie.imdbRating !== undefined && <span>IMDb ⭐ {movie.imdbRating}</span>}
            {movie.metascore !== undefined && <span>Metacritic {movie.metascore}</span>}
            {movie.tomatometerScore !== undefined && <span>🍅 {movie.tomatometerScore}</span>}
            {movie.audienceScore !== undefined && <span>🍿 {movie.audienceScore}</span>}
            {movie.runtimeMinutes !== undefined && <span>{movie.runtimeMinutes} min</span>}
            {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
          </p>
```

- [ ] **Step 5: Run the full test suite and typecheck**

Run: `npm test`
Expected: PASS (68 tests: the existing 60 plus Task 1's 8, unchanged by this task).

Run: `npm run typecheck:tests`
Expected: no errors.

- [ ] **Step 6: Manually verify against the live dev server**

Run `npm run dev`, note the printed local URL, then call `get-movie-details` for a well-known title:

```bash
curl -s -X POST http://localhost:<port>/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get-movie-details","arguments":{"title":"Fight Club"}}}'
```

Expected: `isError: false`, and `structuredContent.movie` now includes `tomatometerScore` (a number around 79-82) and `audienceScore` (a number around 94-97) alongside the existing `rating`/`imdbRating`/`metascore` fields (the latter two only present if `OMDB_API_KEY` happens to be configured in this environment's `.env` — unrelated to this task, don't block on it).

Also verify the year-disambiguation path works end to end:

```bash
curl -s -X POST http://localhost:<port>/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get-movie-details","arguments":{"title":"Fight Club","year":2023}}}'
```

Expected: `isError: false`, `structuredContent.movie.year` is `"2023"` (confirming TMDb itself resolved the 2023 movie, not the 1999 one), and if this movie has a Tomatometer/audience score on Rotten Tomatoes, it should reflect the 2023 movie's own scores, not the 1999 classic's (a materially different, much lower-attention title) — a mismatch here would indicate `selectRottenTomatoesMatch`'s year-narrowing isn't taking effect in the live wiring, worth double-checking against `tests/rottentomatoes.test.ts`'s equivalent unit test if so. It's also acceptable for the 2023 title to simply have no RT page/score yet (obscure titles sometimes don't) — that's graceful degradation working as designed, not a bug.

Also confirm `resolveShortlistEntry`/`where-to-watch` are unaffected (they call `getMovieById(movieId)` with no second argument, defaulting to `false` — verify by grep, same check as the OMDb task):

```bash
grep -n "getMovieById(" src/tmdb/movies.ts src/tools/whereToWatch.ts
```

Expected: only `src/tools/getMovieDetails.ts` passes `true`; the calls inside `src/tmdb/movies.ts` (`resolveShortlistEntry`) and `src/tools/whereToWatch.ts` pass no second argument.

- [ ] **Step 7: Commit**

```bash
git add src/data/movie.ts src/tmdb/movies.ts src/components/MovieDetailCard.tsx
git commit -m "feat: surface Rotten Tomatoes scores in get-movie-details"
```
