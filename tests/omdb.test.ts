import assert from "node:assert/strict";
import test from "node:test";
import { toImdbScores } from "../src/omdb/mappers.js";

test("toImdbScores parses valid numeric strings from OMDb", () => {
  const scores = toImdbScores({ imdbRating: "8.4", Metascore: "66", Response: "True" });
  assert.deepEqual(scores, { imdbRating: 8.4, metascore: 66 });
});

test("toImdbScores maps OMDb's \"N/A\" sentinel to undefined for either field", () => {
  const scores = toImdbScores({ imdbRating: "N/A", Metascore: "N/A", Response: "True" });
  assert.deepEqual(scores, { imdbRating: undefined, metascore: undefined });
});

test("toImdbScores maps missing fields to undefined", () => {
  const scores = toImdbScores({ Response: "True" });
  assert.deepEqual(scores, { imdbRating: undefined, metascore: undefined });
});

test("toImdbScores returns both fields undefined when the OMDb call failed or was skipped", () => {
  const scores = toImdbScores(undefined);
  assert.deepEqual(scores, { imdbRating: undefined, metascore: undefined });
});

test("toImdbScores treats an unparsable numeric string as undefined rather than NaN", () => {
  const scores = toImdbScores({ imdbRating: "not-a-number", Response: "True" });
  assert.equal(scores.imdbRating, undefined);
});
