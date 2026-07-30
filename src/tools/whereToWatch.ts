import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { whereToWatchOutputSchema } from "../data/movie.js";
import { searchMovieByTitle, getMovieById, getWatchProviders } from "../tmdb/movies.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const whereToWatchTool = {
  name: "where-to-watch",
  description: "Find where to stream, rent, or buy one specific movie (e.g. Netflix, Amazon Video, Apple TV), for a given country. Identify the movie by title or movie_id.",
  inputSchema: {
    title: z.string().min(1).optional().describe("Title of the movie to look up. Required unless movie_id is given."),
    year: z.number().int().optional().describe("Release year, to disambiguate when multiple movies share the exact same title (e.g. a same-titled sequel, remake, or reboot) — only used alongside title."),
    movie_id: z.number().int().optional().describe("TMDb movie id, if already known — takes precedence over title/year and avoids title-matching ambiguity."),
    region: z.string().length(2).default("US").describe("ISO 3166-1 country code, e.g. 'US', 'GB', 'CA'."),
  },
  outputSchema: whereToWatchOutputSchema,
  annotations: { title: "Find where to watch", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
  _meta: { "openai/toolInvocation/invoking": "Checking streaming availability…", "openai/toolInvocation/invoked": "Streaming info ready." },
  view: {
    component: "watch-providers",
    description: "Streaming, rental, and purchase options for one movie in one region.",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
      redirectDomains: [
        "https://www.netflix.com",
        "https://www.amazon.com",
        "https://tv.apple.com",
        "https://play.google.com",
        "https://www.youtube.com",
      ] as string[],
    },
  },
} as const;

export async function handleWhereToWatch(input: { title?: string; year?: number; movie_id?: number; region: string }) {
  try {
    let movieId = input.movie_id;
    let movieTitle = input.title;
    if (movieId === undefined) {
      if (!input.title) {
        return { content: [{ type: "text" as const, text: "Either title or movie_id must be provided." }], isError: true } satisfies CallToolResult;
      }
      movieId = await searchMovieByTitle(input.title, input.year);
      if (movieId === undefined) {
        return { content: [{ type: "text" as const, text: `No movie found matching "${input.title}".` }], isError: true } satisfies CallToolResult;
      }
    } else if (!movieTitle) {
      movieTitle = (await getMovieById(movieId))?.title;
    }
    const watchInfo = await getWatchProviders(movieId, movieTitle ?? "", input.region);
    const hasAnyOption = watchInfo.flatrate.length + watchInfo.rent.length + watchInfo.buy.length + watchInfo.free.length > 0;
    return {
      structuredContent: { watchInfo },
      content: [{
        type: "text" as const,
        text: hasAnyOption
          ? `Found streaming/rental/purchase options for ${watchInfo.movieTitle || "that movie"} in ${input.region}.`
          : `No streaming, rental, or purchase options found for ${watchInfo.movieTitle || "that movie"} in ${input.region}.`,
      }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("where-to-watch failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
