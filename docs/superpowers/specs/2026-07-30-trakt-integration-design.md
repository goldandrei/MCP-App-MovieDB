# Trakt Integration — Design

## Purpose

Let a user connect their Trakt.tv account to this MCP server, with the connection persisting across all future conversations (not just the current one), so a later feature (`surprise-me`, its own separate project) can exclude already-watched movies from recommendations. This spec covers **connection only** — establishing and maintaining the link. Fetching/using Trakt watch data is out of scope here; that belongs to whichever tool consumes it.

## Background: why this is the biggest project so far

Every feature built earlier this session (shortlist-movies, OMDb scores, Rotten Tomatoes scores) was a stateless addition to a single read-only tool. This is different in kind: it's the first feature requiring (a) persistent storage, (b) an OAuth flow with a third party (Trakt), and (c) a stable identity for "this particular end user" across separate conversations — something nothing in this codebase has any existing pattern for.

Investigation this session found the codebase's framework (Skybridge) already has most of what's needed, plus one real constraint that changed the OAuth approach:
- **Built-in OAuth resource-server support** — Skybridge can require the *calling MCP client* to present a token from a real identity provider (Clerk, Auth0, WorkOS, etc.) before invoking specific tools, and hands the tool handler a verified, stable `authInfo.extra.subject` for the signed-in user. This solves the "who is this, across separate conversations" problem: the same Clerk account signing in later gets the same `authInfo.extra.subject`, so a stored Trakt link stays valid indefinitely rather than only for one chat session.
- **Per-tool auth** (`auth: { allowsAnonymous: true }`) — sign-in can be required for only the new Trakt-related tool(s), while all 7 existing tools stay exactly as anonymous/unauthenticated as they are today.
- **`server.express` exists but doesn't help here** — the underlying Express app is exposed directly (`server.express.get(path, handler)`), which looked at first like the way to host a Trakt OAuth redirect target. But per `server.express`'s own doc comment: *"Alpic Cloud only routes traffic to `/mcp`. Custom routes work locally and on self-hosted deployments."* Since this project deploys via Alpic Cloud (`alpic deploy`, used all session), a custom `/oauth/trakt/callback` route would work in local dev but never actually be reachable once deployed — a real, deployment-breaking constraint, not a hypothetical one. This is why the design below uses Trakt's **device code flow** instead of the standard authorization-code + redirect flow: it needs no callback route at all, so it works identically in dev and on Alpic Cloud.

## Scope (v1)

- Clerk sign-in (via Skybridge's `clerkProvider`) gates one new tool: `connect-trakt`.
- All 7 existing tools (`search-movies`, `get-movie-details`, `similar-movies`, `browse-movies`, `where-to-watch`, `movie-collection`, `shortlist-movies`) are explicitly marked `allowsAnonymous: true` — no behavior change, no sign-in required, for anyone not using Trakt.
- `connect-trakt` is called twice, by design: once to start the device-flow handshake (returns a short code + `trakt.tv/activate` link), and again afterward to complete it (exchanges the device code for tokens once the user has authorized on Trakt's site). If already connected, either call just confirms that.
- `getValidTraktAccessToken(clerkUserId)` is exported for a future consumer (surprise-me) to call — this spec doesn't call it from anywhere except `connect-trakt`'s own "already connected?" check.
- **Not in scope**: fetching Trakt watch history/watchlist, any new movie-recommendation logic, the `surprise-me` tool itself.
- **Not optional/gracefully-degrading like OMDb** — this is all-or-nothing configuration. If `CLERK_DOMAIN`/Trakt/Upstash env vars are unset, the rest of the app is completely unaffected (all existing tools keep working with zero config changes); only `connect-trakt` itself returns a clear "not configured" error.

## External Setup Required (user-driven, outside this codebase)

- **Clerk**: create an application, enable Dynamic Client Registration, set access tokens to JWT (not opaque) — required for Skybridge's `clerkProvider` to verify tokens via JWKS.
- **Trakt**: register an OAuth app at trakt.tv/oauth/applications. The device flow doesn't use a redirect at all, but Trakt's registration form still requires *some* value in the Redirect URI field — any placeholder (e.g. `urn:ietf:wg:oauth:2.0:oob`) works, since it's never sent or checked by the device-flow endpoints.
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
    client.ts          # new: requestTraktDeviceCode() -> { deviceCode, userCode,
                       # verificationUrl, expiresIn, interval }; pollTraktDeviceToken(deviceCode)
                       # -> a discriminated result: connected (tokens), pending (user
                       # hasn't finished authorizing yet), or expired/denied (need to
                       # restart); refreshTraktToken(refreshToken) -> tokens | undefined.
                       # No redirect/callback of any kind — every call here is a plain
                       # outbound POST this server makes to Trakt's API.
  storage/
    redis.ts           # new: thin Upstash REST client — get/set/del with TTL,
                       # no SDK dependency, plain fetch against Upstash's REST API.
    traktTokens.ts      # new: storeTraktTokens(clerkUserId, tokens),
                       # storePendingDeviceCode(clerkUserId, deviceCode, ttlSeconds),
                       # getPendingDeviceCode(clerkUserId) -> string | undefined,
                       # clearPendingDeviceCode(clerkUserId),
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
                       # Designed to be called twice — see Data Flow.
  server.ts             # modified: adds `oauth` config from auth/clerk.ts (if
                       # configured), marks all 7 existing tools
                       # `auth: { allowsAnonymous: true }`, registers
                       # connect-trakt (no `auth` — defaults to sign-in-required).
                       # No new Express route — nothing here needs one.
```

## Data Flow

`connect-trakt` is designed to be called more than once — there's no redirect for Trakt to complete, so progress is driven entirely by the user re-invoking the same tool.

**Call 1 (starting fresh, nothing pending):**
1. MCP client calls `connect-trakt`. Since this tool has no `allowsAnonymous`, Skybridge's OAuth middleware requires a valid Clerk-issued bearer token first — if not signed in, the client handles the sign-in prompt (standard MCP OAuth discovery, not something this codebase builds).
2. The handler receives the Clerk user's stable id via `extra.authInfo.extra.subject`, then calls `getValidTraktAccessToken(clerkUserId)` — if it returns a token, reply "You're already connected to Trakt" and stop here.
3. Otherwise, check `getPendingDeviceCode(clerkUserId)` — if none exists yet, call `requestTraktDeviceCode()` (a plain `POST` to Trakt's `/oauth/device/code`), store the returned `deviceCode` via `storePendingDeviceCode(clerkUserId, deviceCode, expiresIn)` (TTL = Trakt's own `expiresIn`, typically 600s), and reply with the `userCode` and `verificationUrl`: "Go to trakt.tv/activate and enter CODE. Then just ask me to check again."

**Call 2+ (a pending device code already exists):**
4. `getPendingDeviceCode(clerkUserId)` returns the stored `deviceCode` → call `pollTraktDeviceToken(deviceCode)` (a single check, a plain `POST` to `/oauth/device/token` — not a background poll loop; MCP tool calls are request/response, so "polling" here just means the user re-invokes the tool after actually visiting the activation page).
5. **Connected**: store the returned tokens via `storeTraktTokens(clerkUserId, tokens)`, clear the pending code via `clearPendingDeviceCode`, reply "Connected!"
6. **Still pending** (user hasn't finished authorizing yet): reply "Still waiting — have you gone to trakt.tv/activate and entered the code?"
7. **Expired or denied**: clear the pending code, explain what happened, and note that calling `connect-trakt` again will start a fresh code (falls back to Call 1's path).

Any future `getValidTraktAccessToken(clerkUserId)` call (this spec's own "already connected?" check, or later `surprise-me`) transparently refreshes an expired access token via the stored refresh token and re-stores the result.

## Error Handling

- **Missing Clerk/Trakt/Upstash config**: all-or-nothing for this feature. `server.ts` only builds the `oauth` option if `CLERK_DOMAIN` is set. `connect-trakt` returns a clear "not configured" tool error if any of the three services' env vars are missing — the rest of the app is unaffected.
- **Trakt device-code request failure** (network error, bad client id): `connect-trakt` returns a clear tool error rather than a confusing partial state; nothing is stored.
- **Trakt token-poll failure** (network error during Call 2+): treated like "still pending" rather than "expired" — a transient network hiccup shouldn't discard a device code the user is actively working through; only Trakt's own explicit expired/denied response clears it.
- **Trakt refresh failure** (revoked/invalid refresh token): `getValidTraktAccessToken` returns `undefined`, treated as "not connected" — `connect-trakt` offers to reconnect (starts a fresh device code) rather than erroring.
- **Redis unavailable**: unlike OMDb/RT's enrichment pattern, Redis is this feature's backbone, not decoration. `getValidTraktAccessToken` throws on a connectivity failure (rather than returning `undefined`, which is reserved for "never connected"/"refresh rejected"); `connect-trakt`'s handler catches this specifically and returns a clear "temporarily unavailable, try again" tool error, rather than the generic "here's how to connect" message an `undefined` result would otherwise produce — an already-connected user must never be told to reconnect just because storage was briefly unreachable.

## Testing

- Unit-tested (pure, no network): token-expiry logic (e.g. `isTokenExpired(expiresAt, now)`), and the pure result-classification logic for `pollTraktDeviceToken`'s discriminated response (given a raw HTTP status/body, which of connected/pending/expired/denied it maps to).
- Not unit-tested (network-calling, matches this codebase's established convention): the actual Trakt device-code/poll/refresh requests, Upstash Redis calls — verified manually against the live services.

## Configuration

New env vars, all required together for this feature specifically: `CLERK_DOMAIN`, `TRAKT_CLIENT_ID`, `TRAKT_CLIENT_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. None of the 7 existing tools are affected if these are left unset. No redirect-URI env var is needed — the device flow never sends one.

## Deferred: everything that consumes the connection

Fetching Trakt's watched history/watchlist, cross-referencing it against recommendations, and the `surprise-me` tool itself are a separate follow-on project, brainstormed and spec'd on its own once this ships and a real Trakt connection can be verified end-to-end.
