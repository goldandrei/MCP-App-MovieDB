export type DiscoverFilters = {
  genreId?: number;
  personId?: number;
  sortBy: "popularity" | "rating" | "newest" | "oldest";
  minYear?: number;
  maxYear?: number;
  page?: number;
};

const SORT_MAP: Record<DiscoverFilters["sortBy"], string> = {
  popularity: "popularity.desc",
  rating: "vote_average.desc",
  newest: "primary_release_date.desc",
  oldest: "primary_release_date.asc",
};

const MIN_VOTE_COUNT_FOR_RATING_SORT = 200;
const MIN_VOTE_COUNT_FOR_DATE_SORT = 20;

export function buildDiscoverParams(filters: DiscoverFilters, today: Date = new Date()): Record<string, string> {
  const params: Record<string, string> = {
    sort_by: SORT_MAP[filters.sortBy],
    page: String(filters.page ?? 1),
  };
  if (filters.genreId !== undefined) params.with_genres = String(filters.genreId);
  if (filters.personId !== undefined) params.with_people = String(filters.personId);
  if (filters.minYear !== undefined) params["primary_release_date.gte"] = `${filters.minYear}-01-01`;
  // Excludes unreleased/announced future titles (which carry no real ratings or votes yet)
  // unless the caller explicitly asked for a specific year range.
  params["primary_release_date.lte"] = filters.maxYear !== undefined
    ? `${filters.maxYear}-12-31`
    : today.toISOString().slice(0, 10);
  if (filters.sortBy === "rating") params["vote_count.gte"] = String(MIN_VOTE_COUNT_FOR_RATING_SORT);
  // A pure date sort has no quality signal of its own, so without a floor it surfaces
  // obscure zero-engagement titles (direct-to-VOD releases, festival-only entries) ahead
  // of movies people have actually watched and rated.
  if (filters.sortBy === "newest" || filters.sortBy === "oldest") params["vote_count.gte"] = String(MIN_VOTE_COUNT_FOR_DATE_SORT);
  return params;
}
