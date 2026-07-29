import assert from "node:assert/strict";
import test from "node:test";
import { accumulateDiscoverPage } from "../src/tmdb/movies.js";

function movie(id: number) {
  return { id, title: `Movie ${id}` };
}

test("stops when the limit is reached on the first page", () => {
  const page1 = { results: [movie(1), movie(2), movie(3)], total_pages: 5 };
  const step = accumulateDiscoverPage([], 1, page1, 2);
  assert.equal(step.done, true);
  assert.equal(step.collected.length, 3);
});

test("stops when total_pages is exhausted even if limit not reached", () => {
  const page1 = { results: [movie(1)], total_pages: 1 };
  const step = accumulateDiscoverPage([], 1, page1, 10);
  assert.equal(step.done, true);
  assert.equal(step.collected.length, 1);
});

test("stops on an empty results page", () => {
  const page = { results: [], total_pages: 5 };
  const step = accumulateDiscoverPage([movie(1)], 2, page, 10);
  assert.equal(step.done, true);
  assert.equal(step.collected.length, 1);
});

test("continues to page 2 when limit exceeds one page's worth of results", () => {
  const page1 = { results: [movie(1), movie(2)], total_pages: 5 };
  const step1 = accumulateDiscoverPage([], 1, page1, 5);
  assert.equal(step1.done, false);
  assert.equal(step1.collected.length, 2);

  const page2 = { results: [movie(3), movie(4), movie(5)], total_pages: 5 };
  const step2 = accumulateDiscoverPage(step1.collected, 2, page2, 5);
  assert.equal(step2.done, true);
  assert.equal(step2.collected.length, 5);
});
