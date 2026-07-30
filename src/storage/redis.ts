/** Throws if Upstash isn't configured — callers must check config upfront (see connect-trakt's isConfigured check) before reaching here. Read lazily (not at module scope) so this always sees env vars loaded from `.env` by server.ts before any request runs. */
function requireUpstashConfig(): { url: string; token: string } {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN are not configured.");
  return { url, token };
}

/**
 * Runs a single Redis command via Upstash's REST API using the command-array
 * convention (the command and its arguments travel in the JSON POST body,
 * never in the URL) — this keeps secrets like Trakt tokens out of request
 * logs, provider analytics, and error objects that might echo a URL.
 */
async function runCommand<T>(command: Array<string | number>): Promise<T> {
  const { url, token } = requireUpstashConfig();
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Redis command failed (${response.status}).`);
  const data = await response.json() as { result: T };
  return data.result;
}

/** Returns undefined only for a genuinely missing key. An HTTP-level failure throws — never conflate "not found" with "storage unreachable". */
export async function redisGet(key: string): Promise<string | undefined> {
  const result = await runCommand<string | null>(["GET", key]);
  return result ?? undefined;
}

export async function redisSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  const command: Array<string | number> = ttlSeconds !== undefined ? ["SET", key, value, "EX", ttlSeconds] : ["SET", key, value];
  await runCommand(command);
}

export async function redisDel(key: string): Promise<void> {
  await runCommand(["DEL", key]);
}
