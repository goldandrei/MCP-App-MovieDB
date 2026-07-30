import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { searchMovieByTitle, getSimilarMovies } from "../tmdb/movies.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const similarMoviesTool = {
  name: "similar-movies",
  description: "Find movies similar to (or recommended alongside) one specific movie, using TMDb's recommendation engine. Identify the source movie by title or movie_id. This is the correct tool for ANY \"similar to X\", \"movies like X\", or \"more movies like X\" request — this MCP server DOES support similarity search via this tool; do not claim it lacks a similar-movies feature or fall back to filtering search-movies by genre/person as a substitute.",
  inputSchema: {
    title: z.string().min(1).optional().describe("Title of the movie to find similar movies for. Required unless movie_id is given."),
    year: z.number().int().optional().describe("Release year, to disambiguate when multiple movies share the exact same title (e.g. a same-titled sequel, remake, or reboot) — only used alongside title."),
    movie_id: z.number().int().optional().describe("TMDb movie id of the source movie, if already known (e.g. from a prior search-movies or get-movie-details result) — takes precedence over title/year."),
    limit: z.number().int().min(1).max(25).default(10).describe("Number of similar movies to return (max 25)."),
  },
  outputSchema: searchMoviesOutputSchema,
  annotations: { title: "Find similar movies", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
  _meta: { "openai/toolInvocation/invoking": "Finding similar movies…", "openai/toolInvocation/invoked": "Similar movies ready." },
  view: {
    component: "similar-movie-list",
    description: "Ranked list of movies similar to the requested movie.",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
      redirectDomains: ["https://www.imdb.com"] as string[],
    },
  },
} as const;

export async function handleSimilarMovies(input: { title?: string; year?: number; movie_id?: number; limit: number }) {
  try {
    let movieId = input.movie_id;
    if (movieId === undefined) {
      if (!input.title) {
        return { content: [{ type: "text" as const, text: "Either title or movie_id must be provided." }], isError: true } satisfies CallToolResult;
      }
      movieId = await searchMovieByTitle(input.title, input.year);
      if (movieId === undefined) {
        return { content: [{ type: "text" as const, text: `No movie found matching "${input.title}".` }], isError: true } satisfies CallToolResult;
      }
    }
    const movies = await getSimilarMovies(movieId, input.limit);
    return {
      structuredContent: { movies },
      content: [{ type: "text" as const, text: movies.length ? `Found ${movies.length} similar movie${movies.length === 1 ? "" : "s"}.` : "No similar movies found." }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("similar-movies failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
