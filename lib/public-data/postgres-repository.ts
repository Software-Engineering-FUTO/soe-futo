/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * PostgreSQL public-data repository (migration 0003).
 *
 * Driver-agnostic like lib/auth/postgres-store.ts: the caller supplies
 * a SqlExecutor from whichever driver the deployment settles on. Every
 * value is a bound parameter; filter values are validated against
 * allow-lists first and never interpolated. Every query carries the
 * public predicate (approved + not soft-deleted) in SQL, so pending,
 * rejected, draft, reverted, or deleted rows cannot leak through a
 * forgotten page-level filter. Ordering always ends in a unique
 * tie-breaker for stable offset pagination.
 *
 * Errors propagate. There is deliberately no sample fallback here:
 * a configured database that fails must surface as unavailable, not
 * as demo content dressed as official (see factory.ts).
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
import {
  assertLevel,
  assertWeekday,
  isUuid,
  normalizeCourseCode,
  normalizePage,
  paged,
  single,
  weekdayName,
  weekdayNumber,
} from "./pagination.ts";
import type {
  CourseQuery,
  EventQuery,
  NoticeQuery,
  PageRequest,
  Paged,
  PublicCourse,
  PublicDataRepository,
  PublicEvent,
  PublicNotice,
  PublicProject,
  PublicStaffContact,
  PublicTimetableEntry,
  Single,
  TimetableQuery,
} from "./types.ts";

type Row = Record<string, unknown>;

function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

function isoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function isoInstant(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

/** TIME columns arrive as "HH:MM:SS" (or a Date on some drivers). */
function hhmm(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(11, 16);
  return String(value).slice(0, 5);
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v));
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v));
    } catch {
      return [];
    }
  }
  return [];
}

function mapNotice(row: Row): PublicNotice {
  return {
    id: str(row.id),
    level: (row.level === null || row.level === undefined
      ? "All levels"
      : str(row.level)) as PublicNotice["level"],
    title: str(row.title),
    body: str(row.body),
    date: isoDate(row.published_at),
    channel: str(row.channel),
  };
}

function mapCourse(row: Row): PublicCourse {
  const staff = stringArray(row.staff_names).filter((name) => name !== "");
  return {
    code: str(row.code),
    title: str(row.title),
    level: str(row.level) as PublicCourse["level"],
    units: Number(row.units),
    outline: stringArray(row.outline),
    lecturer: str(row.primary_lecturer) || staff[0] || "",
    staff,
    // Public resources land with Phase 4 (resources table); never invent.
    resources: [],
  };
}

function mapTimetable(row: Row): PublicTimetableEntry {
  return {
    id: str(row.id),
    level: str(row.level) as PublicTimetableEntry["level"],
    day: weekdayName(Number(row.day_of_week)),
    start: hhmm(row.start_time),
    end: hhmm(row.end_time),
    courseCode: str(row.course_code),
    courseTitle: str(row.course_title),
    venue: str(row.venue),
  };
}

function mapProject(row: Row): PublicProject {
  return {
    id: str(row.id),
    title: str(row.title),
    description: str(row.description),
    stack: stringArray(row.stack),
    builders: str(row.builders),
    repo: str(row.repo_url),
    status: "Approved",
  };
}

function mapStaff(row: Row): PublicStaffContact {
  return {
    id: str(row.id),
    name: str(row.full_name),
    role: str(row.role_title),
    focus: str(row.focus),
    email: str(row.email),
    office: str(row.office),
    hours: str(row.consultation_hours),
  };
}

function mapEvent(row: Row): PublicEvent {
  return {
    id: str(row.id),
    title: str(row.title),
    kind: str(row.kind) as PublicEvent["kind"],
    date: isoDate(row.starts_at),
    startsAt: isoInstant(row.starts_at),
    venue: str(row.venue),
    description: str(row.description),
  };
}

const COURSE_SELECT = `
  SELECT c.code, c.title, c.level, c.units, c.outline,
         COALESCE(
           array_agg(s.full_name ORDER BY cs.is_primary DESC, s.full_name)
             FILTER (WHERE s.id IS NOT NULL),
           '{}'
         ) AS staff_names,
         MAX(s.full_name) FILTER (WHERE cs.is_primary) AS primary_lecturer
    FROM courses c
    LEFT JOIN course_staff cs ON cs.course_id = c.id
    LEFT JOIN staff s
      ON s.id = cs.staff_id
     AND s.approval_status = 'approved'
     AND s.deleted_at IS NULL
   WHERE c.approval_status = 'approved'
     AND c.deleted_at IS NULL`;

export function createPostgresPublicDataRepository(
  executor: SqlExecutor,
): PublicDataRepository {
  async function list<T>(
    countSql: string,
    rowsSql: string,
    params: unknown[],
    normalized: ReturnType<typeof normalizePage>,
    map: (row: Row) => T,
  ): Promise<Paged<T>> {
    const countRows = await executor.query<Row>(countSql, params);
    const total = Number(countRows[0]?.total ?? 0);
    const rows = await executor.query<Row>(rowsSql, [
      ...params,
      normalized.pageSize,
      normalized.offset,
    ]);
    return paged("database", rows.map(map), total, normalized);
  }

  return {
    source: "database",

    async listNotices(query: NoticeQuery = {}) {
      const level = assertLevel(query.level);
      const normalized = normalizePage(query);
      // A level filter includes all-levels (level IS NULL) notices.
      const where = level
        ? "approval_status = 'approved' AND deleted_at IS NULL AND (level IS NULL OR level = $1)"
        : "approval_status = 'approved' AND deleted_at IS NULL";
      const params = level ? [level] : [];
      const limitAt = params.length + 1;
      return list(
        `SELECT COUNT(*)::int AS total FROM notices WHERE ${where}`,
        `SELECT id, level, title, body, channel, published_at
           FROM notices WHERE ${where}
          ORDER BY published_at DESC, id DESC
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        params,
        normalized,
        mapNotice,
      );
    },

    async getNotice(id: string): Promise<Single<PublicNotice>> {
      // Malformed ids are simply not found; never reach SQL with them.
      if (!isUuid(id)) return single<PublicNotice>("database", null);
      const rows = await executor.query<Row>(
        `SELECT id, level, title, body, channel, published_at
           FROM notices
          WHERE id = $1 AND approval_status = 'approved' AND deleted_at IS NULL`,
        [id],
      );
      return single("database", rows[0] ? mapNotice(rows[0]) : null);
    },

    async listCourses(query: CourseQuery = {}) {
      const level = assertLevel(query.level);
      const normalized = normalizePage(query);
      const params = level ? [level] : [];
      const levelClause = level ? " AND c.level = $1" : "";
      const limitAt = params.length + 1;
      return list(
        `SELECT COUNT(*)::int AS total FROM courses c
          WHERE c.approval_status = 'approved' AND c.deleted_at IS NULL${levelClause}`,
        `${COURSE_SELECT}${levelClause}
          GROUP BY c.id
          ORDER BY c.level, c.code, c.id
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        params,
        normalized,
        mapCourse,
      );
    },

    async getCourseByCode(code: string): Promise<Single<PublicCourse>> {
      const normalizedCode = normalizeCourseCode(code);
      if (!normalizedCode) return single<PublicCourse>("database", null);
      const rows = await executor.query<Row>(
        `${COURSE_SELECT} AND c.code = $1 GROUP BY c.id`,
        [normalizedCode],
      );
      return single("database", rows[0] ? mapCourse(rows[0]) : null);
    },

    async listTimetable(query: TimetableQuery = {}) {
      const level = assertLevel(query.level);
      const day = assertWeekday(query.day);
      const normalized = normalizePage(query);
      const clauses = ["status = 'approved'", "deleted_at IS NULL"];
      const params: unknown[] = [];
      if (level) {
        params.push(level);
        clauses.push(`level = $${params.length}`);
      }
      if (day) {
        params.push(weekdayNumber(day));
        clauses.push(`day_of_week = $${params.length}`);
      }
      const where = clauses.join(" AND ");
      const limitAt = params.length + 1;
      return list(
        `SELECT COUNT(*)::int AS total FROM timetable_entries WHERE ${where}`,
        `SELECT id, level, day_of_week, start_time, end_time,
                course_code, course_title, venue
           FROM timetable_entries WHERE ${where}
          ORDER BY level, day_of_week, start_time, course_code, id
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        params,
        normalized,
        mapTimetable,
      );
    },

    async listProjects(query: PageRequest = {}) {
      const normalized = normalizePage(query);
      const where = "approval_status = 'approved' AND deleted_at IS NULL";
      return list(
        `SELECT COUNT(*)::int AS total FROM projects WHERE ${where}`,
        `SELECT id, title, description, stack, builders, repo_url
           FROM projects WHERE ${where}
          ORDER BY approved_at DESC, id DESC
          LIMIT $1 OFFSET $2`,
        [],
        normalized,
        mapProject,
      );
    },

    async listStaff(query: PageRequest = {}) {
      const normalized = normalizePage(query);
      const where = "approval_status = 'approved' AND deleted_at IS NULL";
      return list(
        `SELECT COUNT(*)::int AS total FROM staff WHERE ${where}`,
        `SELECT id, full_name, role_title, focus, email, office,
                consultation_hours
           FROM staff WHERE ${where}
          ORDER BY sort_order, full_name, id
          LIMIT $1 OFFSET $2`,
        [],
        normalized,
        mapStaff,
      );
    },

    async listEvents(query: EventQuery = {}) {
      const normalized = normalizePage(query);
      const clauses = ["approval_status = 'approved'", "deleted_at IS NULL"];
      const params: unknown[] = [];
      if (query.from) {
        params.push(query.from.toISOString());
        clauses.push(`starts_at >= $${params.length}`);
      }
      const where = clauses.join(" AND ");
      const limitAt = params.length + 1;
      return list(
        `SELECT COUNT(*)::int AS total FROM events WHERE ${where}`,
        `SELECT id, title, kind, description, venue, starts_at
           FROM events WHERE ${where}
          ORDER BY starts_at, id
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        params,
        normalized,
        mapEvent,
      );
    },
  };
}
