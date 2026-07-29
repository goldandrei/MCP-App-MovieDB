import assert from "node:assert/strict";
import test from "node:test";
import { resolveGenreId, listGenreNames, genreNamesFromIds } from "../src/tmdb/genres.js";

test("resolveGenreId matches case-insensitively", () => {
  assert.equal(resolveGenreId("Horror"), 27);
  assert.equal(resolveGenreId("horror"), 27);
});

test("resolveGenreId matches known aliases", () => {
  assert.equal(resolveGenreId("sci-fi"), 878);
});

test("resolveGenreId returns undefined for an unknown genre", () => {
  assert.equal(resolveGenreId("nonsense-genre"), undefined);
});

test("listGenreNames includes every supported genre display name", () => {
  const names = listGenreNames();
  assert.ok(names.includes("Horror"));
  assert.ok(names.includes("Science Fiction"));
});

test("genreNamesFromIds maps TMDb genre ids back to display names, dropping unknown ids", () => {
  assert.deepEqual(genreNamesFromIds([27, 35, 999999]), ["Horror", "Comedy"]);
});
