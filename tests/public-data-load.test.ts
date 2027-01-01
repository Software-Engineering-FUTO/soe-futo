/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

/** Page-side public-data loading: unavailable passthrough + page walk. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { selectPublicData } from "../lib/public-data/factory.ts";
import { loadPublicList } from "../lib/public-data/load.ts";
import { DEMO_LABEL } from "../lib/public-data/types.ts";

test("unavailable selection passes through without touching a repository", async () => {
  const selection = selectPublicData({ PUBLIC_DATA_REQUIRE_DB: "true" });
  const result = await loadPublicList(async () => {
    throw new Error("must not be called");
  }, selection);
  assert.equal(result.kind, "unavailable");
  if (result.kind === "unavailable") assert.match(result.reason, /REQUIRE_DB/);
});

test("demo list walks bounded pages and keeps its label", async () => {
  const selection = selectPublicData({});
  const pages: number[] = [];
  const result = await loadPublicList(async (repository, page) => {
    pages.push(page);
    return repository.listCourses({ page, pageSize: 5 });
  }, selection);
  assert.equal(result.kind, "ok");
  if (result.kind === "ok") {
    assert.equal(result.isDemo, true);
    assert.equal(result.demoLabel, DEMO_LABEL);
    assert.equal(result.items.length, result.total);
    assert.ok(result.total > 5, "walk must span more than one page");
    assert.equal(new Set(result.items.map((c) => c.code)).size, result.total);
  }
  assert.ok(pages.length > 1);
});
