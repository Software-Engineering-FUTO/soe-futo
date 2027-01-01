/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

/** Landing mappers clean sample labels only for demo rows. */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  landingRowsForDay,
  toLandingAnnouncements,
  toLandingTimetableRows,
} from "../lib/landing-content.ts";
import type { PublicNotice } from "../lib/public-data/types.ts";

const notice: PublicNotice = {
  id: "a1",
  level: "All levels",
  title: "Sample: Lectures begin Monday",
  body: "Sample notice. Lectures begin on Monday.",
  date: "2026-11-23",
  channel: "Class chats",
};

test("demo rows are cleaned for the landing page", () => {
  const [row] = toLandingAnnouncements([notice], true);
  assert.equal(row.title, "Lectures begin Monday");
  assert.equal(row.body, "Lectures begin on Monday.");
});

test("database rows are never cleaned", () => {
  const [row] = toLandingAnnouncements([notice], false);
  assert.equal(row.title, notice.title);
  assert.equal(row.body, notice.body);
});

test("timetable rows keep their day for the today panel", () => {
  const rows = toLandingTimetableRows(
    [
      {
        id: "t1", level: "100L", day: "Monday", start: "08:00", end: "10:00",
        courseCode: "SEN101", courseTitle: "Sample: Intro", venue: "Hall A",
      },
      {
        id: "t2", level: "100L", day: "Tuesday", start: "10:00", end: "12:00",
        courseCode: "SEN102", courseTitle: "Sample: Programming", venue: "Lab 1",
      },
    ],
    true,
  );
  assert.deepEqual(landingRowsForDay(rows, "Monday").map((r) => r.id), ["t1"]);
  assert.equal(rows[0].courseTitle, "Intro");
});
