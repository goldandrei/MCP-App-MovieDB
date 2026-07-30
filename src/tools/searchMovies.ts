import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { resolveGenreId, listGenreNames } from "../tmdb/genres.js";
import { resolvePersonId } from "../tmdb/people.js";
import { discoverMovies } from "../tmdb/movies.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const searchMoviesTool = {
  name: "search-movies",
  description: "Search and rank MULTIPLE movies by popularity, rating, genre, person (actor or director), or release year range. Use this for list-style requests (\"top 10\", \"give me some options\", \"movies with X\"). This tool does NOT search by plot, scene, or synopsis text — if the user is trying to identify ONE specific movie from a description (a remembered scene, plot detail, or setting) rather than asking for a list, still call this tool with whatever filter you know (e.g. an actor's name) to get candidates, then check each result's `overview` field against the user's description yourself before answering. State a single confident answer when one candidate clearly matches; only show the full list back to the user if no confident match exists. Do NOT use this tool for \"similar to X\" / \"movies like X\" requests when X is a specific movie — use the similar-movies tool for those instead; filtering this tool by genre/director is not a valid substitute for it.",
  inputSchema: {
    genre: z.string().min(1).optional().describe("Genre name, e.g. 'horror', 'comedy'."),
    person: z.string().min(1).optional().describe("Actor or director name, e.g. 'Nicolas Cage'."),
    sort_by: z.enum(["popularity", "rating", "newest", "oldest"]).default("popularity").describe("How to sort results."),
    min_year: z.number().int().optional().describe("Earliest release year to include."),
    max_year: z.number().int().optional().describe("Latest release year to include."),
    limit: z.number().int().min(1).max(25).default(10).describe("Number of movies to return (max 25)."),
  },
  outputSchema: searchMoviesOutputSchema,
  annotations: { title: "Search movies", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
  _meta: { "openai/toolInvocation/invoking": "Searching TMDb…", "openai/toolInvocation/invoked": "Movie results ready." },
  view: {
    component: "movie-list",
    description: "Ranked list of movies matching the requested filters.",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
      redirectDomains: ["https://www.imdb.com"] as string[],
    },
  },
} as const;

type SearchMoviesInput = {
  genre?: string;
  person?: string;
  sort_by: "popularity" | "rating" | "newest" | "oldest";
  min_year?: number;
  max_year?: number;
  limit: number;
};

export async function handleSearchMovies(input: SearchMoviesInput) {
  try {
    let genreId: number | undefined;
    if (input.genre) {
      genreId = resolveGenreId(input.genre);
      if (genreId === undefined) {
        return { content: [{ type: "text" as const, text: `Unknown genre "${input.genre}". Valid genres: ${listGenreNames().join(", ")}.` }], isError: true } satisfies CallToolResult;
      }
    }
    let personId: number | undefined;
    if (input.person) {
      personId = await resolvePersonId(input.person);
      if (personId === undefined) {
        return { content: [{ type: "text" as const, text: `No person found matching "${input.person}".` }], isError: true } satisfies CallToolResult;
      }
    }
    const movies = await discoverMovies(
      { genreId, personId, sortBy: input.sort_by, minYear: input.min_year, maxYear: input.max_year },
      input.limit,
    );
    return {
      structuredContent: { movies },
      content: [{ type: "text" as const, text: movies.length ? `Found ${movies.length} movie${movies.length === 1 ? "" : "s"}.` : "No movies matched those filters." }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("search-movies failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
