import assert from "node:assert/strict";
import test from "node:test";
import { posterUrl, extractYear, roundRating, selectBestMatch, selectTitleMatch, toMovieSummary, toMovieDetail, toMovieSummaryFromDetail, dedupeById, isFutureRelease, toWatchProviders, providerSearchUrl, hasReleaseData, sortCollectionParts } from "../src/tmdb/mappers.js";

test("posterUrl builds a full image URL from a path", () => {
  assert.equal(posterUrl("/abc.jpg", "w342"), "https://image.tmdb.org/t/p/w342/abc.jpg");
});

test("posterUrl returns undefined when there is no path", () => {
  assert.equal(posterUrl(null, "w342"), undefined);
  assert.equal(posterUrl(undefined, "w342"), undefined);
});

test("extractYear reads the year from a release date string", () => {
  assert.equal(extractYear("1999-10-15"), "1999");
});

test("extractYear returns undefined for a missing release date", () => {
  assert.equal(extractYear(null), undefined);
  assert.equal(extractYear(undefined), undefined);
});

test("roundRating rounds to one decimal place", () => {
  assert.equal(roundRating(8.443), 8.4);
  assert.equal(roundRating(8.449999), 8.4);
});

test("roundRating returns undefined when there is no rating", () => {
  assert.equal(roundRating(null), undefined);
  assert.equal(roundRating(undefined), undefined);
});

test("selectBestMatch picks the candidate with the highest popularity", () => {
  const results = [{ id: 1, popularity: 5 }, { id: 2, popularity: 42 }, { id: 3, popularity: 10 }];
  assert.equal(selectBestMatch(results)?.id, 2);
});

test("selectBestMatch returns undefined for an empty list", () => {
  assert.equal(selectBestMatch([]), undefined);
});

test("selectTitleMatch prefers an exact title match over a more popular partial match (the 'Giant' bug)", () => {
  const results = [
    { id: 1, title: "Giant", popularity: 1.93 },
    { id: 2, title: "Jack the Giant Slayer", popularity: 9.44 },
    { id: 3, title: "The Iron Giant", popularity: 7.83 },
  ];
  assert.equal(selectTitleMatch(results, "Giant")?.id, 1);
});

test("selectTitleMatch matches case-insensitively and ignores surrounding whitespace", () => {
  const results = [{ id: 1, title: "Giant", popularity: 1.93 }, { id: 2, title: "Jack the Giant Slayer", popularity: 9.44 }];
  assert.equal(selectTitleMatch(results, "  giant  ")?.id, 1);
});

test("selectTitleMatch picks the more popular candidate among multiple exact title matches (e.g. a remake)", () => {
  const results = [
    { id: 1, title: "Giant", popularity: 5.3 },
    { id: 2, title: "Giant", popularity: 1.93 },
  ];
  assert.equal(selectTitleMatch(results, "Giant")?.id, 1);
});

test("selectTitleMatch falls back to popularity-based selection when there is no exact match", () => {
  const results = [{ id: 1, title: "Jack the Giant Slayer", popularity: 9.44 }, { id: 2, title: "The Iron Giant", popularity: 7.83 }];
  assert.equal(selectTitleMatch(results, "Giant Movie")?.id, 1);
});

test("selectTitleMatch with a year picks the exact-title match released that year, even if less popular than another same-titled entry", () => {
  const results = [
    { id: 1, title: "Highlander", popularity: 8.56, release_date: "1986-03-07" },
    { id: 2, title: "Highlander", popularity: 2.36, release_date: "2099-01-01" },
  ];
  assert.equal(selectTitleMatch(results, "Highlander", 2099)?.id, 2);
});

test("selectTitleMatch ignores a year with no matching exact-title candidate and falls back to normal popularity selection", () => {
  const results = [
    { id: 1, title: "Highlander", popularity: 8.56, release_date: "1986-03-07" },
    { id: 2, title: "Highlander", popularity: 2.36, release_date: "" },
  ];
  assert.equal(selectTitleMatch(results, "Highlander", 2099)?.id, 1);
});

test("toMovieSummary maps a raw TMDb discover result into our view model", () => {
  const summary = toMovieSummary({
    id: 550,
    title: "Fight Club",
    release_date: "1999-10-15",
    vote_average: 8.437,
    genre_ids: [18, 53],
    poster_path: "/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
  assert.deepEqual(summary, {
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    genres: ["Drama", "Thriller"],
    posterUrl: "https://image.tmdb.org/t/p/w342/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
});

test("toMovieDetail picks the director from crew and the top 5 cast by billing order", () => {
  const detail = toMovieDetail({
    id: 550,
    title: "Fight Club",
    release_date: "1999-10-15",
    runtime: 139,
    overview: "A ticking-time-bomb insomniac...",
    genres: [{ name: "Drama" }],
    poster_path: "/poster.jpg",
    vote_average: 8.437,
    credits: {
      cast: [
        { name: "Sixth Billed", order: 5 },
        { name: "Brad Pitt", order: 1 },
        { name: "Edward Norton", order: 0 },
        { name: "Helena Bonham Carter", order: 2 },
        { name: "Meat Loaf", order: 3 },
        { name: "Jared Leto", order: 4 },
      ],
      crew: [{ name: "David Fincher", job: "Director" }, { name: "Someone Else", job: "Producer" }],
    },
  });
  assert.equal(detail.director, "David Fincher");
  assert.deepEqual(detail.cast, ["Edward Norton", "Brad Pitt", "Helena Bonham Carter", "Meat Loaf", "Jared Leto"]);
});

test("toMovieDetail builds an IMDb URL from imdb_id", () => {
  const detail = toMovieDetail({
    id: 550,
    title: "Fight Club",
    imdb_id: "tt0137523",
  });
  assert.equal(detail.imdbUrl, "https://www.imdb.com/title/tt0137523/");
});

test("toMovieDetail leaves imdbUrl undefined when imdb_id is missing", () => {
  const detail = toMovieDetail({ id: 550, title: "Fight Club", imdb_id: null });
  assert.equal(detail.imdbUrl, undefined);
});

test("isFutureRelease is true for a release date after today", () => {
  const today = new Date("2026-07-29T00:00:00Z");
  assert.equal(isFutureRelease("2026-08-14", today), true);
});

test("isFutureRelease is false for a release date on or before today", () => {
  const today = new Date("2026-07-29T00:00:00Z");
  assert.equal(isFutureRelease("2026-07-29", today), false);
  assert.equal(isFutureRelease("2016-12-09", today), false);
});

test("isFutureRelease is false when there is no release date", () => {
  assert.equal(isFutureRelease(null), false);
  assert.equal(isFutureRelease(undefined), false);
});

test("providerSearchUrl builds a search-page link for well-known mapped providers", () => {
  assert.equal(providerSearchUrl(8, "Fight Club"), "https://www.netflix.com/search?q=Fight%20Club");
  assert.equal(providerSearchUrl(10, "Fight Club"), "https://www.amazon.com/s?k=Fight%20Club&i=instant-video");
  assert.equal(providerSearchUrl(2, "Fight Club"), "https://tv.apple.com/search?term=Fight%20Club");
});

test("providerSearchUrl returns undefined for an unmapped provider id", () => {
  assert.equal(providerSearchUrl(99999, "Fight Club"), undefined);
});

test("toWatchProviders maps rent/buy/flatrate/free arrays and a provider search link for known providers", () => {
  const result = toWatchProviders(
    {
      flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/netflix.jpg" }],
      rent: [{ provider_id: 10, provider_name: "Amazon Video", logo_path: "/amazon.jpg" }],
      buy: [{ provider_id: 99999, provider_name: "Some Obscure Store", logo_path: null }],
    },
    "Fight Club",
    "US",
  );
  assert.deepEqual(result, {
    movieTitle: "Fight Club",
    region: "US",
    flatrate: [{ name: "Netflix", logoUrl: "https://image.tmdb.org/t/p/w45/netflix.jpg", searchUrl: "https://www.netflix.com/search?q=Fight%20Club" }],
    rent: [{ name: "Amazon Video", logoUrl: "https://image.tmdb.org/t/p/w45/amazon.jpg", searchUrl: "https://www.amazon.com/s?k=Fight%20Club&i=instant-video" }],
    buy: [{ name: "Some Obscure Store", logoUrl: undefined, searchUrl: undefined }],
    free: [],
  });
});

test("toWatchProviders returns all-empty categories when the region has no data", () => {
  const result = toWatchProviders(undefined, "Fight Club", "ZZ");
  assert.deepEqual(result, {
    movieTitle: "Fight Club",
    region: "ZZ",
    flatrate: [],
    rent: [],
    buy: [],
    free: [],
  });
});

test("hasReleaseData is false for a placeholder collection entry with no release date", () => {
  assert.equal(hasReleaseData({ release_date: "" }), false);
  assert.equal(hasReleaseData({ release_date: null }), false);
  assert.equal(hasReleaseData({ release_date: undefined }), false);
});

test("hasReleaseData is true for an entry with a real release date", () => {
  assert.equal(hasReleaseData({ release_date: "1986-03-07" }), true);
});

test("sortCollectionParts sorts by rating descending, so the best entry in a franchise comes first", () => {
  const parts = [
    { id: 1, title: "Highlander", vote_average: 6.9, popularity: 8.56, release_date: "1986-03-07" },
    { id: 2, title: "Highlander II", vote_average: 4.69, popularity: 3.03, release_date: "1991-01-13" },
    { id: 3, title: "Highlander: Endgame", vote_average: 4.8, popularity: 2.94, release_date: "2000-09-01" },
  ];
  const sorted = sortCollectionParts(parts, "rating");
  assert.deepEqual(sorted.map((p) => p.id), [1, 3, 2]);
});

test("sortCollectionParts sorts by popularity, newest, and oldest", () => {
  const parts = [
    { id: 1, title: "A", vote_average: 5, popularity: 1, release_date: "1990-01-01" },
    { id: 2, title: "B", vote_average: 7, popularity: 3, release_date: "2000-01-01" },
    { id: 3, title: "C", vote_average: 6, popularity: 2, release_date: "1980-01-01" },
  ];
  assert.deepEqual(sortCollectionParts(parts, "popularity").map((p) => p.id), [2, 3, 1]);
  assert.deepEqual(sortCollectionParts(parts, "newest").map((p) => p.id), [2, 1, 3]);
  assert.deepEqual(sortCollectionParts(parts, "oldest").map((p) => p.id), [3, 1, 2]);
});

test("toMovieSummaryFromDetail projects a MovieDetail down to the MovieSummary shape, dropping detail-only fields", () => {
  const summary = toMovieSummaryFromDetail({
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    runtimeMinutes: 139,
    genres: ["Drama", "Thriller"],
    director: "David Fincher",
    cast: ["Edward Norton", "Brad Pitt"],
    overview: "A ticking-time-bomb insomniac...",
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
    imdbUrl: "https://www.imdb.com/title/tt0137523/",
  });
  assert.deepEqual(summary, {
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    genres: ["Drama", "Thriller"],
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
});

test("toMovieSummaryFromDetail carries through undefined optional fields as-is", () => {
  const summary = toMovieSummaryFromDetail({ id: 1, title: "No Frills", genres: [], cast: [] });
  assert.deepEqual(summary, { id: 1, title: "No Frills", year: undefined, rating: undefined, genres: [], posterUrl: undefined, overview: undefined });
});

test("dedupeById keeps the first occurrence of each id and drops later duplicates", () => {
  const items = [{ id: 1, title: "A" }, { id: 2, title: "B" }, { id: 1, title: "A duplicate, should be dropped" }];
  assert.deepEqual(dedupeById(items), [{ id: 1, title: "A" }, { id: 2, title: "B" }]);
});

test("dedupeById returns an empty array unchanged", () => {
  assert.deepEqual(dedupeById([]), []);
});
