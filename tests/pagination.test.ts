/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { paginate } from "../lib/pagination.ts";

const ITEMS = ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10"];

test("first page slice", () => {
  const result = paginate(ITEMS, 1, 4);
  assert.deepEqual(result.pageItems, ["a1", "a2", "a3", "a4"]);
  assert.equal(result.page, 1);
  assert.equal(result.totalPages, 3);
  assert.equal(result.totalItems, 10);
  assert.equal(result.pageSize, 4);
  assert.equal(result.hasPreviousPage, false);
  assert.equal(result.hasNextPage, true);
  assert.deepEqual(result.pageNumbers, [1, 2, 3]);
});

test("last partial page", () => {
  const result = paginate(ITEMS, 3, 4);
  assert.deepEqual(result.pageItems, ["a9", "a10"]);
  assert.equal(result.page, 3);
  assert.equal(result.totalPages, 3);
  assert.equal(result.hasPreviousPage, true);
  assert.equal(result.hasNextPage, false);
});

test("page beyond end clamps to the last page", () => {
  const result = paginate(ITEMS, 99, 4);
  assert.equal(result.page, 3);
  assert.deepEqual(result.pageItems, ["a9", "a10"]);
  assert.equal(result.hasNextPage, false);
});

test("empty list", () => {
  const result = paginate([], 2, 4);
  assert.deepEqual(result.pageItems, []);
  assert.equal(result.page, 1);
  assert.equal(result.totalPages, 1);
  assert.equal(result.totalItems, 0);
  assert.equal(result.hasPreviousPage, false);
  assert.equal(result.hasNextPage, false);
  assert.deepEqual(result.pageNumbers, [1]);
});

test("page < 1 clamps to the first page", () => {
  for (const page of [0, -3]) {
    const result = paginate(ITEMS, page, 4);
    assert.equal(result.page, 1);
    assert.deepEqual(result.pageItems, ["a1", "a2", "a3", "a4"]);
    assert.equal(result.hasPreviousPage, false);
    assert.equal(result.hasNextPage, true);
  }
});
