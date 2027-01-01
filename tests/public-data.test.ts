/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 3 public data layer: approved-only SQL predicates, bound
 * parameters, pagination bounds, level/day filters, and the
 * fail-closed demo fallback. Fake executor only — no database.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { SqlExecutor } from "../lib/auth/postgres-store.ts";
import { selectPublicData } from "../lib/public-data/factory.ts";
import { createPostgresPublicDataRepository } from "../lib/public-data/postgres-repository.ts";
import { createSamplePublicDataRepository } from "../lib/public-data/sample-repository.ts";
import {
  DEMO_LABEL,
  PublicDataValidationError,
  type Level,
} from "../lib/public-data/types.ts";

interface Call {
  text: string;
  params: unknown[];
}

class FakeExecutor implements SqlExecutor {
  calls: Call[] = [];
  rows: Record<string, unknown>[] = [];
  total = 0;
  fail = false;

  async query<T extends Record<string, unknown>>(
    text: string,
    params: unknown[],
  ): Promise<T[]> {
    this.calls.push({ text, params });
    if (this.fail) throw new Error("connection refused");
    if (text.includes("COUNT(*)")) return [{ total: this.total }] as unknown as T[];
    return this.rows as unknown as T[];
  }

  async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

test("sample fallback is labelled demo on every result", async () => {
  const repo = createSamplePublicDataRepository();
  for (const result of [
    await repo.listNotices(),
    await repo.listCourses(),
    await repo.listTimetable(),
    await repo.listProjects(),
    await repo.listStaff(),
    await repo.listEvents(),
  ]) {
    assert.equal(result.source, "demo-sample");
    assert.equal(result.isDemo, true);
    assert.equal(result.demoLabel, DEMO_LABEL);
    assert.ok(result.items.length > 0);
  }
  const one = await repo.getCourseByCode("sen101");
  assert.equal(one.isDemo, true);
  assert.match(one.item?.title ?? "", /^Sample:/);
});

test("sample projects are approved-only: pending sample never shows", async () => {
  const repo = createSamplePublicDataRepository();
  const { items, total } = await repo.listProjects({ pageSize: 50 });
  assert.equal(total, items.length);
  assert.ok(items.every((p) => p.status === "Approved sample"));
  assert.ok(!items.some((p) => p.title.includes("Past questions")));
});

test("sample notice level filter includes all-levels, excludes others", async () => {
  const repo = createSamplePublicDataRepository();
  const { items } = await repo.listNotices({ level: "200L", pageSize: 50 });
  assert.ok(items.some((n) => n.level === "All levels"));
  assert.ok(items.some((n) => n.level === "200L"));
  assert.ok(!items.some((n) => n.level === "100L"));
});

test("sample pagination pages are disjoint and cover the list", async () => {
  const repo = createSamplePublicDataRepository();
  const first = await repo.listCourses({ page: 1, pageSize: 5 });
  const second = await repo.listCourses({ page: 2, pageSize: 5 });
  const third = await repo.listCourses({ page: 3, pageSize: 5 });
  const codes = [...first.items, ...second.items, ...third.items].map((c) => c.code);
  assert.equal(new Set(codes).size, codes.length, "no repeats across pages");
  assert.equal(codes.length, first.total);
  assert.equal(first.totalPages, 3);
  const beyond = await repo.listCourses({ page: 99, pageSize: 5 });
  assert.deepEqual(beyond.items, []);
  assert.equal(beyond.total, first.total);
});

test("pagination clamps pageSize and page instead of erroring or dumping all", async () => {
  const repo = createSamplePublicDataRepository();
  const huge = await repo.listCourses({ page: 0, pageSize: 10_000 });
  assert.equal(huge.page, 1);
  assert.equal(huge.pageSize, 50);
  const tiny = await repo.listCourses({ page: -3, pageSize: 0 });
  assert.equal(tiny.page, 1);
  assert.equal(tiny.pageSize, 1);
  assert.equal(tiny.items.length, 1);
  await assert.rejects(
    () => repo.listCourses({ pageSize: Number.NaN }),
    PublicDataValidationError,
  );
});

test("unknown level/day filters are rejected, not treated as all", async () => {
  const repo = createSamplePublicDataRepository();
  await assert.rejects(
    () => repo.listNotices({ level: "600L" as Level }),
    PublicDataValidationError,
  );
  await assert.rejects(
    () => repo.listTimetable({ day: "Saturday" as never }),
    PublicDataValidationError,
  );
  const db = createPostgresPublicDataRepository(new FakeExecutor());
  await assert.rejects(
    () => db.listCourses({ level: "200L' OR '1'='1" as Level }),
    PublicDataValidationError,
  );
});

test("factory: unconfigured DB gives labelled demo, require-db fails closed", () => {
  const demo = selectPublicData({});
  assert.equal(demo.kind, "demo-sample");
  assert.equal(demo.demoLabel, DEMO_LABEL);

  const required = selectPublicData({ PUBLIC_DATA_REQUIRE_DB: "true" });
  assert.equal(required.kind, "unavailable");
  assert.equal(required.repository, null);

  const configuredUnwired = selectPublicData({ DATABASE_URL: "postgres://x" });
  assert.equal(configuredUnwired.kind, "unavailable");
  assert.equal(configuredUnwired.repository, null);

  const wired = selectPublicData(
    { DATABASE_URL: "postgres://x" },
    new FakeExecutor(),
  );
  assert.equal(wired.kind, "database");
  assert.equal(wired.isDemo, false);
  assert.equal(wired.demoLabel, null);
});

test("database failure propagates; it never falls back to sample", async () => {
  const executor = new FakeExecutor();
  executor.fail = true;
  const selection = selectPublicData({ DATABASE_URL: "postgres://x" }, executor);
  assert.equal(selection.kind, "database");
  await assert.rejects(() => selection.repository!.listNotices(), /connection refused/);
});

test("every SQL list query is approved-only, not-deleted, parameterized", async () => {
  const executor = new FakeExecutor();
  executor.total = 0;
  const repo = createPostgresPublicDataRepository(executor);
  await repo.listNotices({ level: "200L" });
  await repo.listCourses({ level: "300L" });
  await repo.listTimetable({ level: "100L", day: "Monday" });
  await repo.listProjects();
  await repo.listStaff();
  await repo.listEvents({ from: new Date("2027-01-01T00:00:00Z") });

  assert.equal(executor.calls.length, 12, "count + rows per list");
  for (const call of executor.calls) {
    assert.match(call.text, /deleted_at IS NULL/, call.text);
    assert.match(
      call.text,
      /approval_status = 'approved'|status = 'approved'/,
      call.text,
    );
    // Filter values travel as parameters, never inside the SQL text.
    for (const value of ["200L", "300L", "100L"]) {
      assert.ok(!call.text.includes(value), `${value} interpolated: ${call.text}`);
    }
  }
  const noticeRows = executor.calls[1];
  assert.deepEqual(noticeRows.params, ["200L", 20, 0]);
  assert.match(noticeRows.text, /level IS NULL OR level = \$1/);
  assert.match(noticeRows.text, /ORDER BY published_at DESC, id DESC/);
  const timetableRows = executor.calls[5];
  assert.deepEqual(timetableRows.params, ["100L", 1, 20, 0]);
});

test("course query joins only approved staff and maps primary lecturer", async () => {
  const executor = new FakeExecutor();
  executor.rows = [
    {
      code: "SEN201",
      title: "Data Structures",
      level: "200L",
      units: 3,
      outline: ["Trees"],
      staff_names: ["Dr Primary", "Dr Second"],
      primary_lecturer: "Dr Primary",
    },
  ];
  const repo = createPostgresPublicDataRepository(executor);
  const { item, source, isDemo } = await repo.getCourseByCode(" sen 201 ");
  assert.equal(source, "database");
  assert.equal(isDemo, false);
  assert.equal(item?.lecturer, "Dr Primary");
  assert.deepEqual(item?.staff, ["Dr Primary", "Dr Second"]);
  assert.deepEqual(item?.resources, []);
  assert.match(executor.calls[0].text, /s\.approval_status = 'approved'/);
  assert.deepEqual(executor.calls[0].params, ["SEN201"]);
});

test("malformed ids/codes are not-found without touching SQL", async () => {
  const executor = new FakeExecutor();
  const repo = createPostgresPublicDataRepository(executor);
  assert.equal((await repo.getNotice("a1")).item, null);
  assert.equal((await repo.getNotice("'; DROP TABLE notices; --")).item, null);
  assert.equal((await repo.getCourseByCode("SEN")).item, null);
  assert.equal(executor.calls.length, 0);
});

test("row mapping: null level is all-levels, times trim to HH:MM", async () => {
  const executor = new FakeExecutor();
  executor.total = 1;
  executor.rows = [
    {
      id: "11111111-1111-1111-1111-111111111111",
      level: null,
      title: "Notice",
      body: "Body",
      channel: null,
      published_at: new Date("2027-01-02T09:00:00Z"),
    },
  ];
  const repo = createPostgresPublicDataRepository(executor);
  const notices = await repo.listNotices();
  assert.equal(notices.items[0].level, "All levels");
  assert.equal(notices.items[0].date, "2027-01-02");
  assert.equal(notices.items[0].channel, "");

  executor.rows = [
    {
      id: "22222222-2222-2222-2222-222222222222",
      level: "200L",
      day_of_week: 4,
      start_time: "08:00:00",
      end_time: "10:00:00",
      course_code: "SEN202",
      course_title: "Software Requirements",
      venue: "Hall A",
    },
  ];
  const timetable = await repo.listTimetable({ level: "200L" });
  assert.equal(timetable.items[0].day, "Thursday");
  assert.equal(timetable.items[0].start, "08:00");
  assert.equal(timetable.items[0].end, "10:00");
});
