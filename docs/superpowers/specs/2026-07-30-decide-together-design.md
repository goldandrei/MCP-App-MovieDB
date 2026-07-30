# Decide Together — Design

## Purpose

Let multiple real people in the same chat narrow a pool of movie candidates down to one pick, interactively — instead of getting a one-shot ranked list from `search-movies` that nobody can adjust.

## Scope (v1)

- Real-time, same-conversation use: e.g. one person likes action, another likes rom-com, and together they want to land on one movie.
- Interactive card: add/remove candidates directly, no need to re-prompt the assistant for each change.
- Add/remove is **purely visual** — the assistant is not told the final result. If the group wants to act on the outcome (e.g. "where can we watch it"), they name the movie in chat themselves.
- No new persistence, no cross-session state, no multi-user identity — everything lives in the card's local state for the lifetime of that one rendered view, same as the rest of this app.
- Not in v1: drill-into-detail from within the shortlist card (would compete with the remove button for the same click target), a "lock in"/confirm action that reports back to chat, real multi-person voting/reactions.

## Architecture

```
src/
  tools/
    shortlistMovies.ts       # new tool
  views/
    shortlist-list.tsx       # new view
  components/
    ShortlistCard.tsx        # new: stateful list + add/remove UI
```

Follows the existing pattern: a thin tool handler resolves input to `MovieSummary[]` and hands off to a view; the view owns all interactivity via `useCallTool`/local state, same as `MovieRankedList.tsx` already does for detail drill-down.

## Tool: `shortlist-movies`

```ts
{
  movies: Array<
    | { movie_id: number }
    | { title: string; year?: number }
  >   // max 25 entries, same cap used elsewhere in this app
}
```

Flow:
1. Resolve each entry: if `movie_id` is given, use it directly; if `title`/`year`, resolve via the same `searchMovieByTitle` used by every other tool.
2. Fetch each resolved id via `getMovieById` (same call `get-movie-details` uses) and down-project to the shared `MovieSummary` shape (id, title, year, rating, genres, posterUrl, overview) — the same output shape `search-movies`/`similar-movies`/`browse-movies`/`movie-collection` already use, so no new schema.
3. Resolved entries are **deduplicated by id**, keeping the first occurrence — same rule the in-card add flow uses, applied here too so the assistant can't seed the card with the same movie twice.
4. Entries that fail to resolve are **skipped, not fatal** — the call still succeeds with whatever did resolve, and the text summary says how many were dropped (e.g. "Added 9 of 10 movies — 1 not found").

The assistant is responsible for building the input array itself — e.g. two separate `search-movies` calls (one per person's stated taste) merged into one list — this tool's only job is turning "a list the assistant assembled" into one interactive card.

## View: the interactive card

- On load, seeds local React state from `toolInfo.output.movies`. From that point on, the **card owns the list**, not the tool result — no re-fetching, no re-rendering from props.
- **Remove**: an ✕ on each row filters it out of local state. Client-side only — no tool call, nothing sent back to chat.
- **Add**: a search box on the card. On submit, calls the *existing* `get-movie-details` tool via `useCallTool` (already wired up elsewhere for drill-down), takes the returned `movie`, down-projects it to the same summary shape, and appends it to local state. No new backend call needed for this — pure reuse.
- **Duplicate guard**: adding a title whose `id` is already in the list is a no-op.
- **Empty state**: removing every row shows "Your shortlist is empty — search to add a movie," matching the empty-state pattern used elsewhere (e.g. `MovieRankedList`'s `emptyMessage`).
- **Add-search error**: a failed/no-match search shows a small inline error near the search box rather than breaking the card.

## Data Flow (example)

1. User: "shortlist some action for me, rom-com for my partner."
2. Assistant calls `search-movies(genre="action", sort_by="rating")` and `search-movies(genre="romance", sort_by="rating")` — two ordinary existing calls.
3. Assistant merges the resulting ids and calls `shortlist-movies({ movies: [...] })`.
4. Card renders with all candidates; either person removes ones they don't want and adds anything missing via the search box, entirely within the card.
5. When the group is ready, they tell the assistant the outcome themselves (e.g. "we're going with Inception") — the assistant has no visibility into what was added/removed on the card.

## Error Handling

- Unresolvable entries in the initial `shortlist-movies` call are skipped, not fatal (see above).
- In-card add: no-match search shows an inline error, doesn't clear or break existing rows.
- Empty list after removals is a valid state with its own message, not an error.

## Testing

- Unit-tested (pure, no network, matching this codebase's existing convention): entry resolution/skip-on-failure logic, down-projection from `MovieDetail`/discover shape to `MovieSummary`, duplicate-id guard logic used by the add flow.
- Not unit tested: the live TMDb calls themselves (`getMovieById`, `searchMovieByTitle`) — already covered by existing tools' tests and verified manually against the live API per project convention.
- Manual verification: start `skybridge dev`, call `shortlist-movies` with a mixed valid/invalid input via devtools to confirm partial-success behavior, then exercise add/remove/duplicate/empty-state interactions in the rendered card directly.
