import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { searchMoviesOutputSchema } from "../data/movie.js";
import { resolveShortlistEntry, discoverMoviesByCriteria } from "../tmdb/movies.js";
import { dedupeById } from "../tmdb/mappers.js";
import { isTmdbConfigurationError } from "../tmdb/client.js";

export const shortlistMoviesTool = {
  name: "shortlist-movies",
  description: "Render an interactive shortlist card so multiple people in this chat can add or remove movie candidates themselves while deciding together what to watch. Use THIS tool — not a plain search-movies answer — whenever the request involves more than one person's taste or an explicit group decision (\"me and my partner\", \"shortlist some options for us\", \"help us decide\", \"we can't agree on what to watch\", etc.). Gather candidates by genre/person/sort DIRECTLY via the `criteria` param (one entry per person's taste) — do NOT call search-movies or similar-movies first to gather candidates, that would render an extra card before this one and this tool does the same TMDb lookup internally. Only use the `movies` param for specific already-named titles (e.g. the user names exact movies to include). `criteria` and `movies` can be combined in one call.",
  inputSchema: {
    criteria: z.array(z.object({
      genre: z.string().min(1).optional().describe("Genre name, e.g. 'horror', 'comedy'."),
      person: z.string().min(1).optional().describe("Actor or director name, e.g. 'Nicolas Cage'."),
      sort_by: z.enum(["popularity", "rating", "newest", "oldest"]).default("popularity").describe("How to sort this group's candidates."),
      min_year: z.number().int().optional().describe("Earliest release year to include."),
      max_year: z.number().int().optional().describe("Latest release year to include."),
      limit: z.number().int().min(1).max(25).default(10).describe("How many candidates to gather from this group (max 25)."),
    })).max(5).optional().describe("Filter groups to gather candidates from directly (e.g. one per person's taste). Preferred over pre-calling search-movies."),
    movies: z.array(z.object({
      movie_id: z.number().int().optional().describe("TMDb movie id, if already known (e.g. from a prior search-movies/similar-movies/get-movie-details result) — takes precedence over title/year."),
      title: z.string().min(1).optional().describe("Movie title, if movie_id isn't known yet. Required unless movie_id is given."),
      year: z.number().int().optional().describe("Release year, to disambiguate when multiple movies share the exact same title — only used alongside title."),
    })).max(25).optional().describe("Specific already-named movies to include directly, by movie_id or title."),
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

type ShortlistCriteriaInput = {
  genre?: string;
  person?: string;
  sort_by: "popularity" | "rating" | "newest" | "oldest";
  min_year?: number;
  max_year?: number;
  limit: number;
};

type ShortlistMoviesInput = {
  criteria?: ShortlistCriteriaInput[];
  movies?: Array<{ movie_id?: number; title?: string; year?: number }>;
};

export async function handleShortlistMovies(input: ShortlistMoviesInput) {
  const criteria = input.criteria ?? [];
  const movieEntries = input.movies ?? [];
  if (criteria.length === 0 && movieEntries.length === 0) {
    return { content: [{ type: "text" as const, text: "Provide at least one criteria group or movie." }], isError: true } satisfies CallToolResult;
  }
  try {
    const criteriaResults = await Promise.all(criteria.map((group) => discoverMoviesByCriteria({
      genre: group.genre,
      person: group.person,
      sortBy: group.sort_by,
      minYear: group.min_year,
      maxYear: group.max_year,
      limit: group.limit,
    })));
    const firstError = criteriaResults.find((result): result is Extract<typeof result, { ok: false }> => !result.ok);
    if (firstError) {
      return { content: [{ type: "text" as const, text: firstError.error }], isError: true } satisfies CallToolResult;
    }
    const criteriaMovies = criteriaResults.flatMap((result) => (result.ok ? result.movies : []));

    const resolvedEntries = await Promise.all(movieEntries.map(resolveShortlistEntry));
    const foundEntries = resolvedEntries.filter((movie): movie is NonNullable<typeof movie> => movie !== undefined);

    const gathered = [...criteriaMovies, ...foundEntries];
    const deduped = dedupeById(gathered);
    const movies = deduped.slice(0, 25);
    const droppedCount = movieEntries.length - foundEntries.length;
    const duplicateCount = gathered.length - deduped.length;
    const notes: string[] = [];
    if (droppedCount > 0) notes.push(`${droppedCount} not found`);
    if (duplicateCount > 0) notes.push(`${duplicateCount} duplicate${duplicateCount === 1 ? "" : "s"}`);
    const text = movies.length === 0
      ? "Could not find any movies matching the given criteria."
      : notes.length > 0
        ? `Added ${movies.length} movies to your shortlist — ${notes.join(", ")}.`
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
