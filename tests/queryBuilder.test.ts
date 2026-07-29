import assert from "node:assert/strict";
import test from "node:test";
import { buildDiscoverParams } from "../src/tmdb/queryBuilder.js";

test("default popularity sort has no vote-count floor", () => {
  const params = buildDiscoverParams({ sortBy: "popularity", page: 1 });
  assert.equal(params.sort_by, "popularity.desc");
  assert.equal(params["vote_count.gte"], undefined);
});

test("rating sort maps to vote_average.desc and injects a vote-count floor", () => {
  const params = buildDiscoverParams({ sortBy: "rating", page: 1 });
  assert.equal(params.sort_by, "vote_average.desc");
  assert.equal(params["vote_count.gte"], "200");
});

test("newest and oldest map to release-date sorts", () => {
  assert.equal(buildDiscoverParams({ sortBy: "newest", page: 1 }).sort_by, "primary_release_date.desc");
  assert.equal(buildDiscoverParams({ sortBy: "oldest", page: 1 }).sort_by, "primary_release_date.asc");
});

test("newest and oldest sorts inject a lighter vote-count floor, since a pure date sort has no quality signal of its own", () => {
  assert.equal(buildDiscoverParams({ sortBy: "newest", page: 1 })["vote_count.gte"], "20");
  assert.equal(buildDiscoverParams({ sortBy: "oldest", page: 1 })["vote_count.gte"], "20");
});

test("genre and person ids are included only when provided", () => {
  const withBoth = buildDiscoverParams({ sortBy: "popularity", page: 1, genreId: 27, personId: 1234 });
  assert.equal(withBoth.with_genres, "27");
  assert.equal(withBoth.with_people, "1234");

  const withNeither = buildDiscoverParams({ sortBy: "popularity", page: 1 });
  assert.equal(withNeither.with_genres, undefined);
  assert.equal(withNeither.with_people, undefined);
});

test("min/max year map to a primary_release_date range", () => {
  const params = buildDiscoverParams({ sortBy: "popularity", page: 1, minYear: 1990, maxYear: 1999 });
  assert.equal(params["primary_release_date.gte"], "1990-01-01");
  assert.equal(params["primary_release_date.lte"], "1999-12-31");
});

test("page defaults to 1 when not given explicitly in the filters object", () => {
  const params = buildDiscoverParams({ sortBy: "popularity" });
  assert.equal(params.page, "1");
});

test("excludes unreleased/future movies by default: primary_release_date.lte caps to today when no maxYear is given", () => {
  const today = new Date("2026-07-29T00:00:00Z");
  const params = buildDiscoverParams({ sortBy: "newest", page: 1 }, today);
  assert.equal(params["primary_release_date.lte"], "2026-07-29");
});

test("an explicit maxYear still takes precedence over today's date", () => {
  const today = new Date("2026-07-29T00:00:00Z");
  const params = buildDiscoverParams({ sortBy: "popularity", page: 1, maxYear: 1999 }, today);
  assert.equal(params["primary_release_date.lte"], "1999-12-31");
});
