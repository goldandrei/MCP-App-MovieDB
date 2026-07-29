# IMDb-flavored Movie MCP App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Skybridge/Alpic MCP server that answers natural-language movie questions ("top 10 popular horror movies", "highest rated movie", "10 movies with Nicolas Cage") by calling the TMDb API and rendering React views inline in chat.

**Architecture:** Two MCP tools (`search-movies`, `get-movie-details`) with Zod-typed parameters that Claude fills from natural language — no NLP in our server. Each tool resolves genre/person names to TMDb IDs, queries TMDb's `/discover/movie` or `/movie/{id}` endpoints through a thin fetch client, maps results through pure functions into Zod-validated view models, and renders a React view (`movie-list` or `movie-detail`).

**Tech Stack:** Skybridge (`skybridge dev`/`build`/`start`) + Alpic deploy, TypeScript, Zod v4, React 19 + Vite, TMDb REST API v3 (Bearer auth), `node:test` + `tsx` for unit tests, Docker (Node 24-slim, no Playwright/Chromium needed).

## Global Constraints

- Data source is the TMDb API only — no scraping, no Playwright, no headless browser. (Confirmed via GameScope's working `node_modules/skybridge` — no scraping infra needed here at all.)
- Tool inputs are explicit Zod schemas; Claude (the host) does all natural-language parsing. Our server never parses raw user text.
- Movies only, no TV shows, in v1.
- Two tools only in v1: `search-movies` (filter/sort/rank) and `get-movie-details` (single-title lookup). No "similar to X", "now playing", or "trending" tools.
- `search-movies`'s `person` parameter matches either cast or crew role via TMDb's `with_people` discover parameter — never split into separate actor/director params.
- When sorting by rating, inject `vote_count.gte=200` so low-vote outlier titles cannot top the list.
- Name resolution (person search, title search) always takes TMDb's top match by popularity — no disambiguation round-trip to the user.
- `limit` defaults to 10, capped at 25; TMDb returns 20 results per `/discover/movie` page, so `discoverMovies` must page to page 2 when `limit` exceeds a single page's results.
- Pure/deterministic logic (query building, genre mapping, TMDb→view-model mapping, best-match selection) is unit-tested with `node:test`, TDD style, in `tests/*.test.ts`, run via `tsx --test`. No mocking framework — this codebase's convention.
- Functions that make real network calls (`client.ts`, `people.ts`, `movies.ts`) are **not** unit tested. They're verified with a disposable `tsx` smoke-test script run against the live TMDb API, output inspected, then the script is deleted — never committed.
- Node engine: `>=24.14.1` (matches the working GameScope reference project's `skybridge`/`alpic`/`vite` dependency versions).
- All cross-module imports use `.js` extensions on `.ts` source files (NodeNext resolution convention — confirmed from GameScope's working `server.ts`, e.g. `from "./data/game.js"`).

---

### Task 1: Project scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `.skybridge/views.d.ts`
- Create: `.env.example`
- Create: `README.md`
- Create: `src/server.ts`

**Interfaces:**
- Produces: a bootable (but tool-less) Skybridge server at `src/server.ts` exporting `AppType`, which every later task's tool/view code imports types from.

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "imdb-mcp-app",
  "version": "0.1.0",
  "private": true,
  "description": "MCP server answering natural-language movie questions from live TMDb data.",
  "type": "module",
  "scripts": {
    "dev": "skybridge dev",
    "dev:tunnel": "skybridge dev --tunnel",
    "build": "skybridge build",
    "test": "tsx --test tests/*.test.ts",
    "start": "skybridge start",
    "deploy": "alpic deploy"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.29.0",
    "react": "^19.2.4",
    "react-dom": "^19.2.4",
    "skybridge": "^1.2.7",
    "zod": "^4.3.6"
  },
  "devDependencies": {
    "@skybridge/devtools": "^1.1.0",
    "@types/node": "^24.12.0",
    "@types/react": "^19.2.14",
    "@types/react-dom": "^19.2.3",
    "@vitejs/plugin-react": "^6.0.1",
    "alpic": "^1.136.3",
    "tsx": "^4.21.0",
    "typescript": "^6.0.2",
    "vite": "^8.0.3"
  },
  "engines": {
    "node": ">=24.14.1"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "extends": "skybridge/tsconfig",

  "compilerOptions": {
    "paths": {
      "@/*": ["./src/*"]
    }
  },

  "include": ["src", ".skybridge/**/*.d.ts"]
}
```

- [ ] **Step 3: Create `vite.config.ts`**

```ts
import path from "node:path";
import react from "@vitejs/plugin-react";
import { skybridge } from "skybridge/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [skybridge(), react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
```

- [ ] **Step 4: Create `.skybridge/views.d.ts`**

```ts
export {};

declare module "skybridge/server" {
  interface ViewNameRegistry {}
}
```

- [ ] **Step 5: Create `.env.example`**

```
# Get a free API Read Access Token at https://www.themoviedb.org/settings/api
TMDB_API_KEY=
```

- [ ] **Step 6: Create `README.md`**

```markdown
# IMDb MCP App

An MCP server that answers natural-language movie questions ("top 10 popular horror movies", "highest rated movie", "10 movies with Nicolas Cage") using live TMDb data, with React views rendered inline in chat.

## Setup

1. Get a free TMDb API Read Access Token: https://www.themoviedb.org/settings/api
2. Copy `.env.example` to `.env` and set `TMDB_API_KEY` to that token.
3. `npm install`

## Development

- `npm run dev` — starts a local MCP server with hot reload, plus a devtools URL for invoking tools and previewing views.
- `npm run dev:tunnel` — same as `dev`, plus a public tunnel URL (`{tunnel-url}/mcp`) you can add as a custom connector in Claude or ChatGPT to test before deploying.
- `npm test` — runs the unit test suite (pure logic only; network-calling code is smoke-tested manually, see below).

## Deploy

- `npm run build` — builds the production bundle (also what `alpic deploy` runs from the Dockerfile).
- `npm run deploy` — deploys via Alpic. Requires `TMDB_API_KEY` to be set as an environment variable/secret in the deploy target.
```

- [ ] **Step 7: Create `src/server.ts`**

```ts
import { McpServer } from "skybridge/server";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
);

export default await server.run();
export type AppType = typeof server;
```

- [ ] **Step 8: Install dependencies and verify the project builds**

Run: `npm install`
Run: `npm run build`
Expected: both commands succeed with no errors (no tools/views exist yet, so this only proves the scaffolding is wired correctly).

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json tsconfig.json vite.config.ts .skybridge/views.d.ts .env.example README.md src/server.ts
git commit -m "chore: scaffold Skybridge MCP project"
```

---

### Task 2: TMDb fetch client

**Files:**
- Create: `src/tmdb/client.ts`
- Smoke test (temporary, not committed): `smoke-tmdb-client.mts` at repo root

**Interfaces:**
- Consumes: `process.env.TMDB_API_KEY` (from `.env`, loaded by `server.ts`'s `process.loadEnvFile()` in the running server; the smoke script loads it itself).
- Produces: `tmdbGet<T>(path: string, params?: Record<string, string>): Promise<T>` — used by every later TMDb-calling module (`people.ts`, `movies.ts`).

- [ ] **Step 1: Create `src/tmdb/client.ts`**

```ts
const TMDB_BASE_URL = "https://api.themoviedb.org/3";

export async function tmdbGet<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) throw new Error("TMDB_API_KEY is not configured.");
  const url = new URL(`${TMDB_BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}`, accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`TMDb request to ${path} failed (${response.status}).`);
  return response.json() as Promise<T>;
}
```

- [ ] **Step 2: Make sure `.env` exists with a real key**

If you don't already have `.env`, copy it from the example and fill in a real TMDb API Read Access Token (see README): `cp .env.example .env`. If you don't have a token yet, get a free one at https://www.themoviedb.org/settings/api before continuing — the next step requires a real network call.

- [ ] **Step 3: Write a disposable smoke-test script and run it against the real TMDb API**

Create `smoke-tmdb-client.mts` at the repo root:

```ts
import { tmdbGet } from "./src/tmdb/client.js";

process.loadEnvFile();

type Genres = { genres: Array<{ id: number; name: string }> };

const data = await tmdbGet<Genres>("/genre/movie/list");
console.log(JSON.stringify(data, null, 2));
```

Run: `npx tsx smoke-tmdb-client.mts`
Expected: prints a real JSON list of TMDb movie genres (id/name pairs) with no error. Read the actual output — don't just check the exit code.

- [ ] **Step 4: Delete the smoke-test script**

```bash
rm smoke-tmdb-client.mts
```

- [ ] **Step 5: Commit**

```bash
git add src/tmdb/client.ts
git commit -m "feat: add TMDb fetch client"
```

---

### Task 3: Movie Zod schemas

**Files:**
- Create: `src/data/movie.ts`
- Test: `tests/movie-schema.test.ts`

**Interfaces:**
- Produces: `movieSummarySchema`, `movieDetailSchema`, `searchMoviesOutputSchema`, `getMovieDetailsOutputSchema` (Zod schemas), and `MovieSummary`, `MovieDetail` (inferred types) — consumed by `mappers.ts` (Task 5), `movies.ts` (Task 7), and both tool files (Tasks 8–9).

- [ ] **Step 1: Write the failing test**

Create `tests/movie-schema.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { movieSummarySchema, movieDetailSchema } from "../src/data/movie.js";

test("movieSummarySchema accepts a fully-populated summary", () => {
  const result = movieSummarySchema.safeParse({
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    genres: ["Drama"],
    posterUrl: "https://image.tmdb.org/t/p/w342/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
  assert.equal(result.success, true);
});

test("movieSummarySchema accepts a minimal summary with only id and title", () => {
  const result = movieSummarySchema.safeParse({ id: 550, title: "Fight Club" });
  assert.equal(result.success, true);
});

test("movieSummarySchema rejects a summary missing a required field", () => {
  const result = movieSummarySchema.safeParse({ title: "Fight Club" });
  assert.equal(result.success, false);
});

test("movieDetailSchema accepts a fully-populated detail record", () => {
  const result = movieDetailSchema.safeParse({
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    runtimeMinutes: 139,
    genres: ["Drama"],
    director: "David Fincher",
    cast: ["Brad Pitt", "Edward Norton"],
    overview: "A ticking-time-bomb insomniac...",
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
  });
  assert.equal(result.success, true);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx tsx --test tests/movie-schema.test.ts`
Expected: FAIL — `src/data/movie.js` (i.e. `movie.ts`) does not exist yet.

- [ ] **Step 3: Create `src/data/movie.ts`**

```ts
import { z } from "zod";

export const movieSummarySchema = z.object({
  id: z.number(),
  title: z.string(),
  year: z.string().optional(),
  rating: z.number().optional(),
  genres: z.array(z.string()).default([]),
  posterUrl: z.string().url().optional(),
  overview: z.string().optional(),
});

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
});

export const searchMoviesOutputSchema = { movies: z.array(movieSummarySchema) };
export const getMovieDetailsOutputSchema = { movie: movieDetailSchema };

export type MovieSummary = z.infer<typeof movieSummarySchema>;
export type MovieDetail = z.infer<typeof movieDetailSchema>;
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx tsx --test tests/movie-schema.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/data/movie.ts tests/movie-schema.test.ts
git commit -m "feat: add movie Zod schemas"
```

---

### Task 4: Genre name/ID mapping

**Files:**
- Create: `src/tmdb/genres.ts`
- Test: `tests/genres.test.ts`

**Interfaces:**
- Produces: `resolveGenreId(name: string): number | undefined`, `listGenreNames(): string[]`, `genreNamesFromIds(ids: number[]): string[]` — consumed by `mappers.ts` (Task 5), `queryBuilder.ts` callers, and `tools/searchMovies.ts` (Task 8).

- [ ] **Step 1: Write the failing test**

Create `tests/genres.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { resolveGenreId, listGenreNames, genreNamesFromIds } from "../src/tmdb/genres.js";

test("resolveGenreId matches case-insensitively", () => {
  assert.equal(resolveGenreId("Horror"), 27);
  assert.equal(resolveGenreId("horror"), 27);
});

test("resolveGenreId matches known aliases", () => {
  assert.equal(resolveGenreId("sci-fi"), 878);
});

test("resolveGenreId returns undefined for an unknown genre", () => {
  assert.equal(resolveGenreId("nonsense-genre"), undefined);
});

test("listGenreNames includes every supported genre display name", () => {
  const names = listGenreNames();
  assert.ok(names.includes("Horror"));
  assert.ok(names.includes("Science Fiction"));
});

test("genreNamesFromIds maps TMDb genre ids back to display names, dropping unknown ids", () => {
  assert.deepEqual(genreNamesFromIds([27, 35, 999999]), ["Horror", "Comedy"]);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx tsx --test tests/genres.test.ts`
Expected: FAIL — `src/tmdb/genres.js` (i.e. `genres.ts`) does not exist yet.

- [ ] **Step 3: Create `src/tmdb/genres.ts`**

```ts
const GENRES: Array<{ id: number; name: string; aliases?: string[] }> = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 99, name: "Documentary" },
  { id: 18, name: "Drama" },
  { id: 10751, name: "Family" },
  { id: 14, name: "Fantasy" },
  { id: 36, name: "History" },
  { id: 27, name: "Horror" },
  { id: 10402, name: "Music" },
  { id: 9648, name: "Mystery" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Science Fiction", aliases: ["sci-fi"] },
  { id: 10770, name: "TV Movie" },
  { id: 53, name: "Thriller" },
  { id: 10752, name: "War" },
  { id: 37, name: "Western" },
];

const NAME_TO_ID = new Map<string, number>();
const ID_TO_NAME = new Map<number, string>();
for (const genre of GENRES) {
  ID_TO_NAME.set(genre.id, genre.name);
  NAME_TO_ID.set(genre.name.toLocaleLowerCase(), genre.id);
  for (const alias of genre.aliases ?? []) NAME_TO_ID.set(alias.toLocaleLowerCase(), genre.id);
}

export function resolveGenreId(name: string): number | undefined {
  return NAME_TO_ID.get(name.trim().toLocaleLowerCase());
}

export function listGenreNames(): string[] {
  return GENRES.map((genre) => genre.name);
}

export function genreNamesFromIds(ids: number[]): string[] {
  return ids.map((id) => ID_TO_NAME.get(id)).filter((name): name is string => Boolean(name));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx tsx --test tests/genres.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/tmdb/genres.ts tests/genres.test.ts
git commit -m "feat: add genre name/id mapping"
```

---

### Task 5: Pure mappers and best-match selection

**Files:**
- Create: `src/tmdb/mappers.ts`
- Test: `tests/mappers.test.ts`

**Interfaces:**
- Consumes: `genreNamesFromIds` from `src/tmdb/genres.js` (Task 4); `MovieSummary`, `MovieDetail` types from `src/data/movie.js` (Task 3).
- Produces: `posterUrl`, `extractYear`, `roundRating`, `selectBestMatch`, `toMovieSummary`, `toMovieDetail`, and the raw TMDb shape types `TmdbMovieSummary`, `TmdbMovieDetail` — consumed by `src/tmdb/movies.ts` and `src/tmdb/people.ts` (Task 7).

- [ ] **Step 1: Write the failing test**

Create `tests/mappers.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { posterUrl, extractYear, roundRating, selectBestMatch, toMovieSummary, toMovieDetail } from "../src/tmdb/mappers.js";

test("posterUrl builds a full image URL from a path", () => {
  assert.equal(posterUrl("/abc.jpg", "w342"), "https://image.tmdb.org/t/p/w342/abc.jpg");
});

test("posterUrl returns undefined when there is no path", () => {
  assert.equal(posterUrl(null, "w342"), undefined);
  assert.equal(posterUrl(undefined, "w342"), undefined);
});

test("extractYear reads the year from a release date string", () => {
  assert.equal(extractYear("1999-10-15"), "1999");
});

test("extractYear returns undefined for a missing release date", () => {
  assert.equal(extractYear(null), undefined);
  assert.equal(extractYear(undefined), undefined);
});

test("roundRating rounds to one decimal place", () => {
  assert.equal(roundRating(8.443), 8.4);
  assert.equal(roundRating(8.449999), 8.4);
});

test("roundRating returns undefined when there is no rating", () => {
  assert.equal(roundRating(null), undefined);
  assert.equal(roundRating(undefined), undefined);
});

test("selectBestMatch picks the candidate with the highest popularity", () => {
  const results = [{ id: 1, popularity: 5 }, { id: 2, popularity: 42 }, { id: 3, popularity: 10 }];
  assert.equal(selectBestMatch(results)?.id, 2);
});

test("selectBestMatch returns undefined for an empty list", () => {
  assert.equal(selectBestMatch([]), undefined);
});

test("toMovieSummary maps a raw TMDb discover result into our view model", () => {
  const summary = toMovieSummary({
    id: 550,
    title: "Fight Club",
    release_date: "1999-10-15",
    vote_average: 8.437,
    genre_ids: [18, 53],
    poster_path: "/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
  assert.deepEqual(summary, {
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    genres: ["Drama", "Thriller"],
    posterUrl: "https://image.tmdb.org/t/p/w342/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
});

test("toMovieDetail picks the director from crew and the top 5 cast by billing order", () => {
  const detail = toMovieDetail({
    id: 550,
    title: "Fight Club",
    release_date: "1999-10-15",
    runtime: 139,
    overview: "A ticking-time-bomb insomniac...",
    genres: [{ name: "Drama" }],
    poster_path: "/poster.jpg",
    vote_average: 8.437,
    credits: {
      cast: [
        { name: "Sixth Billed", order: 5 },
        { name: "Brad Pitt", order: 1 },
        { name: "Edward Norton", order: 0 },
        { name: "Helena Bonham Carter", order: 2 },
        { name: "Meat Loaf", order: 3 },
        { name: "Jared Leto", order: 4 },
      ],
      crew: [{ name: "David Fincher", job: "Director" }, { name: "Someone Else", job: "Producer" }],
    },
  });
  assert.equal(detail.director, "David Fincher");
  assert.deepEqual(detail.cast, ["Edward Norton", "Brad Pitt", "Helena Bonham Carter", "Meat Loaf", "Jared Leto"]);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx tsx --test tests/mappers.test.ts`
Expected: FAIL — `src/tmdb/mappers.js` (i.e. `mappers.ts`) does not exist yet.

- [ ] **Step 3: Create `src/tmdb/mappers.ts`**

```ts
import { genreNamesFromIds } from "./genres.js";
import type { MovieDetail, MovieSummary } from "../data/movie.js";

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
  credits?: {
    cast?: Array<{ name: string; order?: number }>;
    crew?: Array<{ name: string; job?: string }>;
  };
};

export function posterUrl(path: string | null | undefined, size: "w342" | "w500"): string | undefined {
  return path ? `${TMDB_IMAGE_BASE}/${size}${path}` : undefined;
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
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx tsx --test tests/mappers.test.ts`
Expected: PASS (10 tests).

- [ ] **Step 5: Commit**

```bash
git add src/tmdb/mappers.ts tests/mappers.test.ts
git commit -m "feat: add pure TMDb-to-view-model mappers"
```

---

### Task 6: Discover query builder

**Files:**
- Create: `src/tmdb/queryBuilder.ts`
- Test: `tests/queryBuilder.test.ts`

**Interfaces:**
- Produces: `DiscoverFilters` type and `buildDiscoverParams(filters: DiscoverFilters): Record<string, string>` — consumed by `src/tmdb/movies.ts` (Task 7).

- [ ] **Step 1: Write the failing test**

Create `tests/queryBuilder.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { buildDiscoverParams } from "../src/tmdb/queryBuilder.js";

test("default popularity sort has no vote-count floor", () => {
  const params = buildDiscoverParams({ sortBy: "popularity", page: 1 });
  assert.equal(params.sort_by, "popularity.desc");
  assert.equal(params["vote_count.gte"], undefined);
});

test("rating sort maps to vote_average.desc and injects a vote-count floor", () => {
  const params = buildDiscoverParams({ sortBy: "rating", page: 1 });
  assert.equal(params.sort_by, "vote_average.desc");
  assert.equal(params["vote_count.gte"], "200");
});

test("newest and oldest map to release-date sorts", () => {
  assert.equal(buildDiscoverParams({ sortBy: "newest", page: 1 }).sort_by, "primary_release_date.desc");
  assert.equal(buildDiscoverParams({ sortBy: "oldest", page: 1 }).sort_by, "primary_release_date.asc");
});

test("genre and person ids are included only when provided", () => {
  const withBoth = buildDiscoverParams({ sortBy: "popularity", page: 1, genreId: 27, personId: 1234 });
  assert.equal(withBoth.with_genres, "27");
  assert.equal(withBoth.with_people, "1234");

  const withNeither = buildDiscoverParams({ sortBy: "popularity", page: 1 });
  assert.equal(withNeither.with_genres, undefined);
  assert.equal(withNeither.with_people, undefined);
});

test("min/max year map to a primary_release_date range", () => {
  const params = buildDiscoverParams({ sortBy: "popularity", page: 1, minYear: 1990, maxYear: 1999 });
  assert.equal(params["primary_release_date.gte"], "1990-01-01");
  assert.equal(params["primary_release_date.lte"], "1999-12-31");
});

test("page defaults to 1 when not given explicitly in the filters object", () => {
  const params = buildDiscoverParams({ sortBy: "popularity" });
  assert.equal(params.page, "1");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx tsx --test tests/queryBuilder.test.ts`
Expected: FAIL — `src/tmdb/queryBuilder.js` (i.e. `queryBuilder.ts`) does not exist yet.

- [ ] **Step 3: Create `src/tmdb/queryBuilder.ts`**

```ts
export type DiscoverFilters = {
  genreId?: number;
  personId?: number;
  sortBy: "popularity" | "rating" | "newest" | "oldest";
  minYear?: number;
  maxYear?: number;
  page?: number;
};

const SORT_MAP: Record<DiscoverFilters["sortBy"], string> = {
  popularity: "popularity.desc",
  rating: "vote_average.desc",
  newest: "primary_release_date.desc",
  oldest: "primary_release_date.asc",
};

const MIN_VOTE_COUNT_FOR_RATING_SORT = 200;

export function buildDiscoverParams(filters: DiscoverFilters): Record<string, string> {
  const params: Record<string, string> = {
    sort_by: SORT_MAP[filters.sortBy],
    page: String(filters.page ?? 1),
  };
  if (filters.genreId !== undefined) params.with_genres = String(filters.genreId);
  if (filters.personId !== undefined) params.with_people = String(filters.personId);
  if (filters.minYear !== undefined) params["primary_release_date.gte"] = `${filters.minYear}-01-01`;
  if (filters.maxYear !== undefined) params["primary_release_date.lte"] = `${filters.maxYear}-12-31`;
  if (filters.sortBy === "rating") params["vote_count.gte"] = String(MIN_VOTE_COUNT_FOR_RATING_SORT);
  return params;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx tsx --test tests/queryBuilder.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/tmdb/queryBuilder.ts tests/queryBuilder.test.ts
git commit -m "feat: add TMDb discover query builder"
```

---

### Task 7: TMDb orchestration (people + movies)

**Files:**
- Create: `src/tmdb/people.ts`
- Create: `src/tmdb/movies.ts`
- Smoke test (temporary, not committed): `smoke-tmdb-movies.mts` at repo root

**Interfaces:**
- Consumes: `tmdbGet` from `src/tmdb/client.js` (Task 2); `buildDiscoverParams`, `DiscoverFilters` from `src/tmdb/queryBuilder.js` (Task 6); `selectBestMatch`, `toMovieSummary`, `toMovieDetail`, `TmdbMovieSummary`, `TmdbMovieDetail` from `src/tmdb/mappers.js` (Task 5); `MovieSummary`, `MovieDetail` from `src/data/movie.js` (Task 3).
- Produces: `resolvePersonId(name: string): Promise<number | undefined>`, `discoverMovies(filters: Omit<DiscoverFilters, "page">, limit: number): Promise<MovieSummary[]>`, `searchMovieByTitle(title: string): Promise<number | undefined>`, `getMovieById(id: number): Promise<MovieDetail | undefined>` — consumed by `tools/searchMovies.ts` (Task 8) and `tools/getMovieDetails.ts` (Task 9).

- [ ] **Step 1: Create `src/tmdb/people.ts`**

```ts
import { tmdbGet } from "./client.js";
import { selectBestMatch } from "./mappers.js";

type TmdbPerson = { id: number; name: string; popularity: number };

export async function resolvePersonId(name: string): Promise<number | undefined> {
  const { results } = await tmdbGet<{ results: TmdbPerson[] }>("/search/person", { query: name });
  return selectBestMatch(results)?.id;
}
```

- [ ] **Step 2: Create `src/tmdb/movies.ts`**

```ts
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
```

- [ ] **Step 3: Write a disposable smoke-test script and run it against the real TMDb API**

Create `smoke-tmdb-movies.mts` at the repo root:

```ts
process.loadEnvFile();

import { discoverMovies, searchMovieByTitle, getMovieById } from "./src/tmdb/movies.js";
import { resolvePersonId } from "./src/tmdb/people.js";

const horrorMovies = await discoverMovies({ genreId: 27, sortBy: "popularity" }, 10);
console.log("Top 10 popular horror movies:", horrorMovies.map((m) => `${m.title} (${m.year})`));

const cageId = await resolvePersonId("Nicolas Cage");
console.log("Nicolas Cage TMDb person id:", cageId);
if (cageId) {
  const cageMovies = await discoverMovies({ personId: cageId, sortBy: "popularity" }, 5);
  console.log("Nicolas Cage movies:", cageMovies.map((m) => m.title));
}

const fightClubId = await searchMovieByTitle("Fight Club");
console.log("Fight Club id:", fightClubId);
if (fightClubId) {
  const detail = await getMovieById(fightClubId);
  console.log("Fight Club detail:", detail);
}
```

Run: `npx tsx smoke-tmdb-movies.mts`
Expected: prints 10 real horror movie titles, a real numeric TMDb person id for Nicolas Cage followed by real Nicolas Cage movie titles, and a real detail object for Fight Club including `director: "David Fincher"` and a 5-name cast array. Read the actual output — don't just check the exit code.

- [ ] **Step 4: Delete the smoke-test script**

```bash
rm smoke-tmdb-movies.mts
```

- [ ] **Step 5: Commit**

```bash
git add src/tmdb/people.ts src/tmdb/movies.ts
git commit -m "feat: add TMDb people/movie search and discover orchestration"
```

---

### Task 8: `search-movies` tool + `movie-list` view

**Files:**
- Create: `src/tools/searchMovies.ts`
- Create: `src/views/movie-list.tsx`
- Create: `src/index.css`
- Modify: `src/server.ts`
- Modify: `.skybridge/views.d.ts`

**Interfaces:**
- Consumes: `searchMoviesOutputSchema` from `src/data/movie.js` (Task 3); `resolveGenreId`, `listGenreNames` from `src/tmdb/genres.js` (Task 4); `resolvePersonId` from `src/tmdb/people.js`, `discoverMovies` from `src/tmdb/movies.js` (Task 7); `useToolInfo` generated in `src/helpers.ts` (created in this task).
- Produces: `searchMoviesTool` (tool config) and `handleSearchMovies` (handler) — wired into `server.ts`'s tool chain, and consumed by any later task that needs to reference the `"search-movies"` tool name.

- [ ] **Step 1: Create `src/helpers.ts`**

```ts
import { generateHelpers } from "skybridge/web";
import type { AppType } from "./server.js";

export const { useToolInfo, useCallTool } = generateHelpers<AppType>();
```

- [ ] **Step 2: Create `src/tools/searchMovies.ts`**

```ts
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { resolveGenreId, listGenreNames } from "../tmdb/genres.js";
import { resolvePersonId } from "../tmdb/people.js";
import { discoverMovies } from "../tmdb/movies.js";

export const searchMoviesTool = {
  name: "search-movies",
  description: "Search and rank movies by popularity, rating, genre, person (actor or director), or release year range.",
  inputSchema: {
    genre: z.string().min(1).optional().describe("Genre name, e.g. 'horror', 'comedy'."),
    person: z.string().min(1).optional().describe("Actor or director name, e.g. 'Nicolas Cage'."),
    sort_by: z.enum(["popularity", "rating", "newest", "oldest"]).default("popularity").describe("How to sort results."),
    min_year: z.number().int().optional().describe("Earliest release year to include."),
    max_year: z.number().int().optional().describe("Latest release year to include."),
    limit: z.number().int().min(1).max(25).default(10).describe("Number of movies to return (max 25)."),
  },
  outputSchema: searchMoviesOutputSchema,
  annotations: { title: "Search movies", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  _meta: { "openai/toolInvocation/invoking": "Searching TMDb…", "openai/toolInvocation/invoked": "Movie results ready." },
  view: {
    component: "movie-list",
    description: "Ranked list of movies matching the requested filters.",
    csp: { resourceDomains: ["https://image.tmdb.org"] },
  },
} as const;

type SearchMoviesInput = {
  genre?: string;
  person?: string;
  sort_by: "popularity" | "rating" | "newest" | "oldest";
  min_year?: number;
  max_year?: number;
  limit: number;
};

export async function handleSearchMovies(input: SearchMoviesInput): Promise<CallToolResult> {
  try {
    let genreId: number | undefined;
    if (input.genre) {
      genreId = resolveGenreId(input.genre);
      if (genreId === undefined) {
        return { content: [{ type: "text" as const, text: `Unknown genre "${input.genre}". Valid genres: ${listGenreNames().join(", ")}.` }], isError: true };
      }
    }
    let personId: number | undefined;
    if (input.person) {
      personId = await resolvePersonId(input.person);
      if (personId === undefined) {
        return { content: [{ type: "text" as const, text: `No person found matching "${input.person}".` }], isError: true };
      }
    }
    const movies = await discoverMovies(
      { genreId, personId, sortBy: input.sort_by, minYear: input.min_year, maxYear: input.max_year },
      input.limit,
    );
    return {
      structuredContent: { movies },
      content: [{ type: "text" as const, text: movies.length ? `Found ${movies.length} movie${movies.length === 1 ? "" : "s"}.` : "No movies matched those filters." }],
      isError: false,
    };
  } catch (error) {
    console.error("search-movies failed", error);
    return { content: [{ type: "text" as const, text: "Could not reach TMDb. Please try again." }], isError: true };
  }
}
```

- [ ] **Step 3: Create `src/index.css`**

```css
.movie-status {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 4rem;
  font-family: system-ui, sans-serif;
  color: #666;
}

.movie-list, .movie-detail {
  font-family: system-ui, sans-serif;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.5rem;
}

.movie-row {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  border: 1px solid #ddd;
  border-radius: 8px;
  padding: 0.5rem;
}

.rank {
  font-weight: bold;
  width: 1.5rem;
  flex-shrink: 0;
  text-align: right;
}

.poster {
  width: 46px;
  height: 66px;
  object-fit: cover;
  border-radius: 4px;
  flex-shrink: 0;
  background: #eee;
}

.movie-detail .poster {
  width: 140px;
  height: 200px;
}

.poster-placeholder {
  display: block;
}

.details h3, .details h2 {
  margin: 0 0 0.25rem 0;
}

.meta {
  display: flex;
  gap: 0.75rem;
  color: #555;
  font-size: 0.9rem;
  margin: 0 0 0.25rem 0;
}

.overview {
  font-size: 0.9rem;
  color: #333;
  margin: 0.25rem 0 0 0;
}

.movie-detail {
  flex-direction: row;
  align-items: flex-start;
}

.director, .cast {
  font-size: 0.9rem;
  margin: 0.15rem 0;
}
```

- [ ] **Step 4: Create `src/views/movie-list.tsx`**

```tsx
import "../index.css";
import { useToolInfo } from "../helpers.js";

export default function MovieList() {
  const toolInfo = useToolInfo<"search-movies">();
  if (!toolInfo.isSuccess) return <Status>Searching TMDb…</Status>;
  const movies = toolInfo.output.movies;
  if (movies.length === 0) return <Status>No movies matched those filters.</Status>;
  return (
    <main className="movie-list">
      {movies.map((movie, index) => (
        <article className="movie-row" key={movie.id}>
          <span className="rank">{index + 1}</span>
          {movie.posterUrl ? (
            <img className="poster" src={movie.posterUrl} alt={`${movie.title} poster`} />
          ) : (
            <div className="poster poster-placeholder" aria-hidden="true" />
          )}
          <div className="details">
            <h3>{movie.title}{movie.year ? ` (${movie.year})` : ""}</h3>
            <p className="meta">
              {movie.rating !== undefined && <span>⭐ {movie.rating}</span>}
              {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
            </p>
            {movie.overview && <p className="overview">{movie.overview}</p>}
          </div>
        </article>
      ))}
    </main>
  );
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}
```

- [ ] **Step 5: Modify `.skybridge/views.d.ts` to register the view name**

```ts
export {};

declare module "skybridge/server" {
  interface ViewNameRegistry {
    "movie-list": true;
  }
}
```

- [ ] **Step 6: Modify `src/server.ts` to register the tool**

```ts
import { McpServer } from "skybridge/server";
import { searchMoviesTool, handleSearchMovies } from "./tools/searchMovies.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
).registerTool(searchMoviesTool, handleSearchMovies);

export default await server.run();
export type AppType = typeof server;
```

- [ ] **Step 7: Build and manually verify in devtools**

Run: `npm run build`
Expected: succeeds with no type errors.

Run: `npm run dev`, open the printed devtools URL, invoke `search-movies` with `{ "genre": "horror", "sort_by": "popularity", "limit": 5 }`.
Expected: structured output contains 5 real horror movies, and the rendered view shows a ranked list with posters, ratings, and genres. Stop the dev server (Ctrl+C) once verified.

- [ ] **Step 8: Commit**

```bash
git add src/helpers.ts src/tools/searchMovies.ts src/views/movie-list.tsx src/index.css src/server.ts .skybridge/views.d.ts
git commit -m "feat: add search-movies tool and movie-list view"
```

---

### Task 9: `get-movie-details` tool + `movie-detail` view

**Files:**
- Create: `src/tools/getMovieDetails.ts`
- Create: `src/views/movie-detail.tsx`
- Modify: `src/server.ts`
- Modify: `.skybridge/views.d.ts`

**Interfaces:**
- Consumes: `getMovieDetailsOutputSchema` from `src/data/movie.js` (Task 3); `searchMovieByTitle`, `getMovieById` from `src/tmdb/movies.js` (Task 7); `useToolInfo` from `src/helpers.js` (Task 8).
- Produces: `getMovieDetailsTool` (tool config) and `handleGetMovieDetails` (handler) — wired into `server.ts`'s tool chain.

- [ ] **Step 1: Create `src/tools/getMovieDetails.ts`**

```ts
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { getMovieDetailsOutputSchema } from "../data/movie.js";
import { searchMovieByTitle, getMovieById } from "../tmdb/movies.js";

export const getMovieDetailsTool = {
  name: "get-movie-details",
  description: "Look up full details (synopsis, cast, director, runtime) for one specific movie by title.",
  inputSchema: {
    title: z.string().min(1).describe("The movie title to look up."),
  },
  outputSchema: getMovieDetailsOutputSchema,
  annotations: { title: "Get movie details", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  _meta: { "openai/toolInvocation/invoking": "Looking up movie details…", "openai/toolInvocation/invoked": "Movie details ready." },
  view: {
    component: "movie-detail",
    description: "Full detail card for one movie: poster, synopsis, cast, director, runtime, rating.",
    csp: { resourceDomains: ["https://image.tmdb.org"] },
  },
} as const;

export async function handleGetMovieDetails(input: { title: string }): Promise<CallToolResult> {
  try {
    const movieId = await searchMovieByTitle(input.title);
    if (movieId === undefined) {
      return { content: [{ type: "text" as const, text: `No movie found matching "${input.title}".` }], isError: true };
    }
    const movie = await getMovieById(movieId);
    if (!movie) {
      return { content: [{ type: "text" as const, text: `Could not load details for "${input.title}".` }], isError: true };
    }
    return {
      structuredContent: { movie },
      content: [{ type: "text" as const, text: `Loaded details for ${movie.title}.` }],
      isError: false,
    };
  } catch (error) {
    console.error("get-movie-details failed", error);
    return { content: [{ type: "text" as const, text: "Could not reach TMDb. Please try again." }], isError: true };
  }
}
```

- [ ] **Step 2: Create `src/views/movie-detail.tsx`**

```tsx
import "../index.css";
import { useToolInfo } from "../helpers.js";

export default function MovieDetail() {
  const toolInfo = useToolInfo<"get-movie-details">();
  if (!toolInfo.isSuccess) return <Status>Looking up movie details…</Status>;
  const movie = toolInfo.output.movie;
  return (
    <main className="movie-detail">
      {movie.posterUrl ? (
        <img className="poster" src={movie.posterUrl} alt={`${movie.title} poster`} />
      ) : (
        <div className="poster poster-placeholder" aria-hidden="true" />
      )}
      <div className="details">
        <h2>{movie.title}{movie.year ? ` (${movie.year})` : ""}</h2>
        <p className="meta">
          {movie.rating !== undefined && <span>⭐ {movie.rating}</span>}
          {movie.runtimeMinutes !== undefined && <span>{movie.runtimeMinutes} min</span>}
          {movie.genres.length > 0 && <span>{movie.genres.join(", ")}</span>}
        </p>
        {movie.director && <p className="director">Director: {movie.director}</p>}
        {movie.cast.length > 0 && <p className="cast">Cast: {movie.cast.join(", ")}</p>}
        {movie.overview && <p className="overview">{movie.overview}</p>}
      </div>
    </main>
  );
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}
```

- [ ] **Step 3: Modify `.skybridge/views.d.ts` to register the second view name**

```ts
export {};

declare module "skybridge/server" {
  interface ViewNameRegistry {
    "movie-list": true;
    "movie-detail": true;
  }
}
```

- [ ] **Step 4: Modify `src/server.ts` to register the second tool**

```ts
import { McpServer } from "skybridge/server";
import { searchMoviesTool, handleSearchMovies } from "./tools/searchMovies.js";
import { getMovieDetailsTool, handleGetMovieDetails } from "./tools/getMovieDetails.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
).registerTool(searchMoviesTool, handleSearchMovies)
  .registerTool(getMovieDetailsTool, handleGetMovieDetails);

export default await server.run();
export type AppType = typeof server;
```

- [ ] **Step 5: Build and manually verify in devtools**

Run: `npm run build`
Expected: succeeds with no type errors.

Run: `npm run dev`, open the printed devtools URL, invoke `get-movie-details` with `{ "title": "Fight Club" }`.
Expected: structured output contains real Fight Club details (director "David Fincher", 1999, a 5-name cast list), and the rendered view shows the poster-plus-side-info layout. Stop the dev server (Ctrl+C) once verified.

- [ ] **Step 6: Run the full unit test suite**

Run: `npm test`
Expected: all tests across `tests/movie-schema.test.ts`, `tests/genres.test.ts`, `tests/mappers.test.ts`, `tests/queryBuilder.test.ts` pass.

- [ ] **Step 7: Commit**

```bash
git add src/tools/getMovieDetails.ts src/views/movie-detail.tsx src/server.ts .skybridge/views.d.ts
git commit -m "feat: add get-movie-details tool and movie-detail view"
```

---

### Task 10: Dockerfile and deploy validation

**Files:**
- Create: `Dockerfile`

**Interfaces:**
- Consumes: the full app built in Tasks 1–9 (`npm run build` output at `dist/`).
- Produces: a container image runnable via `docker run`, and the artifact `alpic deploy` builds from.

- [ ] **Step 1: Create `Dockerfile`**

```dockerfile
# syntax=docker/dockerfile:1

# Dockerfile for a Skybridge MCP server.
#
# Detects npm, yarn, or pnpm from the lockfile in your project.
# (For bun or deno, adapt the install/build/prune commands below.)
#
# No headless-browser setup is needed here — this app only calls the TMDb
# JSON API, it never scrapes a rendered page.

FROM node:24-slim AS build
WORKDIR /app

COPY package.json yarn.lock* package-lock.json* pnpm-lock.yaml* .npmrc* ./
RUN --mount=type=cache,target=/root/.npm \
    --mount=type=cache,target=/usr/local/share/.cache/yarn \
    --mount=type=cache,target=/root/.local/share/pnpm/store \
    if [ -f package-lock.json ]; then \
      npm ci; \
    elif [ -f yarn.lock ]; then \
      corepack enable yarn && yarn install --frozen-lockfile; \
    elif [ -f pnpm-lock.yaml ]; then \
      corepack enable pnpm && pnpm install --frozen-lockfile; \
    else \
      echo "No lockfile found." && exit 1; \
    fi

ENV NODE_ENV=production

COPY . .
RUN if [ -f package-lock.json ]; then \
      npm run build && npm prune --omit=dev; \
    elif [ -f yarn.lock ]; then \
      corepack enable yarn && yarn build && yarn install --frozen-lockfile --production=true; \
    elif [ -f pnpm-lock.yaml ]; then \
      corepack enable pnpm && pnpm build && pnpm prune --prod; \
    fi

# Runtime stage: copy built artifacts and prod deps, run as non-root.
FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json

USER node

EXPOSE 3000

# Run the built server directly rather than via `npm start` / `skybridge start`.
# Each wrapper adds a process layer that can swallow SIGTERM, which makes
# graceful shutdowns time out on platforms like Cloud Run, Fly, and k8s.
CMD ["node", "dist/__entry.js"]
```

- [ ] **Step 2: Actually build the image**

Run: `docker build -t imdb-mcp-app .`
Expected: image builds successfully with no errors. If it fails, read the actual error (don't guess) — common causes are a missing `package-lock.json` (run `npm install` first, from Task 1, and commit the lockfile) or a TypeScript error only caught during the containerized build.

- [ ] **Step 3: Actually run the container and verify a real tool call**

Run: `docker run --rm -p 3000:3000 --env-file .env imdb-mcp-app`

In another terminal, confirm the server is listening and responding (adjust if the server exposes a different health/MCP path than `/mcp`):

Run: `curl -i http://localhost:3000/mcp`
Expected: an HTTP response from the running container (not a connection error) — proves the compiled `dist/__entry.js` boots correctly under Docker, not just under `tsx`. Stop the container (Ctrl+C) once verified.

- [ ] **Step 4: Commit**

```bash
git add Dockerfile
git commit -m "feat: add Docker deployment configuration"
```
