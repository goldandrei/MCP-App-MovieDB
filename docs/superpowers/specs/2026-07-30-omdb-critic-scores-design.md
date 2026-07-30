# OMDb Critic Scores — Design

## Purpose

Add real IMDb rating and Metacritic score to `get-movie-details`, sourced from the OMDb API (omdbapi.com), replacing the earlier "IMDb has no rating beyond TMDb's own" limitation. TMDb's own rating (`vote_average`) stays as-is; this is additive, not a replacement.

## Scope (v1)

- `get-movie-details` only. `search-movies`/`similar-movies`/`browse-movies`/`movie-collection`/`shortlist-movies` and their compact `MovieSummary` shape are untouched — calling OMDb per movie in a 25-item list would burn through OMDb's free-tier quota (1,000 req/day) and add real latency to list-style requests, for no clear benefit over the existing TMDb rating in that context.
- Two new fields: `imdbRating`, `metascore`. TMDb's existing `rating` field is untouched — all three surface side by side.
- `OMDB_API_KEY` is **optional**. Missing, invalid, rate-limited, or a movie OMDb has no match for — all degrade the same way: `get-movie-details` still succeeds, just without the two new fields. OMDb can never cause `get-movie-details` to fail.
- **Rotten Tomatoes is explicitly out of scope for this spec.** It has no API or dataset (OMDb's RT integration was revoked by RT in 2018); getting RT scores means scraping, which is a separate, much larger and more uncertain project (no stable movie IDs to resolve a page from, unclear whether a full headless browser is even needed) and will be brainstormed as its own follow-on spec.

## Architecture

```
src/
  omdb/
    client.ts    # new: fetchOmdbData(imdbId) -> OmdbResponse | undefined.
                 # Every failure mode (missing key, network error, non-2xx,
                 # OMDb's own Response:"False") returns undefined — never throws.
    mappers.ts   # new: pure — toImdbScores(raw?: OmdbResponse) -> { imdbRating?: number; metascore?: number }.
                 # Maps OMDb's "N/A" sentinel and unparsable strings to undefined.
  tmdb/
    movies.ts    # getMovieById extended: after fetching the raw TMDb detail (which already
                 # includes imdb_id), calls fetchOmdbData(raw.imdb_id) and merges
                 # { ...toMovieDetail(raw), ...toImdbScores(omdbData) }.
  data/movie.ts  # movieDetailSchema: +imdbRating (number, optional, 0-10 scale — same as `rating`),
                 # +metascore (number, optional, 0-100 scale — distinct from the other two;
                 # not comparable to imdbRating/rating without conversion).
  components/
    MovieDetailCard.tsx  # renders the two new fields as labeled chips alongside TMDb's rating.
```

`toMovieDetail` (TMDb's own mapper) is untouched — stays TMDb-only, no coupling to OMDb concerns. The merge happens in `movies.ts`, the existing orchestration layer for this kind of multi-source composition (same place `getWatchProviders` already lives).

## Data Flow

1. `getMovieById(id)` fetches `/movie/{id}?append_to_response=credits` from TMDb, as it does today — this response includes `imdb_id`.
2. It calls `fetchOmdbData(raw.imdb_id)` — a single OMDb request (`?apikey=...&i=tt...`), sequential (OMDb needs the id TMDb just supplied; no parallelization opportunity).
3. Result: `{ ...toMovieDetail(raw), ...toImdbScores(omdbData) }` — one merged `MovieDetail` object, same as every other tool's output shape today, just with two more optional fields.

## Error Handling

- Missing `OMDB_API_KEY`: `fetchOmdbData` returns `undefined` immediately, no network call attempted.
- Network error, timeout, non-2xx, or OMDb's `Response: "False"` (no match for that IMDb id): caught inside `fetchOmdbData`, logged via `console.error` for operator visibility, returns `undefined`.
- No `imdb_id` on the TMDb response (rare): `fetchOmdbData` receives `undefined`/`null` and short-circuits the same way.
- Net effect: `get-movie-details` cannot fail because of OMDb. Worst case, `imdbRating`/`metascore` are simply absent from the response — identical to today's behavior when `OMDB_API_KEY` isn't set.

## View Changes

`MovieDetailCard.tsx`'s `.meta` line currently shows an unlabeled `⭐ {rating}`. With up to three numbers now possible, each gets an explicit source label so they're never ambiguous:

```tsx
{movie.rating !== undefined && <span>TMDb ⭐ {movie.rating}</span>}
{movie.imdbRating !== undefined && <span>IMDb ⭐ {movie.imdbRating}</span>}
{movie.metascore !== undefined && <span>Metacritic {movie.metascore}</span>}
```

Each renders independently — a movie with no OMDb match just shows the TMDb chip, same as today.

## Testing

- Unit-tested (pure, no network), in a new `tests/omdb.test.ts`: `toImdbScores` — `"N/A"` → `undefined` for both fields, valid numeric strings → parsed numbers (no additional rounding — OMDb already returns `imdbRating` pre-formatted to 1 decimal and `Metascore` as a plain 0-100 integer), missing/malformed fields → `undefined`, `undefined` input (OMDb call failed/skipped) → `{}`.
- Not unit-tested (matches this codebase's existing convention — see README): `fetchOmdbData` itself, verified manually against the live OMDb API once implemented.

## Configuration

- `.env.example` gets a new line: `OMDB_API_KEY=` with a comment pointing to omdbapi.com/apikey.aspx (free tier).
- README's Setup section gets a one-line note that this key is optional and what's gained by setting it.

## Deferred: Rotten Tomatoes

RT scores are a separate, follow-on project — brainstormed and spec'd on its own once this ships. Known unknowns going in: RT has no stable numeric movie IDs (slug-based URLs), so resolving the right page for a given title is itself unsolved; and whether the Tomatometer score is present in RT's initial server-rendered HTML/embedded JSON (scrapeable via a plain fetch) or requires client-side JS execution (requiring a headless browser — a poor fit for this app's serverless deployment target) is unverified. Scraping RT was a deliberate, informed decision accepting ToS violation and fragility risk; it will be built as a best-effort scraper that degrades gracefully (omits the score) rather than one hardened against blocking.
