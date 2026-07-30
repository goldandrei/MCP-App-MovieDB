import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { findCollection, getCollectionMovies } from "../tmdb/movies.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const movieCollectionTool = {
  name: "movie-collection",
  description: "List every movie in a franchise/series/collection (e.g. \"Highlander\", \"The Dark Knight\"), sorted however you like. Use this for \"which X movie is the best/highest rated\", \"list all the X movies\", or comparing entries within one franchise — search-movies and similar-movies can't compare same-titled sequels/reboots against each other the way this can.",
  inputSchema: {
    collection: z.string().min(1).describe("Name of the movie series/franchise to look up, e.g. 'Highlander', 'The Dark Knight'."),
    sort_by: z.enum(["popularity", "rating", "newest", "oldest"]).default("rating").describe("How to sort the collection's movies."),
    limit: z.number().int().min(1).max(25).default(25).describe("Number of movies to return (max 25)."),
  },
  outputSchema: searchMoviesOutputSchema,
  annotations: { title: "List a movie collection", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  auth: { allowsAnonymous: true },
  _meta: { "openai/toolInvocation/invoking": "Looking up the collection…", "openai/toolInvocation/invoked": "Collection ready." },
  view: {
    component: "movie-collection-list",
    description: "Ranked list of every movie in the requested franchise/collection.",
    csp: {
      resourceDomains: ["https://image.tmdb.org"] as string[],
      redirectDomains: ["https://www.imdb.com"] as string[],
    },
  },
} as const;

type MovieCollectionInput = {
  collection: string;
  sort_by: "popularity" | "rating" | "newest" | "oldest";
  limit: number;
};

export async function handleMovieCollection(input: MovieCollectionInput) {
  try {
    const collection = await findCollection(input.collection);
    if (!collection) {
      return { content: [{ type: "text" as const, text: `No movie collection found matching "${input.collection}".` }], isError: true } satisfies CallToolResult;
    }
    const movies = await getCollectionMovies(collection.id, input.sort_by, input.limit);
    return {
      structuredContent: { movies },
      content: [{ type: "text" as const, text: movies.length ? `Found ${movies.length} movie${movies.length === 1 ? "" : "s"} in ${collection.name}.` : `No movies found in ${collection.name}.` }],
      isError: false,
    } satisfies CallToolResult;
  } catch (error) {
    console.error("movie-collection failed", error);
    const text = isTmdbConfigurationError(error)
      ? "This server isn't configured correctly (TMDb authentication failed). Please contact the server operator."
      : "Could not reach TMDb. Please try again.";
    return { content: [{ type: "text" as const, text }], isError: true } satisfies CallToolResult;
  }
}
