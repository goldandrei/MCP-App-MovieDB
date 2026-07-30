# Trakt Integration — Design

## Purpose

Let a user connect their Trakt.tv account to this MCP server, with the connection persisting across all future conversations (not just the current one), so a later feature (`surprise-me`, its own separate project) can exclude already-watched movies from recommendations. This spec covers **connection only** — establishing and maintaining the link. Fetching/using Trakt watch data is out of scope here; that belongs to whichever tool consumes it.

## Background: why this is the biggest project so far

Every feature built earlier this session (shortlist-movies, OMDb scores, Rotten Tomatoes scores) was a stateless addition to a single read-only tool. This is different in kind: it's the first feature requiring (a) persistent storage, (b) an OAuth flow with a third party (Trakt), and (c) a stable identity for "this particular end user" across separate conversations — something nothing in this codebase has any existing pattern for.

Investigation this session found the codebase's framework (Skybridge) already has everything needed, so no custom infrastructure has to be built from scratch:
- **`server.express`** — the underlying Express app is exposed directly (`server.express.get(path, handler)`), so hosting Trakt's OAuth redirect target (`/oauth/trakt/callback`) is straightforward.
- **Built-in OAuth resource-server support** — Skybridge can require the *calling MCP client* to present a token from a real identity provider (Clerk, Auth0, WorkOS, etc.) before invoking specific tools, and hands the tool handler a verified, stable `authInfo.clientId` for the signed-in user. This solves the "who is this, across separate conversations" problem: the same Clerk account signing in later gets the same `clientId`, so a stored Trakt link stays valid indefinitely rather than only for one chat session.
- **Per-tool auth** (`auth: { allowsAnonymous: true }`) — sign-in can be required for only the new Trakt-related tool(s), while all 8 existing tools stay exactly as anonymous/unauthenticated as they are today.

## Scope (v1)

- Clerk sign-in (via Skybridge's `clerkProvider`) gates one new tool: `connect-trakt`.
- All 8 existing tools (`search-movies`, `get-movie-details`, `similar-movies`, `browse-movies`, `where-to-watch`, `movie-collection`, `shortlist-movies`) are explicitly marked `allowsAnonymous: true` — no behavior change, no sign-in required, for anyone not using Trakt.
- `connect-trakt` either confirms an existing valid connection or returns a Trakt authorize link.
- A new `GET /oauth/trakt/callback` route completes the Trakt OAuth exchange and stores tokens.
- `getValidTraktAccessToken(clerkUserId)` is exported for a future consumer (surprise-me) to call — this spec doesn't call it from anywhere except `connect-trakt`'s own "already connected?" check.
- **Not in scope**: fetching Trakt watch history/watchlist, any new movie-recommendation logic, the `surprise-me` tool itself.
- **Not optional/gracefully-degrading like OMDb** — this is all-or-nothing configuration. If `CLERK_DOMAIN`/Trakt/Upstash env vars are unset, the rest of the app is completely unaffected (all existing tools keep working with zero config changes); only `connect-trakt` itself returns a clear "not configured" error.

## External Setup Required (user-driven, outside this codebase)

- **Clerk**: create an application, enable Dynamic Client Registration, set access tokens to JWT (not opaque) — required for Skybridge's `clerkProvider` to verify tokens via JWKS.
- **Trakt**: register an OAuth app at trakt.tv/oauth/applications; set its redirect URI to `<deployed-url>/oauth/trakt/callback`.
- **Upstash**: create a Redis database; get its REST URL + token (free tier).

## Architecture

```
src/
  auth/
    clerk.ts          # new: builds the OAuth resource-server config via
                       # skybridge's clerkProvider({ domain: CLERK_DOMAIN }),
                       # passed to McpServer's `oauth` option in server.ts.
                       # Returns undefined if CLERK_DOMAIN is unset, so
                       # server.ts can omit `oauth` entirely in that case.
  trakt/
    client.ts          # new: exchangeTraktCode(code) -> tokens,
                       # refreshTraktToken(refreshToken) -> tokens,
                       # buildTraktAuthorizeUrl(state) -> string.
  storage/
    redis.ts           # new: thin Upstash REST client — get/set/del with TTL,
                       # no SDK dependency, plain fetch against Upstash's REST API.
    traktTokens.ts      # new: storeTraktTokens(clerkUserId, tokens),
                       # getValidTraktAccessToken(clerkUserId) -> string | undefined
                       # (checks expiry, refreshes via trakt/client.ts if needed,
                       # re-stores the refreshed token). Returns undefined only for
                       # the soft case (never connected, or Trakt itself rejected
                       # the refresh) — a Redis connectivity failure instead
                       # *throws*, so the caller can tell "not connected" apart
                       # from "storage is unreachable" and show a different
                       # message for each (see Error Handling). Mirrors this
                       # codebase's existing pattern in `resolveShortlistEntry`,
                       # which similarly rethrows a hard/operator-facing failure
                       # while returning undefined for an ordinary soft failure.
  tools/
    connectTrakt.ts     # new: the only new user-facing tool this spec adds.
  server.ts             # modified: adds `oauth` config from auth/clerk.ts (if
                       # configured), mounts GET /oauth/trakt/callback via
                       # server.express.get(...), marks all 8 existing tools
                       # `auth: { allowsAnonymous: true }`, registers
                       # connect-trakt (no `auth` — defaults to sign-in-required).
```

## Data Flow

1. MCP client calls `connect-trakt`. Since this tool has no `allowsAnonymous`, Skybridge's OAuth middleware requires a valid Clerk-issued bearer token first — if not signed in, the client handles the sign-in prompt (standard MCP OAuth discovery, not something this codebase builds).
2. The handler receives the Clerk user's stable id via `extra.authInfo.clientId`, then calls `getValidTraktAccessToken(clerkUserId)`.
3. **Already connected** (valid or refreshable token found in Redis) → replies "You're already connected to Trakt."
4. **Not connected** → generates a random `state`, stores `{ clerkUserId }` in Redis keyed by it (short TTL, ~10 minutes — just bridges the redirect round-trip), replies with `buildTraktAuthorizeUrl(state)`.
5. User authorizes on trakt.tv → redirected to `GET /oauth/trakt/callback?code&state`. The route looks up `state` in Redis → gets `clerkUserId` → exchanges the code for tokens via `exchangeTraktCode` → stores `{ access_token, refresh_token, expires_at }` in Redis keyed by `clerkUserId` (long-lived, no short TTL) → deletes the used state entry → responds with a small static success page.
6. Any future `getValidTraktAccessToken(clerkUserId)` call (this spec's own re-check, or later `surprise-me`) transparently refreshes an expired access token via the stored refresh token and re-stores the result.

## Error Handling

- **Missing Clerk/Trakt/Upstash config**: all-or-nothing for this feature. `server.ts` only builds the `oauth` option if `CLERK_DOMAIN` is set. `connect-trakt` returns a clear "not configured" tool error if any of the three services' env vars are missing — the rest of the app is unaffected.
- **Trakt code-exchange failure** (bad code, network error): the callback route shows a plain error HTML page, doesn't crash.
- **Trakt refresh failure** (revoked/invalid refresh token): `getValidTraktAccessToken` returns `undefined`, treated as "not connected" — `connect-trakt` offers to reconnect rather than erroring.
- **Redis unavailable**: unlike OMDb/RT's enrichment pattern, Redis is this feature's backbone, not decoration. `getValidTraktAccessToken` throws on a connectivity failure (rather than returning `undefined`, which is reserved for "never connected"/"refresh rejected"); `connect-trakt`'s handler catches this specifically and returns a clear "temporarily unavailable, try again" tool error, rather than the generic "here's how to connect" message an `undefined` result would otherwise produce — an already-connected user must never be told to reconnect just because storage was briefly unreachable.

## Testing

- Unit-tested (pure, no network): `buildTraktAuthorizeUrl(state)` (URL construction), token-expiry logic (e.g. `isTokenExpired(expiresAt, now)`).
- Not unit-tested (network-calling, matches this codebase's established convention): Trakt token exchange/refresh, Upstash Redis calls — verified manually against the live services.

## Configuration

New env vars, all required together for this feature specifically: `CLERK_DOMAIN`, `TRAKT_CLIENT_ID`, `TRAKT_CLIENT_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. None of the 8 existing tools are affected if these are left unset.

## Deferred: everything that consumes the connection

Fetching Trakt's watched history/watchlist, cross-referencing it against recommendations, and the `surprise-me` tool itself are a separate follow-on project, brainstormed and spec'd on its own once this ships and a real Trakt connection can be verified end-to-end.
