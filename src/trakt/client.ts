import { classifyDeviceTokenStatus } from "./mappers.js";

const TRAKT_BASE_URL = "https://api.trakt.tv";
// Must match exactly what's registered in Trakt's OAuth app settings. The
// device flow itself never uses a redirect, but Trakt's app-registration form
// requires some value, and its generic /oauth/token endpoint (used here for
// refresh) documents redirect_uri as a required body param.
const TRAKT_REDIRECT_URI = "urn:ietf:wg:oauth:2.0:oob";
// Node's fetch sends no User-Agent by default; Trakt's Cloudflare front-end
// blocks requests with none. This is plain, honest client identification —
// not evasion — the same category of fix as the Rotten Tomatoes scraper's UA.
const TRAKT_USER_AGENT = "imdb-mcp-app/0.1.0";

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
    headers: { "Content-Type": "application/json", "User-Agent": TRAKT_USER_AGENT },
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
      headers: { "Content-Type": "application/json", "User-Agent": TRAKT_USER_AGENT },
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
      headers: { "Content-Type": "application/json", "User-Agent": TRAKT_USER_AGENT },
      body: JSON.stringify({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", redirect_uri: TRAKT_REDIRECT_URI }),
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
