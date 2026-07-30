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
  let tokens: TraktTokens;
  try {
    tokens = JSON.parse(raw) as TraktTokens;
  } catch {
    console.error(`Corrupted Trakt token data for ${clerkUserId}, clearing it`);
    await redisDel(tokenKey(clerkUserId));
    return undefined;
  }
  if (!isTokenExpired(tokens.expiresAt)) return tokens.accessToken;
  // Trakt refresh tokens are single-use: if storing the refreshed token below
  // fails right after a successful refresh (or two refreshes race each
  // other), the old token is already burned and the new one is lost, forcing
  // the user to reconnect. Low-probability; no lock implemented for v1.
  const refreshed = await refreshTraktToken(tokens.refreshToken);
  if (!refreshed) return undefined;
  await storeTraktTokens(clerkUserId, refreshed);
  return refreshed.accessToken;
}
