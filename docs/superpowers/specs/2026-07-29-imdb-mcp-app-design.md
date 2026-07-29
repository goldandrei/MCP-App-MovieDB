# IMDB MCP App — Design

## Purpose

An MCP server (Skybridge/Alpic stack, same setup as GameScope) that lets a user ask Claude natural-language movie questions — "top 10 popular movies", "highest rated movie", "top 10 popular horror movies", "10 movies with Nicolas Cage" — and get back rendered movie lists/details, sourced from live data rather than the model's training knowledge.

## Data Source

**TMDb (The Movie Database) REST API**, not IMDb scraping.

Rationale: IMDb has no public API. TMDb offers a free API key, a robust `/discover/movie` endpoint with genre/cast-or-crew/sort/date filters, and returns stable IDs and metadata. Its `popularity`/`vote_average` metrics are TMDb's own (not scraped IMDb numbers), which is an accepted trade-off for v1 in exchange for a stable, ToS-compliant, well-documented API instead of scraping IMDb's pages directly.

Because the data source is a JSON API, **no scraping, no Playwright, and no headless-browser Docker setup is needed** — that entire branch of the standing lessons doc doesn't apply to this project.

## Query Parsing Model

Claude (the chat host) is the NLP layer. Our MCP tools expose explicit, Zod-typed parameters; Claude reads the user's natural-language request and fills in the params itself when calling a tool. Our server does no prompt parsing or raw-text handling — this is the standard MCP pattern and matches how GameScope worked.

## Scope (v1)

- Movies only (no TV shows).
- Two tools: search/filter/sort (`search_movies`) and single-movie detail lookup (`get_movie_details`).
- Not in v1 (explicitly deferred): "similar to X", "now playing in theaters", "trending this week", TV shows, multi-turn disambiguation prompts for ambiguous names.

## Architecture

```
src/
  tmdb/
    client.ts       # thin fetch wrapper for TMDb (auth header, base URL, error mapping)
    genres.ts       # genre name <-> TMDb genre id (pure, hardcoded table + fetch fallback)
    people.ts       # resolve a person name -> TMDb person id via /search/person
    queryBuilder.ts # pure: our filters -> TMDb /discover/movie query params
  tools/
    searchMovies.ts     # tool 1
    getMovieDetails.ts  # tool 2
  views/
    MovieList.tsx    # ranked-list-rows results view
    MovieDetail.tsx  # poster + side-info detail view
  schemas/
    movie.ts         # Zod schemas for tool input/output
```

Each module has one clear responsibility: `client.ts` knows nothing about genres or people; `queryBuilder.ts` is pure and has no network calls; `tools/*.ts` orchestrate resolution + query building + the TMDb call + view-model mapping.

## Tools

### `search_movies`

```ts
{
  genre?: string          // e.g. "horror" -> resolved to TMDb genre id
  person?: string         // actor OR director name -> resolved to TMDb person id (matches either role via TMDb's with_people param)
  sort_by?: "popularity" | "rating" | "newest" | "oldest"   // default "popularity"
  min_year?: number
  max_year?: number
  limit?: number          // default 10, capped at 25
}
```

Flow:
1. Resolve `genre` → TMDb genre id (local table lookup) and/or `person` → TMDb person id (`/search/person`, top match by popularity), in parallel if both are given.
2. Build a `/discover/movie` query via `queryBuilder.ts`: `with_genres`, `with_people`, `sort_by` (mapped to TMDb's `popularity.desc` / `vote_average.desc` / `primary_release_date.desc` / `primary_release_date.asc`), `primary_release_date.gte`/`.lte` from `min_year`/`max_year`.
3. When `sort_by` is `"rating"`, inject `vote_count.gte: 200` so low-vote outlier titles can't top the list.
4. Call TMDb, map results to the view model, render `MovieList.tsx`.

### `get_movie_details`

```ts
{
  title: string   // resolved via /search/movie, best match by popularity
}
```

Flow: resolve `title` → TMDb movie id (`/search/movie`) → fetch `/movie/{id}?append_to_response=credits` → map to view model (poster, backdrop, synopsis, runtime, director, top cast) → render `MovieDetail.tsx`.

### Assumptions (explicit, v1)

- Name resolution (person or title) always takes TMDb's top match by popularity. No disambiguation round-trip to the user for ambiguous names (e.g. common actor names) — if the match is wrong, the user rephrases.
- `min_year`/`max_year` work standalone, without genre/person (e.g. "movies from the 90s").

## Views

- **`MovieList.tsx`** — ranked rows (#1, #2, …), each showing a small poster thumbnail, title, year, ⭐ rating, genres, and top cast.
- **`MovieDetail.tsx`** — poster on the left; title, year, rating, runtime, genres, director, cast, and synopsis stacked beside it.
- Both are plain React components that receive pre-shaped data from the tool handler — no client-side fetching.

(Both layouts were validated via mockups during brainstorming: ranked-list-rows won over a poster grid and a plain table for search results; poster+side-info won over a full-width backdrop-led layout for detail view.)

## Error Handling

- **Person/title not found**: TMDb search returns zero results → tool returns a clear error string (e.g. `"No person found matching 'Nicolass Cage'"`) for Claude to relay.
- **Genre not recognized**: validated against TMDb's genre list up front → error lists valid genre names.
- **TMDb API failure/timeout**: surfaced as a generic tool error. No retry logic in v1 — TMDb is reliable enough that the added complexity isn't justified.
- **Zero results after filtering** (e.g. an absurd year range): returns an empty list with an explanatory message — this is a valid outcome, not an error.

## Testing

- **TDD, unit-tested** (pure, no network): `queryBuilder.ts` (filters → TMDb params, including the vote-count floor logic), `genres.ts` name↔id mapping, the "pick best match by popularity" resolver logic, and the TMDb→view-model mappers (rating rounding, poster URL construction).
- **Not unit tested** (per this codebase's convention — no mocking framework): the actual `fetch` calls in `client.ts`/`people.ts`. Verified instead via disposable `tsx` smoke-test scripts against the live TMDb API, output inspected, then deleted.
- Re-verify behavior in both dev (`tsx` running source directly) and the Alpic Docker build before calling any fix or feature complete, per the standing project lessons doc — though since there's no Playwright/child-process worker here, the dev/prod split is lower-risk than in the scraping case.

## Deployment

Standard Skybridge/Alpic flow: `skybridge dev` for local hot-reload dev loop, `alpic tunnel --port 3000` to get a shareable `{tunnel-url}/mcp` URL for testing in Claude/ChatGPT before deploying, `alpic deploy` to build and ship the Dockerfile-based container. `TMDB_API_KEY` is supplied as an environment variable/secret at deploy time.
