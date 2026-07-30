# Rotten Tomatoes Scores — Design

## Purpose

Add real Rotten Tomatoes Tomatometer (critics) and Popcornmeter/audience score to `get-movie-details`, alongside the TMDb rating and OMDb's IMDb rating/Metascore already shipped. This is the deferred follow-on project from `docs/superpowers/specs/2026-07-30-omdb-critic-scores-design.md`'s "Deferred: Rotten Tomatoes" section.

## Background: why this is buildable now

RT has no official API (public access closed ~2019-2020) and no dataset equivalent to IMDb's non-commercial dumps. This was a deliberate, informed decision by the user to accept scraping RT's site despite the ToS violation, on the condition it's a plain best-effort scraper — no evasion tooling (no proxy rotation, fingerprint spoofing, CAPTCHA-solving) — that degrades gracefully (omits the score) rather than fighting to stay unblocked.

Live research (plain HTTP `curl`, no browser) resolved both unknowns the deferred spec flagged:

1. **Title-to-page resolution:** RT's search is powered by Algolia. `rottentomatoes.com/search` embeds a public, search-only Algolia key (App ID `79FRDP12PN`, index `content_rt`) — this is Algolia's standard intended pattern for client-embeddable search, the same key any browser loading the RT search page already receives, not a discovered secret. Querying it returns hits with `title`, `vanity` (the URL slug), `releaseYear`, `type` (`"movie"`/`"tv"`). Confirmed a real disambiguation case exists in the data: a 1999 "Fight Club" (`vanity: "fight_club"`) and an unrelated 2023 "Fight Club" (`vanity: "fight_club_2023"`).
2. **Score extraction:** `rottentomatoes.com/m/<vanity>` returns HTML containing `<script type="application/json" data-json="reviewsData">{...}</script>`, whose JSON has both `criticsScore: {score, scorePercent, sentiment, certified}` and `audienceScore: {score, scorePercent, sentiment, certifiedFresh, reviewCount}` — server-rendered, no JS execution needed.

**No headless browser is required anywhere in this design.** Both steps are plain HTTP fetch + JSON parsing — much closer in shape and risk to the OMDb integration than a true scraping project.

## Scope (v1)

- `get-movie-details` only, via the existing `includeCriticScores` opt-in flag on `getMovieById` (added during the OMDb fix) — not `search-movies`/`similar-movies`/`browse-movies`/`movie-collection`/`shortlist-movies`, same reasoning as OMDb (list-view fan-out would hammer RT's site for no benefit).
- Both scores surfaced: `tomatometerScore` (critics) and `audienceScore` (audience), both 0-100, both come from the same single page fetch so there's no extra cost to getting both.
- No opt-out env var — RT scraping always runs when `includeCriticScores` is true (same as OMDb), with the same graceful-degradation-on-failure guarantee making an opt-out unnecessary.
- No new env var/API key at all — the Algolia credentials are RT's own public search infrastructure, hardcoded as constants, not per-operator secrets.

## Architecture

```
src/
  rottentomatoes/
    client.ts    # new: fetchRottenTomatoesData(title, year?) -> RottenTomatoesRawData | undefined.
                 # Step 1: POST to Algolia's public content_rt index to resolve
                 # title+year -> a vanity slug (via selectRottenTomatoesMatch).
                 # Step 2: fetch rottentomatoes.com/m/<vanity>, extract the
                 # data-json="reviewsData" script tag, JSON.parse it.
                 # Every failure mode returns undefined, never throws — same
                 # silent-fail contract as src/omdb/client.ts.
    mappers.ts   # new: pure — selectRottenTomatoesMatch(hits, title, year?) and
                 # toRottenTomatoesScores(raw?) -> { tomatometerScore?, audienceScore? }.
  tmdb/
    movies.ts    # getMovieById's existing includeCriticScores flag now also
                 # triggers fetchRottenTomatoesData, run in *parallel* with
                 # fetchOmdbData via Promise.all — both depend only on fields
                 # already present on the raw TMDb response (imdb_id, title,
                 # release_date), no dependency between the two calls. This
                 # also resolves the OMDb final-review's deferred minor finding
                 # about sequential OMDb latency, as a side effect.
  data/movie.ts  # movieDetailSchema: +tomatometerScore, +audienceScore (both
                 # optional numbers, 0-100 scale — same scale as metascore,
                 # distinct from the 0-10 rating/imdbRating scale).
  components/
    MovieDetailCard.tsx  # two more labeled chips: 🍅 tomatometerScore, 🍿 audienceScore.
```

The Algolia App ID and public search-only key are hardcoded constants in `client.ts` (like `TMDB_IMAGE_BASE` is today), not an env var — they're not an operator-specific secret. Worth flagging as a real (if low-probability) maintenance cost: RT could rotate this key or rename the index without notice, which would need a code fix on our end, not something an operator can remediate via configuration.

## Data Flow

1. `getMovieById(id, true)` fetches TMDb's detail as it does today.
2. In parallel: `fetchOmdbData(raw.imdb_id)` and `fetchRottenTomatoesData(raw.title, extractYear(raw.release_date))`.
3. Inside `fetchRottenTomatoesData`: `POST https://79FRDP12PN-dsn.algolia.net/1/indexes/content_rt/query` with headers `X-Algolia-Application-Id: 79FRDP12PN` and `X-Algolia-API-Key: 175588f6e5f8319b27702e4cc4013561`, body `{"query": title, "hitsPerPage": 5}` → `selectRottenTomatoesMatch` picks the right hit from the response's `hits` array (filters to `type === "movie"`, prefers an exact title match, narrows by year among ties, matching `selectTitleMatch`'s spirit but adapted to Algolia's hit shape, which has no `popularity` field to fall back on — Algolia's own relevance ranking substitutes for that) → `GET https://www.rottentomatoes.com/m/<vanity>` with a realistic static `User-Agent` header → extract and parse the `<script type="application/json" data-json="reviewsData">` tag's contents → return `{ criticsScore, audienceScore }`.
4. Merge: `{ ...toMovieDetail(raw), ...toImdbScores(omdbData), ...toRottenTomatoesScores(rtData) }`.

## Error Handling

Every failure mode degrades silently, same contract as OMDb: no Algolia hit matches, Algolia network error/non-2xx, the page fetch fails/non-2xx, the `reviewsData` script tag is missing (RT redesign) or its JSON fails to parse — all caught, logged via `console.error` with enough context to diagnose (which step failed, for which title), return `undefined`. `get-movie-details` can never fail because of RT.

One RT-specific residual risk: unlike OMDb (an exact `imdb_id` lookup), RT resolution matches by title/year, so an obscure or foreign-language title could resolve to the wrong page or no page at all — an accepted trade-off of matching by title rather than a shared ID, the same category of risk `searchMovieByTitle` already carries for TMDb.

The page fetch's static `User-Agent` string is plain, honest client identification (not evasion tooling) — without one, many sites including RT reject or degrade requests that identify as a generic HTTP client.

## Testing

- Unit-tested (pure, no network) in a new `tests/rottentomatoes.test.ts`: `selectRottenTomatoesMatch` — exact-title preference, year-based disambiguation among ties (using the real 1999-vs-2023 "Fight Club" case as a test fixture), `type` filtering (movie vs tv), no-match → `undefined`. `toRottenTomatoesScores` — valid strings → numbers, missing sub-objects → `undefined`.
- Not unit-tested (matches this codebase's convention): `fetchRottenTomatoesData`'s two network calls — verified manually against the live site once implemented.

## Configuration

None. No new env var, no `.env.example`/README changes needed — unlike OMDb, there is no per-operator key to manage.
