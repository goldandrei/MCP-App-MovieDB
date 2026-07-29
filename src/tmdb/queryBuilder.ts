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

export function buildDiscoverParams(filters: DiscoverFilters): Record<string, string> {
  const params: Record<string, string> = {
    sort_by: SORT_MAP[filters.sortBy],
    page: String(filters.page ?? 1),
  };
  if (filters.genreId !== undefined) params.with_genres = String(filters.genreId);
  if (filters.personId !== undefined) params.with_people = String(filters.personId);
  if (filters.minYear !== undefined) params["primary_release_date.gte"] = `${filters.minYear}-01-01`;
  if (filters.maxYear !== undefined) params["primary_release_date.lte"] = `${filters.maxYear}-12-31`;
  if (filters.sortBy === "rating") params["vote_count.gte"] = String(MIN_VOTE_COUNT_FOR_RATING_SORT);
  return params;
}
