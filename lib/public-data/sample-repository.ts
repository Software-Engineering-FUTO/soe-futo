/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Labelled demo fallback over lib/sample-data.ts.
 *
 * Used only when no database is configured (factory.ts). Every result
 * carries source "demo-sample" + demoLabel, and the sample rows
 * themselves keep their "Sample:" prefixes — two independent labels,
 * so dropping one in the UI still cannot pass this off as official.
 * The same public rules apply as in SQL: pending sample projects are
 * excluded, level filters include all-levels notices, ordering is
 * deterministic, pagination clamps identically.
 */

import {
  announcements,
  courses,
  events,
  projects,
  staff,
  timetable,
} from "../sample-data.ts";
import {
  assertLevel,
  assertWeekday,
  normalizeCourseCode,
  normalizePage,
  pageSlice,
  paged,
  single,
  weekdayNumber,
} from "./pagination.ts";
import type {
  CourseQuery,
  EventQuery,
  NoticeQuery,
  PageRequest,
  PublicCourse,
  PublicDataRepository,
  PublicEvent,
  PublicNotice,
  PublicProject,
  PublicStaffContact,
  PublicTimetableEntry,
  TimetableQuery,
} from "./types.ts";

function byId<T extends { id: string }>(a: T, b: T): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const notices: PublicNotice[] = [...announcements]
  .sort((a, b) => (a.date === b.date ? byId(a, b) : a.date < b.date ? 1 : -1))
  .map((a) => ({ ...a }));

const courseRows: PublicCourse[] = [...courses]
  .sort((a, b) =>
    a.level === b.level
      ? a.code < b.code
        ? -1
        : 1
      : a.level < b.level
        ? -1
        : 1,
  )
  .map((c) => ({ ...c, staff: c.lecturer ? [c.lecturer] : [] }));

const timetableRows: PublicTimetableEntry[] = [...timetable]
  .sort(
    (a, b) =>
      a.level.localeCompare(b.level) ||
      weekdayNumber(a.day) - weekdayNumber(b.day) ||
      a.start.localeCompare(b.start) ||
      a.courseCode.localeCompare(b.courseCode) ||
      byId(a, b),
  )
  .map((t) => ({ ...t }));

// Approved-only, exactly like SQL: "Pending sample review" never shows.
const projectRows: PublicProject[] = projects
  .filter((p) => p.status === "Approved sample")
  .sort(byId)
  .map((p) => ({ ...p, status: "Approved sample" as const }));

const staffRows: PublicStaffContact[] = [...staff].sort(byId).map((s) => ({ ...s }));

const eventRows: PublicEvent[] = [...events]
  .sort((a, b) => (a.date === b.date ? byId(a, b) : a.date < b.date ? -1 : 1))
  .map((e) => ({
    ...e,
    kind: "other" as const,
    startsAt: `${e.date}T00:00:00.000Z`,
  }));

export function createSamplePublicDataRepository(): PublicDataRepository {
  return {
    source: "demo-sample",

    async listNotices(query: NoticeQuery = {}) {
      const level = assertLevel(query.level);
      const normalized = normalizePage(query);
      const rows = level
        ? notices.filter((n) => n.level === "All levels" || n.level === level)
        : notices;
      return paged("demo-sample", pageSlice(rows, normalized), rows.length, normalized);
    },

    async getNotice(id: string) {
      return single("demo-sample", notices.find((n) => n.id === id) ?? null);
    },

    async listCourses(query: CourseQuery = {}) {
      const level = assertLevel(query.level);
      const normalized = normalizePage(query);
      const rows = level ? courseRows.filter((c) => c.level === level) : courseRows;
      return paged("demo-sample", pageSlice(rows, normalized), rows.length, normalized);
    },

    async getCourseByCode(code: string) {
      const normalizedCode = normalizeCourseCode(code);
      if (!normalizedCode) return single<PublicCourse>("demo-sample", null);
      return single(
        "demo-sample",
        courseRows.find((c) => c.code === normalizedCode) ?? null,
      );
    },

    async listTimetable(query: TimetableQuery = {}) {
      const level = assertLevel(query.level);
      const day = assertWeekday(query.day);
      const normalized = normalizePage(query);
      const rows = timetableRows.filter(
        (t) => (!level || t.level === level) && (!day || t.day === day),
      );
      return paged("demo-sample", pageSlice(rows, normalized), rows.length, normalized);
    },

    async listProjects(query: PageRequest = {}) {
      const normalized = normalizePage(query);
      return paged(
        "demo-sample",
        pageSlice(projectRows, normalized),
        projectRows.length,
        normalized,
      );
    },

    async listStaff(query: PageRequest = {}) {
      const normalized = normalizePage(query);
      return paged(
        "demo-sample",
        pageSlice(staffRows, normalized),
        staffRows.length,
        normalized,
      );
    },

    async listEvents(query: EventQuery = {}) {
      const normalized = normalizePage(query);
      const rows = query.from
        ? eventRows.filter((e) => e.startsAt >= query.from!.toISOString())
        : eventRows;
      return paged("demo-sample", pageSlice(rows, normalized), rows.length, normalized);
    },
  };
}
