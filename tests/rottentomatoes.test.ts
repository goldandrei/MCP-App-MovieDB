import assert from "node:assert/strict";
import test from "node:test";
import { selectRottenTomatoesMatch, toRottenTomatoesScores } from "../src/rottentomatoes/mappers.js";
import type { RottenTomatoesHit } from "../src/rottentomatoes/client.js";

test("selectRottenTomatoesMatch prefers an exact title match among movie-type hits", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Female Fight Club", vanity: "female_fight_squad", rtId: 771474908, type: "tv", releaseYear: 2016 },
    { title: "Fight Club", vanity: "fight_club", rtId: 13153, type: "movie", releaseYear: 1999 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club")?.vanity, "fight_club");
});

test("selectRottenTomatoesMatch filters out tv hits, keeping only movies", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Fight Club", vanity: "fight_club_the_series", rtId: 1, type: "tv", releaseYear: 1999 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club"), undefined);
});

test("selectRottenTomatoesMatch disambiguates same-titled movies by year (the real \"Fight Club\" 1999 vs 2023 case)", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Fight Club", vanity: "fight_club", rtId: 13153, type: "movie", releaseYear: 1999 },
    { title: "Fight Club", vanity: "fight_club_2023", rtId: 900043194, type: "movie", releaseYear: 2023 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club", "2023")?.vanity, "fight_club_2023");
});

test("selectRottenTomatoesMatch falls back to Algolia's own top-ranked hit when no year is given or no year matches", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Fight Club", vanity: "fight_club", rtId: 13153, type: "movie", releaseYear: 1999 },
    { title: "Fight Club", vanity: "fight_club_2023", rtId: 900043194, type: "movie", releaseYear: 2023 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club")?.vanity, "fight_club");
});

test("selectRottenTomatoesMatch returns undefined for an empty hit list", () => {
  assert.equal(selectRottenTomatoesMatch([], "Fight Club"), undefined);
});

test("selectRottenTomatoesMatch requires corroboration — a title that doesn't match and no year given returns undefined rather than guessing", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Some Loosely Related Movie", vanity: "some_loosely_related_movie", rtId: 42, type: "movie", releaseYear: 2010 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club"), undefined);
});

test("selectRottenTomatoesMatch accepts a year-only corroborated match within ±1 year when title doesn't match exactly", () => {
  const hits: RottenTomatoesHit[] = [
    { title: "Le Club de Combat", vanity: "le_club_de_combat", rtId: 43, type: "movie", releaseYear: 2000 },
  ];
  assert.equal(selectRottenTomatoesMatch(hits, "Fight Club", "1999")?.vanity, "le_club_de_combat");
});

test("toRottenTomatoesScores parses valid score strings", () => {
  const scores = toRottenTomatoesScores({ criticsScore: { score: "81" }, audienceScore: { score: "96" } });
  assert.deepEqual(scores, { tomatometerScore: 81, audienceScore: 96 });
});

test("toRottenTomatoesScores maps missing score sub-objects to undefined", () => {
  const scores = toRottenTomatoesScores({});
  assert.deepEqual(scores, { tomatometerScore: undefined, audienceScore: undefined });
});

test("toRottenTomatoesScores returns both fields undefined when the fetch failed or was skipped", () => {
  const scores = toRottenTomatoesScores(undefined);
  assert.deepEqual(scores, { tomatometerScore: undefined, audienceScore: undefined });
});
