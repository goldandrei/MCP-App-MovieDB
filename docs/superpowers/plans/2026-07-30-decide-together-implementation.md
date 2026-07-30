# Decide Together Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `shortlist-movies` tool and an interactive card so multiple people in the same chat can add/remove movie candidates while deciding together what to watch.

**Architecture:** A new stateless tool (`shortlist-movies`) resolves a list of `{movie_id}`/`{title, year?}` entries to `MovieSummary[]` (reusing `getMovieById`/`searchMovieByTitle`, deduped by id, unresolved entries skipped not fatal) and hands it to a new view. The view seeds local React state from the tool result and owns all further interaction itself: remove is a pure client-side state filter, add calls the *existing* `get-movie-details` tool via `useCallTool` and appends the down-projected result. Nothing is reported back to the chat/model once seeded.

**Tech Stack:** TypeScript, Zod, Skybridge (`skybridge/server`, `skybridge/web`), React, `node:test` for unit tests.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-07-30-decide-together-design.md`.
- Max 25 entries per `shortlist-movies` call (same cap `movie-collection`/`search-movies` use).
- Add/remove on the card is purely client-side — no tool call reports the outcome back to chat; no "lock in" confirmation step exists in v1.
- No new persistence, no server-side session state, no cross-session identity.
- No drill-into-detail-on-row-click in the shortlist card in v1 (would compete with the remove button for the same click target).
- ESM imports use explicit `.js` extensions even from `.ts`/`.tsx` source (existing convention throughout `src/`).
- Pure logic lives in `src/tmdb/mappers.ts` and is unit-tested in `tests/mappers.test.ts` (`node:test`, `node:assert/strict`); code that calls TMDb directly is **not** unit-tested — verified manually against the live API instead (this codebase's established convention, see `README.md`).
- Skybridge enforces one view component per tool — every new tool needs its own `view.component` name, and `.skybridge/views.d.ts` is regenerated automatically by `skybridge dev`/`skybridge build` picking up that name (do not hand-edit it).

---

### Task 1: Pure mapper additions — `toMovieSummaryFromDetail` and `dedupeById`

**Files:**
- Modify: `src/tmdb/mappers.ts` (append after `toMovieDetail`, currently ending at line 188)
- Modify: `tests/mappers.test.ts` (extend the import on line 3; append new tests)

**Interfaces:**
- Produces: `toMovieSummaryFromDetail(detail: MovieDetail): MovieSummary` — drops `runtimeMinutes`, `director`, `cast`, `imdbUrl`; keeps `id`, `title`, `year`, `rating`, `genres`, `posterUrl`, `overview`.
- Produces: `dedupeById<T extends { id: number }>(items: T[]): T[]` — keeps the first occurrence of each `id`, preserves order.
- Both are used by Task 2 (`resolveShortlistEntry`, the tool handler) and Task 3 (`ShortlistCard`'s add flow).

- [ ] **Step 1: Write the failing tests**

Change the import on line 3 of `tests/mappers.test.ts` from:

```ts
import { posterUrl, extractYear, roundRating, selectBestMatch, selectTitleMatch, toMovieSummary, toMovieDetail, isFutureRelease, toWatchProviders, providerSearchUrl, hasReleaseData, sortCollectionParts } from "../src/tmdb/mappers.js";
```

to:

```ts
import { posterUrl, extractYear, roundRating, selectBestMatch, selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, dedupeById, isFutureRelease, toWatchProviders, providerSearchUrl, hasReleaseData, sortCollectionParts } from "../src/tmdb/mappers.js";
```

Then append these tests at the end of the file:

```ts
test("toMovieSummaryFromDetail projects a MovieDetail down to the MovieSummary shape, dropping detail-only fields", () => {
  const summary = toMovieSummaryFromDetail({
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    runtimeMinutes: 139,
    genres: ["Drama", "Thriller"],
    director: "David Fincher",
    cast: ["Edward Norton", "Brad Pitt"],
    overview: "A ticking-time-bomb insomniac...",
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
    imdbUrl: "https://www.imdb.com/title/tt0137523/",
  });
  assert.deepEqual(summary, {
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    genres: ["Drama", "Thriller"],
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
});

test("toMovieSummaryFromDetail carries through undefined optional fields as-is", () => {
  const summary = toMovieSummaryFromDetail({ id: 1, title: "No Frills", genres: [], cast: [] });
  assert.deepEqual(summary, { id: 1, title: "No Frills", year: undefined, rating: undefined, genres: [], posterUrl: undefined, overview: undefined });
});

test("dedupeById keeps the first occurrence of each id and drops later duplicates", () => {
  const items = [{ id: 1, title: "A" }, { id: 2, title: "B" }, { id: 1, title: "A duplicate, should be dropped" }];
  assert.deepEqual(dedupeById(items), [{ id: 1, title: "A" }, { id: 2, title: "B" }]);
});

test("dedupeById returns an empty array unchanged", () => {
  assert.deepEqual(dedupeById([]), []);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL — `toMovieSummaryFromDetail` and `dedupeById` are not exported from `../src/tmdb/mappers.js` yet (TypeScript/module resolution error via `tsx --test`).

- [ ] **Step 3: Implement the two functions**

Append to `src/tmdb/mappers.ts` (after `toMovieDetail`, i.e. after current line 188):

```ts

export function toMovieSummaryFromDetail(detail: MovieDetail): MovieSummary {
  return {
    id: detail.id,
    title: detail.title,
    year: detail.year,
    rating: detail.rating,
    genres: detail.genres,
    posterUrl: detail.posterUrl,
    overview: detail.overview,
  };
}

/** Keeps the first occurrence of each `id`, preserving order — used to collapse duplicate entries in a shortlist. */
export function dedupeById<T extends { id: number }>(items: T[]): T[] {
  const seen = new Set<number>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS (all tests in `tests/mappers.test.ts`, including the four new ones).

- [ ] **Step 5: Commit**

```bash
git add src/tmdb/mappers.ts tests/mappers.test.ts
git commit -m "feat: add toMovieSummaryFromDetail and dedupeById mappers"
```

---

### Task 2: `shortlist-movies` tool + minimal (read-only) view

**Files:**
- Modify: `src/tmdb/movies.ts` (add `resolveShortlistEntry`, import `toMovieSummaryFromDetail`)
- Create: `src/tools/shortlistMovies.ts`
- Modify: `src/server.ts` (register the new tool)
- Create: `src/views/shortlist-list.tsx` (minimal — reuses the existing `MovieRankedList` component read-only, same pattern as `movie-collection-list.tsx`; Task 3 upgrades this to the interactive card)

**Interfaces:**
- Consumes: `toMovieSummaryFromDetail` (Task 1, `src/tmdb/mappers.js`), `searchMovieByTitle(title, year?): Promise<number | undefined>` and `getMovieById(id): Promise<MovieDetail | undefined>` (already in `src/tmdb/movies.ts`), `searchMoviesOutputSchema` and `MovieSummary` (already in `src/data/movie.ts`), `isTmdbConfigurationError` (already in `src/tmdb/client.ts`), `MovieRankedList` default export (already in `src/components/MovieRankedList.tsx`).
- Produces: `resolveShortlistEntry(entry: { movie_id?: number; title?: string; year?: number }): Promise<MovieSummary | undefined>` — used by this task's own tool handler and reused nowhere else yet. `shortlistMoviesTool` / `handleShortlistMovies` — registered in `server.ts`, consumed by Task 3's view via `useToolInfo<"shortlist-movies">()`.

This task has no automated tests (it's network-calling TMDb glue code, matching this codebase's existing convention — see Global Constraints). Verify manually at the end via the running dev server.

- [ ] **Step 1: Add `resolveShortlistEntry` to `src/tmdb/movies.ts`**

Change the import on line 4-6 of `src/tmdb/movies.ts` from:

```ts
import {
  selectTitleMatch, toMovieSummary, toMovieDetail, isFutureRelease, toWatchProviders, hasReleaseData, sortCollectionParts,
  type TmdbMovieSummary, type TmdbMovieDetail, type TmdbWatchProvidersRegion, type CollectionSort,
} from "./mappers.js";
```

to:

```ts
import {
  selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, isFutureRelease, toWatchProviders, hasReleaseData, sortCollectionParts,
  type TmdbMovieSummary, type TmdbMovieDetail, type TmdbWatchProvidersRegion, type CollectionSort,
} from "./mappers.js";
```

Then append at the end of `src/tmdb/movies.ts` (after `getCollectionMovies`, currently ending at line 104):

```ts

export type ShortlistEntryInput = { movie_id?: number; title?: string; year?: number };

/**
 * Resolves one shortlist entry to a full movie summary. Returns undefined
 * (rather than throwing) when the entry has neither a usable movie_id nor a
 * title, or when title/id resolution comes up empty — the caller is
 * responsible for treating that as "skip this one", not a fatal error.
 */
export async function resolveShortlistEntry(entry: ShortlistEntryInput): Promise<MovieSummary | undefined> {
  let movieId = entry.movie_id;
  if (movieId === undefined) {
    if (!entry.title) return undefined;
    movieId = await searchMovieByTitle(entry.title, entry.year);
    if (movieId === undefined) return undefined;
  }
  const movie = await getMovieById(movieId);
  return movie ? toMovieSummaryFromDetail(movie) : undefined;
}
```

- [ ] **Step 2: Create `src/tools/shortlistMovies.ts`**

```ts
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { resolveShortlistEntry } from "../tmdb/movies.js";
import { dedupeById } from "../tmdb/mappers.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const shortlistMoviesTool = {
  name: "shortlist-movies",
  description: "Build an interactive shortlist card from a list of movies you've already identified (by title or movie_id), so multiple people in this chat can add or remove candidates directly on the card while deciding together what to watch. Gather the candidates yourself first (e.g. separate search-movies or similar-movies calls for each person's taste) and pass them all here to render as one shared, adjustable list. Not for a single ranked search result — search-movies already covers that.",
  inputSchema: {
    movies: z.array(z.object({
      movie_id: z.number().int().optional().describe("TMDb movie id, if already known (e.g. from a prior search-movies/similar-movies/get-movie-details result) — takes precedence over title/year."),
      title: z.string().min(1).optional().describe("Movie title, if movie_id isn't known yet. Required unless movie_id is given."),
      year: z.number().int().optional().describe("Release year, to disambiguate when multiple movies share the exact same title — only used alongside title."),
    })).min(1).max(25).describe("Movies to seed the shortlist with (max 25). Each entry needs either movie_id or title."),
  },
  outputSchema: searchMoviesOutputSchema,
  annotations: { title: "Build a shortlist", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  _meta: { "openai/toolInvocation/invoking": "Building your shortlist…", "openai/toolInvocation/invoked": "Shortlist ready." },
  view: {
    component: "shortlist-list",
    description: "Interactive shortlist card — add or remove candidates while deciding together.",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
    },
  },
} as const;

type ShortlistMoviesInput = {
  movies: Array<{ movie_id?: number; title?: string; year?: number }>;
};

export async function handleShortlistMovies(input: ShortlistMoviesInput) {
  try {
    const resolved = await Promise.all(input.movies.map(resolveShortlistEntry));
    const found = resolved.filter((movie): movie is NonNullable<typeof movie> => movie !== undefined);
    const movies = dedupeById(found);
    const droppedCount = input.movies.length - found.length;
    const text = movies.length === 0
      ? "Could not find any of the requested movies."
      : droppedCount > 0
        ? `Added ${movies.length} of ${input.movies.length} movies to your shortlist — ${droppedCount} not found.`
        : `Added ${movies.length} movie${movies.length === 1 ? "" : "s"} to your shortlist.`;
    return {
      structuredContent: { movies },
      content: [{ type: "text" as const, text }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("shortlist-movies failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
```

- [ ] **Step 3: Register the tool in `src/server.ts`**

Change `src/server.ts` from:

```ts
import { McpServer } from "skybridge/server";
import { searchMoviesTool, handleSearchMovies } from "./tools/searchMovies.js";
import { getMovieDetailsTool, handleGetMovieDetails } from "./tools/getMovieDetails.js";
import { similarMoviesTool, handleSimilarMovies } from "./tools/similarMovies.js";
import { browseMoviesTool, handleBrowseMovies } from "./tools/browseMovies.js";
import { whereToWatchTool, handleWhereToWatch } from "./tools/whereToWatch.js";
import { movieCollectionTool, handleMovieCollection } from "./tools/movieCollection.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
).registerTool(searchMoviesTool, handleSearchMovies)
  .registerTool(getMovieDetailsTool, handleGetMovieDetails)
  .registerTool(similarMoviesTool, handleSimilarMovies)
  .registerTool(browseMoviesTool, handleBrowseMovies)
  .registerTool(whereToWatchTool, handleWhereToWatch)
  .registerTool(movieCollectionTool, handleMovieCollection);

export default await server.run();
export type AppType = typeof server;
```

to:

```ts
import { McpServer } from "skybridge/server";
import { searchMoviesTool, handleSearchMovies } from "./tools/searchMovies.js";
import { getMovieDetailsTool, handleGetMovieDetails } from "./tools/getMovieDetails.js";
import { similarMoviesTool, handleSimilarMovies } from "./tools/similarMovies.js";
import { browseMoviesTool, handleBrowseMovies } from "./tools/browseMovies.js";
import { whereToWatchTool, handleWhereToWatch } from "./tools/whereToWatch.js";
import { movieCollectionTool, handleMovieCollection } from "./tools/movieCollection.js";
import { shortlistMoviesTool, handleShortlistMovies } from "./tools/shortlistMovies.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
).registerTool(searchMoviesTool, handleSearchMovies)
  .registerTool(getMovieDetailsTool, handleGetMovieDetails)
  .registerTool(similarMoviesTool, handleSimilarMovies)
  .registerTool(browseMoviesTool, handleBrowseMovies)
  .registerTool(whereToWatchTool, handleWhereToWatch)
  .registerTool(movieCollectionTool, handleMovieCollection)
  .registerTool(shortlistMoviesTool, handleShortlistMovies);

export default await server.run();
export type AppType = typeof server;
```

- [ ] **Step 4: Create the minimal view `src/views/shortlist-list.tsx`**

```tsx
import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import MovieRankedList from "../components/MovieRankedList.js";

export default function ShortlistList() {
  const toolInfo = useToolInfo<"shortlist-movies">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Building your shortlist…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong building the shortlist.</Status>
      : <MovieRankedList movies={toolInfo.output.movies} emptyMessage="Could not find any of the requested movies." />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}
```

This intentionally reuses the existing read-only `MovieRankedList` — Task 3 replaces it with the interactive `ShortlistCard`.

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck:tests`
Expected: no errors.

- [ ] **Step 6: Manually verify against the live dev server**

Run: `npm run dev` (note the local URL it prints — devtools runs on that port).

Open the printed devtools URL in a browser and confirm `shortlist-movies` is listed with the schema above, **or** call it directly:

```bash
curl -s -X POST http://localhost:<port>/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"shortlist-movies","arguments":{"movies":[{"title":"Fight Club"},{"title":"Fight Club"},{"title":"This Movie Definitely Does Not Exist Xyz123"}]}}}'
```

Expected: `structuredContent.movies` has exactly **one** entry (Fight Club — the duplicate collapses via `dedupeById`), and the text says `"Added 1 of 3 movies to your shortlist — 1 not found, 1 duplicate."` (the bogus title is skipped, not fatal).

Confirm `.skybridge/views.d.ts` now includes `"shortlist-list": true;` in `ViewNameRegistry` (auto-regenerated by the dev server — do not hand-edit).

- [ ] **Step 7: Commit**

```bash
git add src/tmdb/movies.ts src/tools/shortlistMovies.ts src/server.ts src/views/shortlist-list.tsx .skybridge/views.d.ts
git commit -m "feat: add shortlist-movies tool with a minimal read-only view"
```

---

### Task 3: Interactive `ShortlistCard` (add/remove) + styling

**Files:**
- Create: `src/components/ShortlistCard.tsx`
- Modify: `src/views/shortlist-list.tsx` (swap `MovieRankedList` for `ShortlistCard`)
- Modify: `src/index.css` (append shortlist-specific classes)

**Interfaces:**
- Consumes: `MovieSummary` (`src/data/movie.ts`), `toMovieSummaryFromDetail` (Task 1, `src/tmdb/mappers.js`), `useCallTool` (`src/helpers.js`, already generated for the `"get-movie-details"` tool — same hook `MovieRankedList.tsx` already uses).
- Produces: `ShortlistCard` default export, props `{ initialMovies: MovieSummary[] }` — consumed by `shortlist-list.tsx`.

No automated tests (React view code isn't unit-tested anywhere in this codebase — verified manually via the devtools view preview, matching existing convention).

- [ ] **Step 1: Create `src/components/ShortlistCard.tsx`**

```tsx
import { useState } from "react";
import { useCallTool } from "../helpers.js";
import { toMovieSummaryFromDetail } from "../tmdb/mappers.js";
import type { MovieSummary } from "../data/movie.js";

export default function ShortlistCard({ initialMovies }: { initialMovies: MovieSummary[] }) {
  const [movies, setMovies] = useState<MovieSummary[]>(initialMovies);
  const [query, setQuery] = useState("");
  const [addError, setAddError] = useState<string | undefined>();
  const { callTool, isPending } = useCallTool("get-movie-details");

  const removeMovie = (id: number) => setMovies((prev) => prev.filter((movie) => movie.id !== id));

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    const title = query.trim();
    if (!title) return;
    setAddError(undefined);
    callTool(
      { title },
      {
        onSuccess: (result) => {
          if (result.isError || !result.structuredContent?.movie) {
            setAddError(`No movie found matching "${title}".`);
            return;
          }
          const summary = toMovieSummaryFromDetail(result.structuredContent.movie);
          setMovies((prev) => (prev.some((movie) => movie.id === summary.id) ? prev : [...prev, summary]));
          setQuery("");
        },
        onError: () => setAddError(`No movie found matching "${title}".`),
      },
    );
  };

  return (
    <main className="shortlist">
      <form className="shortlist-add" onSubmit={handleAdd}>
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Add a movie by title…"
          disabled={isPending}
        />
        <button type="submit" disabled={isPending || query.trim().length === 0}>
          {isPending ? "Searching…" : "Add"}
        </button>
      </form>
      {addError && <p className="shortlist-add-error">{addError}</p>}
      {movies.length === 0 ? (
        <p className="movie-status">Your shortlist is empty — search to add a movie.</p>
      ) : (
        <ul className="shortlist-rows">
          {movies.map((movie) => (
            <li className="movie-row shortlist-row" key={movie.id}>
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
              <button type="button" className="remove-button" onClick={() => removeMovie(movie.id)} aria-label={`Remove ${movie.title}`}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
```

- [ ] **Step 2: Wire it into the view — modify `src/views/shortlist-list.tsx`**

Replace the whole file with:

```tsx
import "../index.css";
import { useToolInfo } from "../helpers.js";
import { useAutoResize } from "../hooks/useAutoResize.js";
import ShortlistCard from "../components/ShortlistCard.js";

export default function ShortlistList() {
  const toolInfo = useToolInfo<"shortlist-movies">();
  const rootRef = useAutoResize<HTMLDivElement>();
  const content = !toolInfo.isSuccess
    ? <Status>Building your shortlist…</Status>
    : !toolInfo.output
      ? <Status>Something went wrong building the shortlist.</Status>
      : <ShortlistCard initialMovies={toolInfo.output.movies} />;
  return <div ref={rootRef}>{content}</div>;
}

function Status({ children }: { children: React.ReactNode }) {
  return <main className="movie-status">{children}</main>;
}
```

- [ ] **Step 3: Add styling — append to `src/index.css`**

```css

.shortlist {
  font-family: system-ui, sans-serif;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.5rem;
}

.shortlist-add {
  display: flex;
  gap: 0.5rem;
}

.shortlist-add input {
  flex: 1;
  padding: 0.4rem 0.6rem;
  border: 1px solid #ccc;
  border-radius: 6px;
  font: inherit;
}

.shortlist-add button {
  padding: 0.4rem 0.8rem;
  border: 1px solid #ccc;
  border-radius: 6px;
  background: #f7f7f7;
  font: inherit;
  cursor: pointer;
}

.shortlist-add button:disabled {
  cursor: default;
  color: #888;
}

.shortlist-add-error {
  color: #b3261e;
  font-size: 0.85rem;
  margin: 0;
}

.shortlist-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.shortlist-row {
  cursor: default;
}

.shortlist-row:hover {
  border-color: #ddd;
  background: none;
}

.remove-button {
  align-self: flex-start;
  border: none;
  background: none;
  font: inherit;
  color: #888;
  cursor: pointer;
  padding: 0.15rem 0.4rem;
  border-radius: 4px;
  flex-shrink: 0;
}

.remove-button:hover {
  color: #b3261e;
  background: #fdecea;
}
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck:tests`
Expected: no errors.

- [ ] **Step 5: Manually verify in the devtools view preview**

Run: `npm run dev`, open the printed devtools URL, invoke `shortlist-movies` with:

```json
{ "movies": [{ "title": "Fight Club" }, { "title": "The Matrix" }, { "title": "Se7en" }] }
```

In the rendered card, confirm:
- All three movies render with poster/rating/genres/overview.
- Clicking ✕ on one row removes it instantly with no network activity (check devtools network tab if available) and no change to the chat/tool-call log.
- Typing an existing title (e.g. "The Matrix" again) into the add box and submitting does **not** create a duplicate row.
- Typing a real new title (e.g. "Inception") and submitting appends it as a new row, sourced from a live `get-movie-details` call.
- Typing a nonsense title (e.g. "Zzzznotamovie123") shows the inline error message and does not add a row or crash the card.
- Removing every row shows "Your shortlist is empty — search to add a movie."

- [ ] **Step 6: Run the full test suite**

Run: `npm test`
Expected: PASS (unchanged from Task 1 — this task added no new automated tests, by design).

- [ ] **Step 7: Commit**

```bash
git add src/components/ShortlistCard.tsx src/views/shortlist-list.tsx src/index.css
git commit -m "feat: make the shortlist card interactive (add/remove)"
```
