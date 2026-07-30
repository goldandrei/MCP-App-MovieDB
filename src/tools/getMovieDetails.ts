import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { getMovieDetailsOutputSchema } from "../data/movie.js";
import { searchMovieByTitle, getMovieById } from "../tmdb/movies.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const getMovieDetailsTool = {
  name: "get-movie-details",
  description: "Look up full details (synopsis, cast, director, runtime, rating, IMDb link, Rotten Tomatoes Tomatometer and audience score, and — when the server is configured with an OMDb API key — the real IMDb rating and Metacritic score) for exactly ONE already-identified movie by title. Use this for single-movie requests, or once you've pinned down the exact title (from search-movies results, conversation context, or your own knowledge). Do not use this for open-ended list requests — use search-movies for those instead.",
  inputSchema: {
    title: z.string().min(1).optional().describe("The movie title to look up. Required unless movie_id is given."),
    year: z.number().int().optional().describe("Release year, to disambiguate when multiple movies share the exact same title (e.g. a same-titled sequel, remake, or reboot) — only used alongside title."),
    movie_id: z.number().int().optional().describe("TMDb movie id, if already known (e.g. from a prior search-movies result) — takes precedence over title/year and avoids any title-matching ambiguity."),
  },
  outputSchema: getMovieDetailsOutputSchema,
  annotations: { title: "Get movie details", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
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

export async function handleGetMovieDetails(input: { title?: string; year?: number; movie_id?: number }) {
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
    const movie = await getMovieById(movieId, true);
    if (!movie) {
      return { content: [{ type: "text" as const, text: `Could not load details for "${input.title ?? movieId}".` }], isError: true } satisfies CallToolResult;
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
