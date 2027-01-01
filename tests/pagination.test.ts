/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

/** Pagination helper tests. Run with `bun run test` (node --test). */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_PAGE_SIZE,
  paginate,
  parsePageParam,
} from "../lib/pagination.ts";

const items = Array.from({ length: 25 }, (_, i) => i + 1);

test("paginate returns the requested page with honest bounds", () => {
  const page = paginate(items, 2, 9);
  assert.deepEqual(page.items, [10, 11, 12, 13, 14, 15, 16, 17, 18]);
  assert.equal(page.page, 2);
  assert.equal(page.pageCount, 3);
  assert.equal(page.total, 25);
  assert.equal(page.start, 10);
  assert.equal(page.end, 18);
  assert.equal(page.hasPrevious, true);
  assert.equal(page.hasNext, true);
});

test("paginate clamps out-of-range pages instead of returning nothing", () => {
  assert.equal(paginate(items, 99, 9).page, 3);
  assert.deepEqual(paginate(items, 99, 9).items, [19, 20, 21, 22, 23, 24, 25]);
  assert.equal(paginate(items, 0, 9).page, 1);
  assert.equal(paginate(items, -4, 9).page, 1);
  assert.equal(paginate(items, Number.NaN, 9).page, 1);
});

test("paginate handles an empty list as one empty page", () => {
  const page = paginate([], 5);
  assert.deepEqual(page.items, []);
  assert.equal(page.page, 1);
  assert.equal(page.pageCount, 1);
  assert.equal(page.start, 0);
  assert.equal(page.end, 0);
  assert.equal(page.hasNext, false);
});

test("paginate clamps page size to a sane range", () => {
  assert.equal(paginate(items, 1, 0).pageSize, 1);
  assert.equal(paginate(items, 1, 10_000).pageSize, MAX_PAGE_SIZE);
  assert.equal(paginate(items, 1, Number.NaN).items.length, 9);
});

test("parsePageParam accepts only positive integers", () => {
  assert.equal(parsePageParam("3"), 3);
  assert.equal(parsePageParam(["2", "9"]), 2);
  assert.equal(parsePageParam(undefined), 1);
  assert.equal(parsePageParam(null), 1);
  assert.equal(parsePageParam(""), 1);
  assert.equal(parsePageParam("abc"), 1);
  assert.equal(parsePageParam("-2"), 1);
  assert.equal(parsePageParam("0"), 1);
});
