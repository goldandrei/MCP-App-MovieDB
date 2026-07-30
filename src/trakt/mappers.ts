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
