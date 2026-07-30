const OMDB_BASE_URL = "https://www.omdbapi.com";

export type OmdbResponse = {
  imdbRating?: string;
  Metascore?: string;
  Response: "True" | "False";
  Error?: string;
};

/**
 * Fetches OMDb's data for one IMDb id. OMDb is optional enrichment, not a
 * hard dependency like TMDb — every failure mode (missing API key, network
 * error, non-2xx, no match for this id) returns undefined rather than
 * throwing, so a problem here can never fail the caller's request.
 */
export async function fetchOmdbData(imdbId: string | null | undefined): Promise<OmdbResponse | undefined> {
  const apiKey = process.env.OMDB_API_KEY;
  if (!apiKey || !imdbId) return undefined;
  try {
    const url = new URL(OMDB_BASE_URL);
    url.searchParams.set("apikey", apiKey);
    url.searchParams.set("i", imdbId);
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      console.error(`OMDb request failed (${response.status}) for ${imdbId}`);
      return undefined;
    }
    const data = await response.json() as OmdbResponse;
    if (data.Response === "False") {
      console.error(`OMDb returned no data for ${imdbId}: ${data.Error ?? "unknown reason"}`);
      return undefined;
    }
    return data;
  } catch (error) {
    console.error("OMDb request failed", error);
    return undefined;
  }
}
