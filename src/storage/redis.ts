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
