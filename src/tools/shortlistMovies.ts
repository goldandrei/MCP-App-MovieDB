import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { resolveShortlistEntry } from "../tmdb/movies.js";
import { dedupeById } from "../tmdb/mappers.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const shortlistMoviesTool = {
  name: "shortlist-movies",
  description: "Render an interactive shortlist card so multiple people in this chat can add or remove movie candidates themselves while deciding together what to watch. Use THIS tool — not a plain search-movies answer — whenever the request involves more than one person's taste or an explicit group decision (\"me and my partner\", \"shortlist some options for us\", \"help us decide\", \"we can't agree on what to watch\", etc.). Workflow: call search-movies/similar-movies as many times as needed (once per person/taste) to gather candidates, then pass ALL of them (by movie_id or title) into this one shortlist-movies call so they render as a single shared, interactive list. Do NOT just show separate search-movies results back to back for each person — those have no add/remove controls and won't let the group actually narrow it down together; that in-between step only exists to gather candidates, it is not a substitute for calling this tool.",
  inputSchema: {
    movies: z.array(z.object({
      movie_id: z.number().int().optional().describe("TMDb movie id, if already known (e.g. from a prior search-movies/similar-movies/get-movie-details result) — takes precedence over title/year."),
      title: z.string().min(1).optional().describe("Movie title, if movie_id isn't known yet. Required unless movie_id is given."),
      year: z.number().int().optional().describe("Release year, to disambiguate when multiple movies share the exact same title — only used alongside title."),
    })).min(1).max(25).describe("Movies to seed the shortlist with (max 25). Each entry needs either movie_id or title."),
  },
  outputSchema: searchMoviesOutputSchema,
  annotations: { title: "Build a shortlist", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
  _meta: { "openai/toolInvocation/invoking": "Building your shortlist…", "openai/toolInvocation/invoked": "Shortlist ready." },
  view: {
    component: "shortlist-list",
    description: "Interactive shortlist card — add or remove candidates while deciding together.",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
    },
  },
} as const;

type ShortlistMoviesInput = {
  movies: Array<{ movie_id?: number; title?: string; year?: number }>;
};

export async function handleShortlistMovies(input: ShortlistMoviesInput) {
  try {
    const resolved = await Promise.all(input.movies.map(resolveShortlistEntry));
    const found = resolved.filter((movie): movie is NonNullable<typeof movie> => movie !== undefined);
    const movies = dedupeById(found);
    const droppedCount = input.movies.length - found.length;
    const duplicateCount = found.length - movies.length;
    const notes: string[] = [];
    if (droppedCount > 0) notes.push(`${droppedCount} not found`);
    if (duplicateCount > 0) notes.push(`${duplicateCount} duplicate${duplicateCount === 1 ? "" : "s"}`);
    const text = movies.length === 0
      ? "Could not find any of the requested movies."
      : notes.length > 0
        ? `Added ${movies.length} of ${input.movies.length} movies to your shortlist — ${notes.join(", ")}.`
        : `Added ${movies.length} movie${movies.length === 1 ? "" : "s"} to your shortlist.`;
    return {
      structuredContent: { movies },
      content: [{ type: "text" as const, text }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("shortlist-movies failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
