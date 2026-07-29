const TMDB_BASE_URL = "https://api.themoviedb.org/3";

export async function tmdbGet<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) throw new Error("TMDB_API_KEY is not configured.");
  const url = new URL(`${TMDB_BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}`, accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`TMDb request to ${path} failed (${response.status}).`);
  return response.json() as Promise<T>;
}

/**
 * True when the given error indicates a TMDb configuration/auth problem
 * (missing `TMDB_API_KEY` or a 401 from TMDb) rather than a transient
 * network/timeout failure.
 */
export function isTmdbConfigurationError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.message === "TMDB_API_KEY is not configured." || error.message.includes("failed (401)");
}
