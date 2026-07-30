import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { getTrendingMovies, getNowPlayingMovies, getUpcomingMovies } from "../tmdb/movies.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const browseMoviesTool = {
  name: "browse-movies",
  description: "Browse curated movie feeds: 'trending' (what's buzzing right now, TMDb's own trending signal — can include not-yet-released movies with a lot of buzz), 'now_playing' (currently in theaters), or 'upcoming' (scheduled future releases only). Use this instead of search-movies when the user asks what's popular *right now*, what's in theaters, or what's coming soon — search-movies' sort options rank a static catalog, they don't reflect real-time buzz or theatrical availability.",
  inputSchema: {
    feed: z.enum(["trending", "now_playing", "upcoming"]).describe("Which feed to pull from."),
    time_window: z.enum(["day", "week"]).default("week").describe("Only used when feed is 'trending': trending over the last day or week."),
    region: z.string().length(2).default("US").describe("ISO 3166-1 country code, e.g. 'US', 'GB', 'CA'. Only used for now_playing/upcoming (trending isn't region-specific)."),
    limit: z.number().int().min(1).max(25).default(10).describe("Number of movies to return (max 25)."),
  },
  outputSchema: searchMoviesOutputSchema,
  annotations: { title: "Browse movie feeds", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
  _meta: { "openai/toolInvocation/invoking": "Browsing TMDb…", "openai/toolInvocation/invoked": "Movies ready." },
  view: {
    component: "browse-movies-list",
    description: "Ranked list of movies from the requested feed (trending, now playing, or upcoming).",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
      redirectDomains: ["https://www.imdb.com"] as string[],
    },
  },
} as const;

type BrowseMoviesInput = {
  feed: "trending" | "now_playing" | "upcoming";
  time_window: "day" | "week";
  region: string;
  limit: number;
};

export async function handleBrowseMovies(input: BrowseMoviesInput) {
  try {
    let movies;
    switch (input.feed) {
      case "trending":
        movies = await getTrendingMovies(input.time_window, input.limit);
        break;
      case "now_playing":
        movies = await getNowPlayingMovies(input.region, input.limit);
        break;
      case "upcoming":
        movies = await getUpcomingMovies(input.region, input.limit);
        break;
    }
    return {
      structuredContent: { movies },
      content: [{ type: "text" as const, text: movies.length ? `Found ${movies.length} movie${movies.length === 1 ? "" : "s"}.` : "No movies found for that feed." }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("browse-movies failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
