# OMDb Critic Scores Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add real IMDb rating and Metacritic score to `get-movie-details`, sourced from the OMDb API, as optional enrichment alongside TMDb's existing rating.

**Architecture:** A new `src/omdb/` module (mirroring the existing `src/tmdb/` client+mappers split) fetches and maps OMDb data; `getMovieById` in `src/tmdb/movies.ts` merges it in using the IMDb id TMDb's own response already provides. Every OMDb failure mode degrades silently — `get-movie-details` can never fail because of OMDb.

**Tech Stack:** TypeScript, Zod, `node:test` for unit tests, OMDb REST API (omdbapi.com).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-07-30-omdb-critic-scores-design.md`.
- **`get-movie-details` only.** `search-movies`/`similar-movies`/`browse-movies`/`movie-collection`/`shortlist-movies` and the `MovieSummary` schema are untouched by this plan.
- `OMDB_API_KEY` is **optional**. Every failure mode — missing key, network error, non-2xx, timeout, OMDb's own `Response: "False"` — returns `undefined` and is logged via `console.error`, never thrown. `get-movie-details` must never fail because of OMDb.
- `imdbRating` is on the same 0-10 scale as the existing `rating` field. `metascore` is 0-100 and not directly comparable to the other two.
- No additional rounding in the OMDb mapper — OMDb already returns `imdbRating` pre-formatted to one decimal and `Metascore` as a plain integer string.
- ESM imports use explicit `.js` extensions even from `.ts`/`.tsx` source (existing convention throughout `src/`).
- Pure logic is unit-tested (`node:test`/`node:assert/strict`, matching `tests/mappers.test.ts`'s existing style). Code that calls a live network API directly (`fetchOmdbData`) is **not** unit-tested — verified manually against the live API instead, matching this codebase's established convention (see `README.md`).
- Rotten Tomatoes is explicitly out of scope for this plan.

---

### Task 1: OMDb client + mapper (pure, testable in isolation)

**Files:**
- Create: `src/omdb/client.ts`
- Create: `src/omdb/mappers.ts`
- Test: `tests/omdb.test.ts`

**Interfaces:**
- Produces: `OmdbResponse` type and `fetchOmdbData(imdbId: string | null | undefined): Promise<OmdbResponse | undefined>` (`src/omdb/client.ts`) — consumed by Task 2's `getMovieById`.
- Produces: `toImdbScores(raw: OmdbResponse | undefined): { imdbRating?: number; metascore?: number }` (`src/omdb/mappers.ts`) — consumed by Task 2's `getMovieById`.

- [ ] **Step 1: Write the failing tests**

Create `tests/omdb.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { toImdbScores } from "../src/omdb/mappers.js";

test("toImdbScores parses valid numeric strings from OMDb", () => {
  const scores = toImdbScores({ imdbRating: "8.4", Metascore: "66", Response: "True" });
  assert.deepEqual(scores, { imdbRating: 8.4, metascore: 66 });
});

test("toImdbScores maps OMDb's \"N/A\" sentinel to undefined for either field", () => {
  const scores = toImdbScores({ imdbRating: "N/A", Metascore: "N/A", Response: "True" });
  assert.deepEqual(scores, { imdbRating: undefined, metascore: undefined });
});

test("toImdbScores maps missing fields to undefined", () => {
  const scores = toImdbScores({ Response: "True" });
  assert.deepEqual(scores, { imdbRating: undefined, metascore: undefined });
});

test("toImdbScores returns both fields undefined when the OMDb call failed or was skipped", () => {
  const scores = toImdbScores(undefined);
  assert.deepEqual(scores, { imdbRating: undefined, metascore: undefined });
});

test("toImdbScores treats an unparsable numeric string as undefined rather than NaN", () => {
  const scores = toImdbScores({ imdbRating: "not-a-number", Response: "True" });
  assert.equal(scores.imdbRating, undefined);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL — `../src/omdb/mappers.js` does not exist yet (module resolution error via `tsx --test`).

- [ ] **Step 3: Implement `src/omdb/client.ts`**

```ts
const OMDB_BASE_URL = "https://www.omdbapi.com";

export type OmdbResponse = {
  imdbRating?: string;
  Metascore?: string;
  Response: "True" | "False";
};

/**
 * Fetches OMDb's data for one IMDb id. OMDb is optional enrichment, not a
 * hard dependency like TMDb — every failure mode (missing API key, network
 * error, non-2xx, no match for this id) returns undefined rather than
 * throwing, so a problem here can never fail the caller's request.
 */
export async function fetchOmdbData(imdbId: string | null | undefined): Promise<OmdbResponse | undefined> {
  const apiKey = process.env.OMDB_API_KEY;
  if (!apiKey || !imdbId) return undefined;
  try {
    const url = new URL(OMDB_BASE_URL);
    url.searchParams.set("apikey", apiKey);
    url.searchParams.set("i", imdbId);
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return undefined;
    const data = await response.json() as OmdbResponse;
    return data.Response === "False" ? undefined : data;
  } catch (error) {
    console.error("OMDb request failed", error);
    return undefined;
  }
}
```

- [ ] **Step 4: Implement `src/omdb/mappers.ts`**

```ts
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
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test`
Expected: PASS (all 5 new tests in `tests/omdb.test.ts`, plus the existing 55 unchanged).

- [ ] **Step 6: Commit**

```bash
git add src/omdb/client.ts src/omdb/mappers.ts tests/omdb.test.ts
git commit -m "feat: add OMDb client and score mapper"
```

---

### Task 2: Wire OMDb scores into get-movie-details

**Files:**
- Modify: `src/data/movie.ts:13-25` (`movieDetailSchema`)
- Modify: `src/tmdb/movies.ts:1-6` (imports), `src/tmdb/movies.ts:89-92` (`getMovieById`)
- Modify: `src/components/MovieDetailCard.tsx:43-47` (the `.meta` paragraph)
- Modify: `.env.example`
- Modify: `README.md` (Setup section, `get-movie-details` bullet under Tools)

**Interfaces:**
- Consumes: `fetchOmdbData` (Task 1, `src/omdb/client.js`), `toImdbScores` (Task 1, `src/omdb/mappers.js`).
- Produces: `MovieDetail` now includes optional `imdbRating: number` and `metascore: number` — consumed by `MovieDetailCard.tsx` and returned in `get-movie-details`'s `structuredContent.movie`.

This task has no automated tests (network-calling integration, matching this codebase's convention). Verify manually at the end via the running dev server.

- [ ] **Step 1: Extend `movieDetailSchema` in `src/data/movie.ts`**

Change lines 13-25 from:

```ts
export const movieDetailSchema = z.object({
  id: z.number(),
  title: z.string(),
  year: z.string().optional(),
  rating: z.number().optional(),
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

Change the import block on lines 1-6 from:

```ts
import { tmdbGet, isTmdbConfigurationError } from "./client.js";
import { buildDiscoverParams, type DiscoverFilters } from "./queryBuilder.js";
import {
  selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, isFutureRelease, toWatchProviders, hasReleaseData, sortCollectionParts,
  type TmdbMovieSummary, type TmdbMovieDetail, type TmdbWatchProvidersRegion, type CollectionSort,
} from "./mappers.js";
```

to:

```ts
import { tmdbGet, isTmdbConfigurationError } from "./client.js";
import { buildDiscoverParams, type DiscoverFilters } from "./queryBuilder.js";
import {
  selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, isFutureRelease, toWatchProviders, hasReleaseData, sortCollectionParts,
  type TmdbMovieSummary, type TmdbMovieDetail, type TmdbWatchProvidersRegion, type CollectionSort,
} from "./mappers.js";
import { fetchOmdbData } from "../omdb/client.js";
import { toImdbScores } from "../omdb/mappers.js";
```

Then change `getMovieById` (currently lines 89-92) from:

```ts
export async function getMovieById(id: number): Promise<MovieDetail | undefined> {
  const raw = await tmdbGet<TmdbMovieDetail>(`/movie/${id}`, { append_to_response: "credits" });
  return raw ? toMovieDetail(raw) : undefined;
}
```

to:

```ts
export async function getMovieById(id: number): Promise<MovieDetail | undefined> {
  const raw = await tmdbGet<TmdbMovieDetail>(`/movie/${id}`, { append_to_response: "credits" });
  if (!raw) return undefined;
  const omdbData = await fetchOmdbData(raw.imdb_id);
  return { ...toMovieDetail(raw), ...toImdbScores(omdbData) };
}
```

- [ ] **Step 4: Update `MovieDetailCard.tsx`'s rating display**

Change lines 43-47 from:

```tsx
          <p className="meta">
            {movie.rating !== undefined && <span>⭐ {movie.rating}</span>}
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
            {movie.runtimeMinutes !== undefined && <span>{movie.runtimeMinutes} min</span>}
            {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
          </p>
```

- [ ] **Step 5: Document the new optional env var — replace `.env.example` entirely with**

```
# Get a free API Read Access Token at https://www.themoviedb.org/settings/api
TMDB_API_KEY=

# Optional: get a free key at https://www.omdbapi.com/apikey.aspx to add real
# IMDb rating and Metacritic score to get-movie-details. Leave blank to skip
# — the tool works fine without it, just without those two fields.
OMDB_API_KEY=
```

- [ ] **Step 6: Update `README.md`**

Change the Setup section (currently lines 5-9) from:

```
## Setup

1. Get a free TMDb API Read Access Token: https://www.themoviedb.org/settings/api
2. Copy `.env.example` to `.env` and set `TMDB_API_KEY` to that token.
3. `npm install`
```

to:

```
## Setup

1. Get a free TMDb API Read Access Token: https://www.themoviedb.org/settings/api
2. Copy `.env.example` to `.env` and set `TMDB_API_KEY` to that token.
3. (Optional) Get a free OMDb API key at https://www.omdbapi.com/apikey.aspx and set `OMDB_API_KEY` in `.env` to add real IMDb rating and Metacritic score to `get-movie-details`. Leave it blank to skip.
4. `npm install`
```

Change the `get-movie-details` bullet (currently line 25) from:

```
- **`get-movie-details`** — look up full details (synopsis, cast, director, runtime, rating) for one specific movie.
```

to:

```
- **`get-movie-details`** — look up full details (synopsis, cast, director, runtime, rating, plus real IMDb rating/Metacritic score when `OMDB_API_KEY` is configured) for one specific movie.
```

- [ ] **Step 7: Run the full test suite and typecheck**

Run: `npm test`
Expected: PASS (60 tests: the existing 55 plus Task 1's 5, unchanged by this task).

Run: `npm run typecheck:tests`
Expected: no errors.

- [ ] **Step 8: Manually verify graceful degradation (no `OMDB_API_KEY`)**

Confirm `.env` has no `OMDB_API_KEY` set (or comment it out for this check — this is the default/current state, so no change may be needed). Run `npm run dev`, note the printed local URL, then call `get-movie-details` for a well-known title:

```bash
curl -s -X POST http://localhost:<port>/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get-movie-details","arguments":{"title":"Fight Club"}}}'
```

Expected: `isError: false`, `structuredContent.movie.rating` is present (TMDb's number, e.g. `8.4`), and `imdbRating`/`metascore` are simply absent from the JSON (not `null`, not an error) — identical to today's behavior. Check the server's console output for no unexpected errors logged.

- [ ] **Step 9: Manually verify the happy path (best-effort — only if a real `OMDB_API_KEY` is available to you)**

If you have (or can obtain) a free OMDb API key, set `OMDB_API_KEY` in `.env`, restart `npm run dev`, and repeat the same curl call. Expected: `structuredContent.movie.imdbRating` and `.metascore` now both appear with real numeric values (Fight Club's actual IMDb rating and Metascore, checkable against imdb.com/title/tt0137523/ and metacritic.com for comparison). If you do not have a key available, skip this step and note it in your report — Task 1's unit tests already exhaustively cover the mapping logic, so this step is a wiring sanity-check, not the primary correctness evidence.

- [ ] **Step 10: Commit**

```bash
git add src/data/movie.ts src/tmdb/movies.ts src/components/MovieDetailCard.tsx .env.example README.md
git commit -m "feat: surface IMDb rating and Metacritic score in get-movie-details"
```
