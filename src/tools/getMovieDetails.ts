import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { getMovieDetailsOutputSchema } from "../data/movie.js";
import { searchMovieByTitle, getMovieById } from "../tmdb/movies.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const getMovieDetailsTool = {
  name: "get-movie-details",
  description: "Look up full details (synopsis, cast, director, runtime, rating, IMDb link) for exactly ONE already-identified movie by title. Use this for single-movie requests, or once you've pinned down the exact title (from search-movies results, conversation context, or your own knowledge). Do not use this for open-ended list requests — use search-movies for those instead.",
  inputSchema: {
    title: z.string().min(1).describe("The movie title to look up."),
  },
  outputSchema: getMovieDetailsOutputSchema,
  annotations: { title: "Get movie details", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  _meta: { "openai/toolInvocation/invoking": "Looking up movie details…", "openai/toolInvocation/invoked": "Movie details ready." },
  view: {
    component: "movie-detail",
    description: "Full detail card for one movie: poster, synopsis, cast, director, runtime, rating.",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
      redirectDomains: ["https://www.imdb.com"] as string[],
    },
  },
} as const;

export async function handleGetMovieDetails(input: { title: string }) {
  try {
    const movieId = await searchMovieByTitle(input.title);
    if (movieId === undefined) {
      return { content: [{ type: "text" as const, text: `No movie found matching "${input.title}".` }], isError: true } satisfies CallToolResult;
    }
    const movie = await getMovieById(movieId);
    if (!movie) {
      return { content: [{ type: "text" as const, text: `Could not load details for "${input.title}".` }], isError: true } satisfies CallToolResult;
    }
    return {
      structuredContent: { movie },
      content: [{ type: "text" as const, text: `Loaded details for ${movie.title}.` }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("get-movie-details failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
