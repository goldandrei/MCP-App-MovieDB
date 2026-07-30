# Trakt Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user link their Trakt.tv account via a `connect-trakt` tool, gated by Clerk sign-in, with the connection persisting across all future conversations via Upstash Redis — using Trakt's device code flow (no callback route, so it works on Alpic Cloud, not just local dev).

**Architecture:** Three layers, each built on the last: (1) pure Trakt device-flow status mapping + a thin Trakt API client + a thin Upstash Redis REST client; (2) a token-lifecycle module composing those into `getValidTraktAccessToken`/`storeTraktTokens`/pending-code tracking; (3) Clerk OAuth wiring in `server.ts` (marking all 7 existing tools explicitly anonymous) plus the new `connect-trakt` tool that ties it all together.

**Tech Stack:** TypeScript, `node:test` for unit tests, Skybridge's built-in OAuth resource-server support (`clerkProvider`), Trakt API v2 device code flow, Upstash Redis REST API. No new npm dependencies — everything uses native `fetch`.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-07-30-trakt-integration-design.md`.
- **Device code flow, not authorization-code + redirect.** No custom Express route is added anywhere in this plan — Alpic Cloud only routes traffic to `/mcp` (confirmed in `node_modules/skybridge/dist/server/server.d.ts`'s doc comment on the `express` property), so a callback route would silently not work once deployed.
- **All 7 existing tools** (`search-movies`, `get-movie-details`, `similar-movies`, `browse-movies`, `where-to-watch`, `movie-collection`, `shortlist-movies`) must be explicitly marked `auth: { allowsAnonymous: true }` — omitting `auth` on a tool defaults to sign-in-required once an `oauth` provider is configured server-wide, which would break every one of them for anyone without a Clerk account.
- **All-or-nothing configuration**, unlike OMDb's graceful degradation: if any of `CLERK_DOMAIN`, `TRAKT_CLIENT_ID`, `TRAKT_CLIENT_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` are unset, `connect-trakt` returns a clear "not configured" error; the other 7 tools are completely unaffected either way.
- **Throw vs. `undefined` distinction is load-bearing**: `getValidTraktAccessToken` returns `undefined` only for the soft case (never connected, or Trakt rejected the refresh) — a Redis connectivity failure must *throw* instead, so `connect-trakt` can tell "not connected" apart from "storage unreachable" and show a different message for each. The same distinction applies to the lower-level `redisGet`/`redisSet`/`redisDel` (a missing key is a normal `undefined` result; an HTTP failure throws).
- A network/unexpected failure while polling Trakt's device-token endpoint (Call 2+) is treated as `"pending"`, not `"expired_or_denied"` — a transient hiccup must never discard a device code the user is actively using. Only Trakt's own explicit 404/409/410/418 responses count as expired/denied.
- ESM imports use explicit `.js` extensions even from `.ts` source (existing convention throughout `src/`).
- Pure logic (`classifyDeviceTokenStatus`, `isTokenExpired`) is unit-tested (`node:test`/`node:assert/strict`, matching existing test files' style). Code that calls a live network API directly (Trakt's endpoints, Upstash's REST API) is **not** unit-tested — verified manually, matching this codebase's established convention (see `README.md`).
- No new npm dependencies — `clerkProvider`/`AuthInfo` come from the already-installed `skybridge/server` package; everything else uses native `fetch`.

---

### Task 1: Trakt device-flow client + pure status mapper + Redis REST client

**Files:**
- Create: `src/trakt/mappers.ts`
- Create: `src/trakt/client.ts`
- Create: `src/storage/redis.ts`
- Test: `tests/trakt.test.ts`

**Interfaces:**
- Produces: `classifyDeviceTokenStatus(httpStatus: number): "connected" | "pending" | "expired_or_denied" | "unexpected"` and `isTokenExpired(expiresAt: number, now?: number): boolean` (`src/trakt/mappers.ts`) — consumed by this task's own `client.ts` and by Task 2's `traktTokens.ts`.
- Produces: `TraktTokens` type (`{ accessToken: string; refreshToken: string; expiresAt: number }`), `DeviceCodeResponse` type, `DeviceTokenResult` type, `requestTraktDeviceCode(): Promise<DeviceCodeResponse>`, `pollTraktDeviceToken(deviceCode: string): Promise<DeviceTokenResult>`, `refreshTraktToken(refreshToken: string): Promise<TraktTokens | undefined>` (`src/trakt/client.ts`) — consumed by Task 2's `traktTokens.ts` and Task 3's `connectTrakt.ts`.
- Produces: `redisGet(key: string): Promise<string | undefined>`, `redisSet(key: string, value: string, ttlSeconds?: number): Promise<void>`, `redisDel(key: string): Promise<void>` (`src/storage/redis.ts`) — consumed by Task 2's `traktTokens.ts`. All three throw on an HTTP-level failure; `redisGet` returns `undefined` only for a genuinely missing key (Upstash's `{"result": null}`), never for a connectivity failure.

- [ ] **Step 1: Write the failing tests**

Create `tests/trakt.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { classifyDeviceTokenStatus, isTokenExpired } from "../src/trakt/mappers.js";

test("classifyDeviceTokenStatus maps 200 to connected", () => {
  assert.equal(classifyDeviceTokenStatus(200), "connected");
});

test("classifyDeviceTokenStatus maps 400 and 429 to pending", () => {
  assert.equal(classifyDeviceTokenStatus(400), "pending");
  assert.equal(classifyDeviceTokenStatus(429), "pending");
});

test("classifyDeviceTokenStatus maps 404, 409, 410, and 418 to expired_or_denied", () => {
  assert.equal(classifyDeviceTokenStatus(404), "expired_or_denied");
  assert.equal(classifyDeviceTokenStatus(409), "expired_or_denied");
  assert.equal(classifyDeviceTokenStatus(410), "expired_or_denied");
  assert.equal(classifyDeviceTokenStatus(418), "expired_or_denied");
});

test("classifyDeviceTokenStatus maps any other status to unexpected", () => {
  assert.equal(classifyDeviceTokenStatus(500), "unexpected");
  assert.equal(classifyDeviceTokenStatus(503), "unexpected");
});

test("isTokenExpired is true when expiresAt is at or before now", () => {
  assert.equal(isTokenExpired(1000, 1000), true);
  assert.equal(isTokenExpired(1000, 1001), true);
});

test("isTokenExpired is false when expiresAt is after now", () => {
  assert.equal(isTokenExpired(1000, 999), false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL — `../src/trakt/mappers.js` does not exist yet (module resolution error via `tsx --test`).

- [ ] **Step 3: Implement `src/trakt/mappers.ts`**

```ts
export type DeviceTokenStatus = "connected" | "pending" | "expired_or_denied" | "unexpected";

/**
 * Maps Trakt's device-token poll HTTP status to one of four outcomes. 200 is
 * a genuine success; 400 (still authorizing) and 429 (polling too fast) both
 * mean "pending, try again later"; 404/409/410/418 (not found, already used,
 * expired, denied) mean the code is dead and a fresh one is needed. Anything
 * else is reported as "unexpected" so the caller can log it, but is treated
 * the same as "pending" one layer up (in client.ts) — a network hiccup or an
 * unrecognized status shouldn't discard a code the user is actively using.
 */
export function classifyDeviceTokenStatus(httpStatus: number): DeviceTokenStatus {
  if (httpStatus === 200) return "connected";
  if (httpStatus === 400 || httpStatus === 429) return "pending";
  if (httpStatus === 404 || httpStatus === 409 || httpStatus === 410 || httpStatus === 418) return "expired_or_denied";
  return "unexpected";
}

/** True when a token's expiry (epoch seconds) is at or before `now`. */
export function isTokenExpired(expiresAt: number, now: number = Math.floor(Date.now() / 1000)): boolean {
  return expiresAt <= now;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS (all 6 new tests in `tests/trakt.test.ts`, plus the existing 70 unchanged).

- [ ] **Step 5: Implement `src/trakt/client.ts`**

```ts
import { classifyDeviceTokenStatus } from "./mappers.js";

const TRAKT_BASE_URL = "https://api.trakt.tv";

export type TraktTokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};

export type DeviceCodeResponse = {
  deviceCode: string;
  userCode: string;
  verificationUrl: string;
  expiresIn: number;
  interval: number;
};

export type DeviceTokenResult =
  | { status: "connected"; tokens: TraktTokens }
  | { status: "pending" }
  | { status: "expired_or_denied" };

type TraktCredentials = { clientId: string; clientSecret: string };

/** Throws if Trakt isn't configured — callers must check config upfront (see connect-trakt's isConfigured check) before reaching here. */
function requireTraktCredentials(): TraktCredentials {
  const clientId = process.env.TRAKT_CLIENT_ID;
  const clientSecret = process.env.TRAKT_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("TRAKT_CLIENT_ID/TRAKT_CLIENT_SECRET are not configured.");
  return { clientId, clientSecret };
}

type RawTraktTokenResponse = { access_token: string; refresh_token: string; expires_in: number; created_at: number };

function toTraktTokens(raw: RawTraktTokenResponse): TraktTokens {
  return {
    accessToken: raw.access_token,
    refreshToken: raw.refresh_token,
    expiresAt: raw.created_at + raw.expires_in,
  };
}

export async function requestTraktDeviceCode(): Promise<DeviceCodeResponse> {
  const { clientId } = requireTraktCredentials();
  const response = await fetch(`${TRAKT_BASE_URL}/oauth/device/code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Trakt device code request failed (${response.status}).`);
  const data = await response.json() as { device_code: string; user_code: string; verification_url: string; expires_in: number; interval: number };
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUrl: data.verification_url,
    expiresIn: data.expires_in,
    interval: data.interval,
  };
}

/**
 * A single check against Trakt's device-token endpoint — not a poll loop.
 * Network errors and unrecognized statuses are treated as "pending" rather
 * than thrown or classified as expired: a transient hiccup must never
 * discard a device code the user is actively working through.
 */
export async function pollTraktDeviceToken(deviceCode: string): Promise<DeviceTokenResult> {
  const { clientId, clientSecret } = requireTraktCredentials();
  try {
    const response = await fetch(`${TRAKT_BASE_URL}/oauth/device/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: deviceCode, client_id: clientId, client_secret: clientSecret }),
      signal: AbortSignal.timeout(10_000),
    });
    const outcome = classifyDeviceTokenStatus(response.status);
    if (outcome === "connected") {
      const data = await response.json() as RawTraktTokenResponse;
      return { status: "connected", tokens: toTraktTokens(data) };
    }
    if (outcome === "expired_or_denied") return { status: "expired_or_denied" };
    if (outcome === "unexpected") console.error(`Trakt device token poll returned unexpected status ${response.status}`);
    return { status: "pending" };
  } catch (error) {
    console.error("Trakt device token poll failed", error);
    return { status: "pending" };
  }
}

export async function refreshTraktToken(refreshToken: string): Promise<TraktTokens | undefined> {
  const { clientId, clientSecret } = requireTraktCredentials();
  try {
    const response = await fetch(`${TRAKT_BASE_URL}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`Trakt token refresh failed (${response.status})`);
      return undefined;
    }
    const data = await response.json() as RawTraktTokenResponse;
    return toTraktTokens(data);
  } catch (error) {
    console.error("Trakt token refresh failed", error);
    return undefined;
  }
}
```

- [ ] **Step 6: Implement `src/storage/redis.ts`**

```ts
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

/** Throws if Upstash isn't configured — callers must check config upfront (see connect-trakt's isConfigured check) before reaching here. */
function requireUpstashConfig(): { url: string; token: string } {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) throw new Error("UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN are not configured.");
  return { url: UPSTASH_URL, token: UPSTASH_TOKEN };
}

/** Returns undefined only for a genuinely missing key. An HTTP-level failure throws — never conflate "not found" with "storage unreachable". */
export async function redisGet(key: string): Promise<string | undefined> {
  const { url, token } = requireUpstashConfig();
  const response = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Redis GET failed (${response.status}).`);
  const data = await response.json() as { result: string | null };
  return data.result ?? undefined;
}

export async function redisSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  const { url, token } = requireUpstashConfig();
  const target = new URL(`${url}/set/${encodeURIComponent(key)}/${encodeURIComponent(value)}`);
  if (ttlSeconds !== undefined) target.searchParams.set("EX", String(ttlSeconds));
  const response = await fetch(target, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Redis SET failed (${response.status}).`);
}

export async function redisDel(key: string): Promise<void> {
  const { url, token } = requireUpstashConfig();
  const response = await fetch(`${url}/del/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Redis DEL failed (${response.status}).`);
}
```

- [ ] **Step 7: Run the full test suite and typecheck**

Run: `npm test`
Expected: PASS (76 tests: the existing 70 plus this task's 6, unchanged).

Run: `npm run typecheck:tests`
Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add src/trakt/mappers.ts src/trakt/client.ts src/storage/redis.ts tests/trakt.test.ts
git commit -m "feat: add Trakt device-flow client and Upstash Redis REST client"
```

---

### Task 2: Trakt token lifecycle (storage + refresh orchestration)

**Files:**
- Create: `src/storage/traktTokens.ts`

**Interfaces:**
- Consumes: `redisGet`/`redisSet`/`redisDel` (Task 1, `src/storage/redis.js`), `refreshTraktToken`/`TraktTokens` (Task 1, `src/trakt/client.js`), `isTokenExpired` (Task 1, `src/trakt/mappers.js`).
- Produces: `storeTraktTokens(clerkUserId: string, tokens: TraktTokens): Promise<void>`, `storePendingDeviceCode(clerkUserId: string, deviceCode: string, ttlSeconds: number): Promise<void>`, `getPendingDeviceCode(clerkUserId: string): Promise<string | undefined>`, `clearPendingDeviceCode(clerkUserId: string): Promise<void>`, `getValidTraktAccessToken(clerkUserId: string): Promise<string | undefined>` (`src/storage/traktTokens.ts`) — all five consumed by Task 3's `connectTrakt.ts`.

This task has no automated tests (network-calling code composing Task 1's already-covered pieces — the interesting logic, `isTokenExpired`'s branching, is already unit-tested in Task 1). Verify manually at the end of Task 3, once there's a tool to drive it through.

- [ ] **Step 1: Implement `src/storage/traktTokens.ts`**

```ts
import { redisGet, redisSet, redisDel } from "./redis.js";
import { refreshTraktToken, type TraktTokens } from "../trakt/client.js";
import { isTokenExpired } from "../trakt/mappers.js";

const TOKEN_KEY_PREFIX = "trakt:tokens:";
const PENDING_CODE_KEY_PREFIX = "trakt:pending:";

function tokenKey(clerkUserId: string): string {
  return `${TOKEN_KEY_PREFIX}${clerkUserId}`;
}

function pendingCodeKey(clerkUserId: string): string {
  return `${PENDING_CODE_KEY_PREFIX}${clerkUserId}`;
}

export async function storeTraktTokens(clerkUserId: string, tokens: TraktTokens): Promise<void> {
  await redisSet(tokenKey(clerkUserId), JSON.stringify(tokens));
}

export async function storePendingDeviceCode(clerkUserId: string, deviceCode: string, ttlSeconds: number): Promise<void> {
  await redisSet(pendingCodeKey(clerkUserId), deviceCode, ttlSeconds);
}

export async function getPendingDeviceCode(clerkUserId: string): Promise<string | undefined> {
  return redisGet(pendingCodeKey(clerkUserId));
}

export async function clearPendingDeviceCode(clerkUserId: string): Promise<void> {
  await redisDel(pendingCodeKey(clerkUserId));
}

/**
 * Returns a currently-valid Trakt access token for this Clerk user, silently
 * refreshing an expired one and re-storing the result. Returns undefined only
 * for the soft case — never connected, or Trakt itself rejected the refresh.
 * A Redis connectivity failure instead propagates as a thrown error (from the
 * underlying redisGet/redisSet), so the caller can tell "not connected" apart
 * from "storage is unreachable" and show a different message for each.
 */
export async function getValidTraktAccessToken(clerkUserId: string): Promise<string | undefined> {
  const raw = await redisGet(tokenKey(clerkUserId));
  if (!raw) return undefined;
  const tokens = JSON.parse(raw) as TraktTokens;
  if (!isTokenExpired(tokens.expiresAt)) return tokens.accessToken;
  const refreshed = await refreshTraktToken(tokens.refreshToken);
  if (!refreshed) return undefined;
  await storeTraktTokens(clerkUserId, refreshed);
  return refreshed.accessToken;
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck:tests`
Expected: no errors.

- [ ] **Step 3: Run the full test suite (unchanged by this task, confirming nothing broke)**

Run: `npm test`
Expected: PASS (76 tests, same as after Task 1 — this task adds no new automated tests, by design).

- [ ] **Step 4: Commit**

```bash
git add src/storage/traktTokens.ts
git commit -m "feat: add Trakt token lifecycle storage (device-code tracking, refresh)"
```

---

### Task 3: Clerk OAuth wiring + connect-trakt tool + mark existing tools anonymous

**Files:**
- Create: `src/auth/clerk.ts`
- Create: `src/tools/connectTrakt.ts`
- Modify: `src/server.ts` (full rewrite of the tool-registration block)
- Modify: `src/tools/searchMovies.ts:21` (insert `auth` field)
- Modify: `src/tools/getMovieDetails.ts:16` (insert `auth` field)
- Modify: `src/tools/similarMovies.ts:17` (insert `auth` field)
- Modify: `src/tools/browseMovies.ts:17` (insert `auth` field)
- Modify: `src/tools/whereToWatch.ts:17` (insert `auth` field)
- Modify: `src/tools/movieCollection.ts:16` (insert `auth` field)
- Modify: `src/tools/shortlistMovies.ts:19` (insert `auth` field)
- Modify: `.env.example`
- Modify: `README.md`

**Interfaces:**
- Consumes: `getValidTraktAccessToken`/`storePendingDeviceCode`/`getPendingDeviceCode`/`storeTraktTokens`/`clearPendingDeviceCode` (Task 2, `src/storage/traktTokens.js`), `requestTraktDeviceCode`/`pollTraktDeviceToken` (Task 1, `src/trakt/client.js`).
- Produces: `connectTraktTool`/`handleConnectTrakt` (`src/tools/connectTrakt.ts`), `buildClerkOAuthConfig(): Promise<OAuthConfig | undefined>` (`src/auth/clerk.ts`) — both consumed by `server.ts`.

This task has no automated tests (network-calling integration, and the OAuth/sign-in flow itself can't be exercised by `node:test`). Verify manually at the end via a running dev server — this is the task where the whole feature gets driven end-to-end for the first time.

- [ ] **Step 1: Implement `src/auth/clerk.ts`**

```ts
import { clerkProvider } from "skybridge/server";
import type { OAuthConfig } from "skybridge/server";

/** Returns undefined when CLERK_DOMAIN is unset, so server.ts can omit `oauth` entirely rather than crash on boot. */
export async function buildClerkOAuthConfig(): Promise<OAuthConfig | undefined> {
  const domain = process.env.CLERK_DOMAIN;
  if (!domain) return undefined;
  return clerkProvider({ domain });
}
```

- [ ] **Step 2: Implement `src/tools/connectTrakt.ts`**

```ts
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AuthInfo } from "skybridge/server";
import { requestTraktDeviceCode, pollTraktDeviceToken } from "../trakt/client.js";
import {
  getValidTraktAccessToken, getPendingDeviceCode, storePendingDeviceCode, storeTraktTokens, clearPendingDeviceCode,
} from "../storage/traktTokens.js";

export const connectTraktTool = {
  name: "connect-trakt",
  description: "Link your Trakt.tv account so future features can know what you've already watched. Call this tool; the first time, you'll get a short code and a link to trakt.tv/activate — go there, enter the code, then call this tool again to finish connecting. If you're already connected, it just confirms that. Requires signing in.",
  annotations: { title: "Connect Trakt account", readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  _meta: { "openai/toolInvocation/invoking": "Checking Trakt connection…", "openai/toolInvocation/invoked": "Trakt status ready." },
} as const;

function isTraktIntegrationConfigured(): boolean {
  return Boolean(
    process.env.CLERK_DOMAIN
    && process.env.TRAKT_CLIENT_ID
    && process.env.TRAKT_CLIENT_SECRET
    && process.env.UPSTASH_REDIS_REST_URL
    && process.env.UPSTASH_REDIS_REST_TOKEN,
  );
}

export async function handleConnectTrakt(_input: Record<string, never>, extra: { authInfo?: AuthInfo }) {
  if (!isTraktIntegrationConfigured()) {
    return { content: [{ type: "text" as const, text: "Trakt integration isn't configured on this server. Please contact the server operator." }], isError: true } satisfies CallToolResult;
  }
  const clerkUserId = extra.authInfo?.clientId;
  if (!clerkUserId) {
    return { content: [{ type: "text" as const, text: "Could not determine your signed-in account. Please try signing in again." }], isError: true } satisfies CallToolResult;
  }

  try {
    const existingToken = await getValidTraktAccessToken(clerkUserId);
    if (existingToken) {
      return { content: [{ type: "text" as const, text: "You're already connected to Trakt." }], isError: false } satisfies CallToolResult;
    }

    const pendingDeviceCode = await getPendingDeviceCode(clerkUserId);
    if (!pendingDeviceCode) {
      const deviceCode = await requestTraktDeviceCode();
      await storePendingDeviceCode(clerkUserId, deviceCode.deviceCode, deviceCode.expiresIn);
      return {
        content: [{
          type: "text" as const,
          text: `Go to ${deviceCode.verificationUrl} and enter this code: ${deviceCode.userCode}. Then ask me to check again to finish connecting.`,
        }],
        isError: false,
      } satisfies CallToolResult;
    }

    const result = await pollTraktDeviceToken(pendingDeviceCode);
    if (result.status === "connected") {
      await storeTraktTokens(clerkUserId, result.tokens);
      await clearPendingDeviceCode(clerkUserId);
      return { content: [{ type: "text" as const, text: "Connected! Your Trakt account is now linked." }], isError: false } satisfies CallToolResult;
    }
    if (result.status === "pending") {
      return { content: [{ type: "text" as const, text: "Still waiting — have you gone to trakt.tv/activate and entered the code yet?" }], isError: false } satisfies CallToolResult;
    }
    await clearPendingDeviceCode(clerkUserId);
    return {
      content: [{ type: "text" as const, text: "That code expired or was denied. Call this tool again to get a fresh one." }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    // Matches every other tool's single-try-block shape in this codebase.
    // Whatever failed here — Redis unreachable, Trakt's device-code endpoint
    // down, a malformed stored value — the safe response is the same neutral
    // "try again" message. Critically, this must never say "here's how to
    // connect" (the not-connected-yet message): an already-connected user
    // must not be told to reconnect just because a dependency hiccuped.
    console.error("connect-trakt failed", error);
    return { content: [{ type: "text" as const, text: "Trakt connection service is temporarily unavailable. Please try again shortly." }], isError: true } satisfies CallToolResult;
  }
}
```

- [ ] **Step 3: Mark all 7 existing tools `allowsAnonymous`**

In each of the following 7 files, add `auth: { allowsAnonymous: true },` as a new line directly after the `annotations:` line (before `_meta:`). The exact insertion point in each file:

`src/tools/searchMovies.ts` — after line 21 (`annotations: { title: "Search movies", readOnlyHint: true, destructiveHint: false, openWorldHint: true },`), insert:
```ts
  auth: { allowsAnonymous: true },
```

`src/tools/getMovieDetails.ts` — after line 16 (`annotations: { title: "Get movie details", readOnlyHint: true, destructiveHint: false, openWorldHint: true },`), insert the same line.

`src/tools/similarMovies.ts` — after line 17 (`annotations: { title: "Find similar movies", readOnlyHint: true, destructiveHint: false, openWorldHint: true },`), insert the same line.

`src/tools/browseMovies.ts` — after line 17 (`annotations: { title: "Browse movie feeds", readOnlyHint: true, destructiveHint: false, openWorldHint: true },`), insert the same line.

`src/tools/whereToWatch.ts` — after line 17 (`annotations: { title: "Find where to watch", readOnlyHint: true, destructiveHint: false, openWorldHint: true },`), insert the same line.

`src/tools/movieCollection.ts` — after line 16 (`annotations: { title: "List a movie collection", readOnlyHint: true, destructiveHint: false, openWorldHint: true },`), insert the same line.

`src/tools/shortlistMovies.ts` — after line 19 (`annotations: { title: "Build a shortlist", readOnlyHint: true, destructiveHint: false, openWorldHint: true },`), insert the same line.

In every case, the result should read (using `search-movies` as the example):

```ts
  annotations: { title: "Search movies", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
  _meta: { "openai/toolInvocation/invoking": "Searching TMDb…", "openai/toolInvocation/invoked": "Movie results ready." },
```

- [ ] **Step 4: Rewrite `src/server.ts`**

Replace the entire file with:

```ts
import { McpServer } from "skybridge/server";
import { searchMoviesTool, handleSearchMovies } from "./tools/searchMovies.js";
import { getMovieDetailsTool, handleGetMovieDetails } from "./tools/getMovieDetails.js";
import { similarMoviesTool, handleSimilarMovies } from "./tools/similarMovies.js";
import { browseMoviesTool, handleBrowseMovies } from "./tools/browseMovies.js";
import { whereToWatchTool, handleWhereToWatch } from "./tools/whereToWatch.js";
import { movieCollectionTool, handleMovieCollection } from "./tools/movieCollection.js";
import { shortlistMoviesTool, handleShortlistMovies } from "./tools/shortlistMovies.js";
import { connectTraktTool, handleConnectTrakt } from "./tools/connectTrakt.js";
import { buildClerkOAuthConfig } from "./auth/clerk.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const oauth = await buildClerkOAuthConfig();

const server = new McpServer(
  { name: "imdb-mcp-app", version: "0.1.0" },
  { capabilities: {} },
  oauth ? { oauth } : {},
).registerTool(searchMoviesTool, handleSearchMovies)
  .registerTool(getMovieDetailsTool, handleGetMovieDetails)
  .registerTool(similarMoviesTool, handleSimilarMovies)
  .registerTool(browseMoviesTool, handleBrowseMovies)
  .registerTool(whereToWatchTool, handleWhereToWatch)
  .registerTool(movieCollectionTool, handleMovieCollection)
  .registerTool(shortlistMoviesTool, handleShortlistMovies)
  .registerTool(connectTraktTool, handleConnectTrakt);

export default await server.run();
export type AppType = typeof server;
```

- [ ] **Step 5: Update `.env.example`**

Replace the entire file with:

```
# Get a free API Read Access Token at https://www.themoviedb.org/settings/api
TMDB_API_KEY=

# Optional: get a free key at https://www.omdbapi.com/apikey.aspx to add real
# IMDb rating and Metacritic score to get-movie-details. Leave blank to skip
# — the tool works fine without it, just without those two fields.
OMDB_API_KEY=

# Optional, but all five of the below are required together to enable the
# connect-trakt tool (linking a Trakt.tv account) — leave all blank to skip
# this feature entirely; every other tool is unaffected either way.
#
# Clerk: create an application at https://clerk.com, enable Dynamic Client
# Registration, and set access tokens to JWT (not opaque). CLERK_DOMAIN is
# your instance's Frontend API URL, e.g. "your-app.clerk.accounts.dev".
CLERK_DOMAIN=

# Trakt: register an OAuth app at https://trakt.tv/oauth/applications. The
# device flow used here needs no redirect, but Trakt's form still requires
# some value in that field — any placeholder (e.g. urn:ietf:wg:oauth:2.0:oob)
# works.
TRAKT_CLIENT_ID=
TRAKT_CLIENT_SECRET=

# Upstash: create a free Redis database at https://upstash.com and copy its
# REST URL + token.
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
```

- [ ] **Step 6: Update `README.md`**

Add a new bullet under `## Tools` (after the `shortlist-movies` bullet), describing the new tool:

```
- **`connect-trakt`** — link your Trakt.tv account so future features can know what you've already watched. Requires signing in (Clerk) and `CLERK_DOMAIN`/`TRAKT_CLIENT_ID`/`TRAKT_CLIENT_SECRET`/`UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` all configured — every other tool works with zero sign-in regardless.
```

Update the line describing `npm test`'s coverage (find the current wording mentioning "TMDb, OMDb, or Rotten Tomatoes") to also include Trakt and Upstash: change it to "...code that calls TMDb, OMDb, Rotten Tomatoes, Trakt, or Upstash directly is exercised manually against the live API instead of mocked."

Add a line to the Setup section noting the five Trakt/Clerk/Upstash env vars are optional and what they unlock (mirroring the existing OMDb setup note's style).

- [ ] **Step 7: Typecheck**

Run: `npm run typecheck:tests`
Expected: no errors.

- [ ] **Step 8: Run the full test suite**

Run: `npm test`
Expected: PASS (76 tests, unchanged — this task adds no automated tests by design).

- [ ] **Step 9: Manually verify the 7 existing tools are unaffected**

Run `npm run dev` **without** any of the 5 new env vars set (or with them commented out) — confirm the server starts without error (since `buildClerkOAuthConfig` returns `undefined` and `oauth` is omitted). Call any one existing tool, e.g.:

```bash
curl -s -X POST http://localhost:<port>/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get-movie-details","arguments":{"title":"Fight Club"}}}'
```

Expected: works exactly as before (`isError: false`, full movie details) — no sign-in prompt, no change in behavior.

- [ ] **Step 10: Manually verify `connect-trakt` end-to-end (requires all 5 env vars actually configured)**

This step needs real accounts: a Clerk application (with Dynamic Client Registration and JWT access tokens enabled), a Trakt OAuth app, and an Upstash Redis database — set up per the `.env.example` comments, with real values in `.env`.

1. Restart `npm run dev` with all 5 env vars set. Confirm the server starts without error.
2. Using an MCP client capable of completing an OAuth sign-in flow (e.g. the Skybridge devtools UI, or a real connector in Claude/ChatGPT), sign in via Clerk, then call `connect-trakt`.
3. **First call** — expect a response containing a `verificationUrl` (should be `https://trakt.tv/activate`) and a `userCode`. Go to that URL in a browser, sign into Trakt if needed, and enter the code.
4. **Second call** to `connect-trakt` (same signed-in session) — expect "Connected! Your Trakt account is now linked."
5. **Third call** — expect "You're already connected to Trakt." (confirms `getValidTraktAccessToken` now finds a valid stored token).
6. If possible, inspect the Upstash database directly (via its web console) to confirm a `trakt:tokens:<clerkUserId>` key exists and the `trakt:pending:<clerkUserId>` key is gone (cleared after Call 2's success).

If real Clerk/Trakt/Upstash accounts aren't available in this environment, skip this step and note it in your report — Steps 1-9 already cover everything that doesn't require live third-party accounts, and this is the one part of the whole plan that fundamentally cannot be verified without them.

- [ ] **Step 11: Commit**

```bash
git add src/auth/clerk.ts src/tools/connectTrakt.ts src/server.ts src/tools/searchMovies.ts src/tools/getMovieDetails.ts src/tools/similarMovies.ts src/tools/browseMovies.ts src/tools/whereToWatch.ts src/tools/movieCollection.ts src/tools/shortlistMovies.ts .env.example README.md
git commit -m "feat: add connect-trakt tool gated by Clerk sign-in"
```
