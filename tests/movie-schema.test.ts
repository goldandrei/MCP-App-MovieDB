import assert from "node:assert/strict";
import test from "node:test";
import { movieSummarySchema, movieDetailSchema } from "../src/data/movie.js";

test("movieSummarySchema accepts a fully-populated summary", () => {
  const result = movieSummarySchema.safeParse({
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    genres: ["Drama"],
    posterUrl: "https://image.tmdb.org/t/p/w342/poster.jpg",
    overview: "A ticking-time-bomb insomniac...",
  });
  assert.equal(result.success, true);
});

test("movieSummarySchema accepts a minimal summary with only id and title", () => {
  const result = movieSummarySchema.safeParse({ id: 550, title: "Fight Club" });
  assert.equal(result.success, true);
});

test("movieSummarySchema rejects a summary missing a required field", () => {
  const result = movieSummarySchema.safeParse({ title: "Fight Club" });
  assert.equal(result.success, false);
});

test("movieDetailSchema accepts a fully-populated detail record", () => {
  const result = movieDetailSchema.safeParse({
    id: 550,
    title: "Fight Club",
    year: "1999",
    rating: 8.4,
    runtimeMinutes: 139,
    genres: ["Drama"],
    director: "David Fincher",
    cast: ["Brad Pitt", "Edward Norton"],
    overview: "A ticking-time-bomb insomniac...",
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
    imdbRating: 8.4,
    metascore: 66,
  });
  assert.equal(result.success, true);
});
