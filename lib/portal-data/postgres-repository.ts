/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * PostgreSQL portal repository (migration 0004).
 *
 * Driver-agnostic like the auth/public adapters: the caller supplies
 * a SqlExecutor. Every value is a bound parameter; every read carries
 * its approved + not-deleted predicate in SQL. Mutations run in one
 * transaction together with their timetable_revisions row (where
 * applicable) and their audit_log row, so partial state cannot land:
 * a failed audit insert rolls the change back, and slot/precondition
 * conflicts roll back with no revision or audit row either.
 * Preconditions are re-checked with conditional UPDATEs inside the
 * transaction (competing writers cannot both win); the unique
 * approved-slot index is the backstop and maps 23505 to a typed
 * timetable_slot conflict.
 *
 * Errors propagate. There is no sample fallback: configured-but-
 * failing databases surface as unavailable at the factory/HTTP layer.
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
import { weekdayName } from "../public-data/pagination.ts";
import {
  PortalConflictError,
  type DisplayPreferences,
  type Level,
  type PortalNotice,
  type PortalPaged,
  type PortalRepository,
  type PortalResource,
  type PortalSearchItem,
  type PortalTimetableEntry,
  type PortalUserSummary,
  type ProfileLink,
  type ResourceRecord,
  type TimetableSnapshot,
  type VisibleScope,
} from "./types.ts";

type Row = Record<string, unknown>;

function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}
function nullableStr(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}
function iso(value: unknown): string {
  if (value === null || value === undefined) return "";
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}
function nullableIso(value: unknown): string | null {
  const v = nullableStr(value);
  return v === null ? null : iso(v);
}
function hhmm(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(11, 16);
  return String(value).slice(0, 5);
}

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return [];
    }
  }
  return [];
}

function mapProfileLinks(value: unknown): ProfileLink[] {
  const out: ProfileLink[] = [];
  for (const item of parseJsonArray(value)) {
    if (typeof item === "object" && item !== null) {
      const link = item as Record<string, unknown>;
      if (typeof link.label === "string" && typeof link.url === "string") {
        out.push({ label: link.label, url: link.url });
      }
    }
  }
  return out;
}

function mapPreferences(value: unknown): DisplayPreferences {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
  const out: DisplayPreferences = {};
  for (const [key, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof v === "string" || typeof v === "boolean") out[key] = v;
    else if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
  }
  return out;
}

function mapUserSummary(row: Row): PortalUserSummary {
  return {
    id: str(row.id),
    email: str(row.email),
    phone: nullableStr(row.phone),
    displayName: str(row.display_name),
    level: (nullableStr(row.level) as Level | null) ?? null,
    role: str(row.role) as PortalUserSummary["role"],
    status: str(row.status),
  };
}

function mapNotice(row: Row): PortalNotice {
  return {
    id: str(row.id),
    level: nullableStr(row.level) as Level | null,
    title: str(row.title),
    body: str(row.body),
    channel: str(row.channel),
    publishedAt: iso(row.published_at),
    read: row.read_at !== null && row.read_at !== undefined,
  };
}

function mapTimetable(row: Row): PortalTimetableEntry {
  return {
    id: str(row.id),
    level: str(row.level) as Level,
    dayOfWeek: Number(row.day_of_week),
    day: weekdayName(Number(row.day_of_week)),
    start: hhmm(row.start_time),
    end: hhmm(row.end_time),
    courseId: nullableStr(row.course_id),
    courseCode: str(row.course_code),
    courseTitle: str(row.course_title),
    venue: str(row.venue),
    status: str(row.status) as PortalTimetableEntry["status"],
    revision: Number(row.revision ?? 0),
    createdBy: nullableStr(row.created_by),
    updatedBy: nullableStr(row.updated_by),
    revertedBy: nullableStr(row.reverted_by),
    revertedAt: nullableIso(row.reverted_at),
  };
}

function snapshotOf(entry: PortalTimetableEntry): TimetableSnapshot {
  return {
    level: entry.level,
    dayOfWeek: entry.dayOfWeek,
    start: entry.start,
    end: entry.end,
    courseId: entry.courseId,
    courseCode: entry.courseCode,
    courseTitle: entry.courseTitle,
    venue: entry.venue,
    status: entry.status,
    revision: entry.revision,
  };
}

function mapResource(row: Row): ResourceRecord {
  return {
    id: str(row.id),
    courseId: nullableStr(row.course_id),
    level: nullableStr(row.level) as Level | null,
    type: str(row.type) as ResourceRecord["type"],
    title: str(row.title),
    description: str(row.description),
    approvalStatus: str(row.approval_status) as ResourceRecord["approvalStatus"],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    bucket: str(row.bucket),
    objectKey: str(row.object_key),
    contentType: str(row.content_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    checksum: nullableStr(row.checksum),
    uploaderId: str(row.uploader_id),
    approvedBy: nullableStr(row.approved_by),
    approvedAt: nullableIso(row.approved_at),
    rejectedBy: nullableStr(row.rejected_by),
    rejectedAt: nullableIso(row.rejected_at),
    rejectionReason: nullableStr(row.rejection_reason),
  };
}

function toResource(row: Row): PortalResource {
  const record = mapResource(row);
  const { bucket: _bucket, objectKey: _key, ...rest } = record;
  void _bucket;
  void _key;
  const {
    contentType: _ct,
    sizeBytes: _size,
    checksum: _sum,
    uploaderId: _up,
    approvedBy: _ab,
    approvedAt: _aa,
    rejectedBy: _rb,
    rejectedAt: _ra,
    rejectionReason: _rr,
    ...summary
  } = rest;
  void _ct; void _size; void _sum; void _up; void _ab; void _aa; void _rb; void _ra; void _rr;
  return summary;
}

const USER_SELECT = `
  SELECT u.id, u.email, u.phone, u.role, u.status,
         s.level AS level, s.full_name AS display_name
    FROM users u
    JOIN students s ON s.id = u.student_id`;

const PROFILE_SELECT = `
  SELECT u.id AS user_id, u.email, u.phone,
         s.full_name AS display_name, s.level AS level,
         p.bio, COALESCE(p.skills, '{}') AS skills,
         COALESCE(p.links, '[]'::jsonb) AS links,
         COALESCE(p.display_preferences, '{}'::jsonb) AS display_preferences
    FROM users u
    JOIN students s ON s.id = u.student_id
    LEFT JOIN user_profiles p ON p.user_id = u.id`;

const NOTICE_SELECT = `
  SELECT n.id, n.level, n.title, n.body, n.channel, n.published_at,
         r.read_at AS read_at
    FROM notices n
    LEFT JOIN notice_reads r ON r.notice_id = n.id AND r.user_id = $u`;

const TIMETABLE_SELECT = `
  SELECT id, level, day_of_week, start_time, end_time, course_id,
         course_code, course_title, venue, status, revision,
         created_by, updated_by, reverted_by, reverted_at
    FROM timetable_entries`;

const RESOURCE_SELECT = `
  SELECT id, course_id, level, type, title, description,
         approval_status, bucket, object_key, content_type, size_bytes,
         checksum, uploader_id, approved_by, approved_at, rejected_by,
         rejected_at, rejection_reason, created_at, updated_at
    FROM resources`;

async function insertAudit(
  sql: SqlExecutor,
  event: import("../security/audit.ts").AuditEvent,
): Promise<void> {
  await sql.query(
    `INSERT INTO audit_log (actor, action, target_type, target_id, metadata, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      event.actor,
      event.action,
      event.targetType ?? null,
      event.targetId ?? null,
      JSON.stringify(event.metadata),
      event.at,
    ],
  );
}

function isSlotUniqueViolation(error: unknown): boolean {
  const candidate = error as { code?: unknown; constraint?: unknown; message?: unknown };
  if (candidate?.code !== "23505") return false;
  const detail = `${String(candidate.constraint ?? "")} ${String(candidate.message ?? "")}`;
  return /timetable_approved_slot/i.test(detail) || /resources_object_key/i.test(detail);
}

function pagedResult<T>(
  items: T[],
  total: number,
  page: { page: number; pageSize: number },
): PortalPaged<T> {
  return {
    source: "database",
    items,
    total,
    page: page.page,
    pageSize: page.pageSize,
    totalPages: total === 0 ? 0 : Math.ceil(total / page.pageSize),
  };
}

/** Scope predicate fragment. `levels` null = unrestricted. */
function scopeClause(scope: VisibleScope, column: string, paramAt: number, params: unknown[]): string {
  if (scope.levels === null) return "TRUE";
  params.push(scope.levels);
  return `(${column} IS NULL OR ${column} = ANY($${paramAt}))`;
}

export function createPostgresPortalRepository(
  executor: SqlExecutor,
): PortalRepository {
  return {
    source: "database",

    async getUserSummary(userId) {
      const rows = await executor.query<Row>(`${USER_SELECT} WHERE u.id = $1`, [userId]);
      return rows[0] ? mapUserSummary(rows[0]) : null;
    },

    async getOwnProfile(userId) {
      const rows = await executor.query<Row>(`${PROFILE_SELECT} WHERE u.id = $1`, [userId]);
      if (!rows[0]) return null;
      const row = rows[0];
      return {
        userId: str(row.user_id),
        displayName: str(row.display_name),
        level: nullableStr(row.level) as Level | null,
        email: str(row.email),
        phone: nullableStr(row.phone),
        bio: nullableStr(row.bio),
        skills: parseJsonArray(row.skills).map((v) => String(v)),
        links: mapProfileLinks(row.links),
        displayPreferences: mapPreferences(row.display_preferences),
      };
    },

    async updateOwnProfile(userId, patch, audit, at) {
      return executor.transaction(async (tx) => {
        if ("phone" in patch) {
          await tx.query(`UPDATE users SET phone = $2, updated_at = $3 WHERE id = $1`, [
            userId,
            patch.phone ?? null,
            at.toISOString(),
          ]);
        }
        const current = await tx.query<Row>(`${PROFILE_SELECT} WHERE u.id = $1`, [userId]);
        if (!current[0]) throw new PortalConflictError("not_found", "user not found");
        const existing = current[0];
        const bio = "bio" in patch ? patch.bio ?? null : nullableStr(existing.bio);
        const skills =
          "skills" in patch
            ? patch.skills ?? []
            : parseJsonArray(existing.skills).map((v) => String(v));
        const links =
          "links" in patch ? patch.links ?? [] : mapProfileLinks(existing.links);
        const prefs =
          "displayPreferences" in patch
            ? patch.displayPreferences ?? {}
            : mapPreferences(existing.display_preferences);
        await tx.query(
          `INSERT INTO user_profiles (user_id, bio, skills, links, display_preferences, created_at, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $6)
           ON CONFLICT (user_id) DO UPDATE
             SET bio = EXCLUDED.bio, skills = EXCLUDED.skills,
                 links = EXCLUDED.links,
                 display_preferences = EXCLUDED.display_preferences,
                 updated_at = EXCLUDED.updated_at`,
          [
            userId,
            bio,
            skills,
            JSON.stringify(links),
            JSON.stringify(prefs),
            at.toISOString(),
          ],
        );
        await insertAudit(tx, audit);
        const refreshed = await tx.query<Row>(`${PROFILE_SELECT} WHERE u.id = $1`, [userId]);
        const row = refreshed[0];
        return {
          userId: str(row.user_id),
          displayName: str(row.display_name),
          level: nullableStr(row.level) as Level | null,
          email: str(row.email),
          phone: nullableStr(row.phone),
          bio: nullableStr(row.bio),
          skills: parseJsonArray(row.skills).map((v) => String(v)),
          links: mapProfileLinks(row.links),
          displayPreferences: mapPreferences(row.display_preferences),
        };
      });
    },

    async listNoticesForDate(scope, dateISO, userId, limit) {
      const params: unknown[] = [userId];
      const scopeSql = scopeClause(scope, "n.level", 2, params);
      const dateAt = params.length + 1;
      const limitAt = dateAt + 1;
      const rows = await executor.query<Row>(
        `${NOTICE_SELECT.replace("$u", "$1")}
          WHERE n.approval_status = 'approved' AND n.deleted_at IS NULL
            AND ${scopeSql}
            AND (n.published_at AT TIME ZONE 'Africa/Lagos')::date = $${dateAt}::date
          ORDER BY n.published_at DESC, n.id DESC
          LIMIT $${limitAt}`,
        [...params, dateISO, limit],
      );
      return rows.map(mapNotice);
    },

    async listNotices(scope, userId, page) {
      const params: unknown[] = [userId];
      const scopeSql = scopeClause(scope, "n.level", 2, params);
      const where = `n.approval_status = 'approved' AND n.deleted_at IS NULL AND ${scopeSql}`;
      const count = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM notices n WHERE ${where}`,
        params,
      );
      const limitAt = params.length + 1;
      const rows = await executor.query<Row>(
        `${NOTICE_SELECT.replace("$u", "$1")} WHERE ${where}
          ORDER BY n.published_at DESC, n.id DESC
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        [...params, page.pageSize, page.offset],
      );
      return pagedResult(rows.map(mapNotice), Number(count[0]?.total ?? 0), page);
    },

    async findVisibleNotice(scope, userId, noticeId) {
      const params: unknown[] = [userId, noticeId];
      const scopeSql = scopeClause(scope, "n.level", 3, params);
      const rows = await executor.query<Row>(
        `${NOTICE_SELECT.replace("$u", "$1")}
          WHERE n.id = $2 AND n.approval_status = 'approved' AND n.deleted_at IS NULL
            AND ${scopeSql}`,
        params,
      );
      return rows[0] ? mapNotice(rows[0]) : null;
    },

    async markNoticeRead(scope, userId, noticeId, readAt, audit) {
      return executor.transaction(async (tx) => {
        const params: unknown[] = [userId, noticeId];
        const scopeSql = scopeClause(scope, "level", 3, params);
        const visible = await tx.query<Row>(
          `SELECT id FROM notices
            WHERE id = $2 AND approval_status = 'approved' AND deleted_at IS NULL
              AND ${scopeSql}`,
          params,
        );
        if (!visible[0]) return "not_visible" as const;
        const inserted = await tx.query<Row>(
          `INSERT INTO notice_reads (user_id, notice_id, read_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, notice_id) DO NOTHING
           RETURNING notice_id`,
          [userId, noticeId, readAt.toISOString()],
        );
        if (inserted.length === 0) return "already" as const;
        await insertAudit(tx, audit);
        return "inserted" as const;
      });
    },

    async listApprovedTimetable(scope, filter, page) {
      const params: unknown[] = [];
      const clauses = ["status = 'approved'", "deleted_at IS NULL"];
      const scopeSql = scopeClause(scope, "level", params.length + 1, params);
      clauses.push(scopeSql);
      if (filter.dayOfWeek !== undefined) {
        params.push(filter.dayOfWeek);
        clauses.push(`day_of_week = $${params.length}`);
      }
      const where = clauses.join(" AND ");
      const count = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM timetable_entries WHERE ${where}`,
        params,
      );
      const limitAt = params.length + 1;
      const rows = await executor.query<Row>(
        `${TIMETABLE_SELECT} WHERE ${where}
          ORDER BY level, day_of_week, start_time, course_code, id
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        [...params, page.pageSize, page.offset],
      );
      return pagedResult(rows.map(mapTimetable), Number(count[0]?.total ?? 0), page);
    },

    async listTimetableDrafts(filter, page) {
      const params: unknown[] = [];
      const clauses = ["status = 'draft'", "deleted_at IS NULL"];
      if (filter.level) {
        params.push(filter.level);
        clauses.push(`level = $${params.length}`);
      }
      const where = clauses.join(" AND ");
      const count = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM timetable_entries WHERE ${where}`,
        params,
      );
      const limitAt = params.length + 1;
      const rows = await executor.query<Row>(
        `${TIMETABLE_SELECT} WHERE ${where}
          ORDER BY level, day_of_week, start_time, course_code, id
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        [...params, page.pageSize, page.offset],
      );
      return pagedResult(rows.map(mapTimetable), Number(count[0]?.total ?? 0), page);
    },

    async getTimetableEntry(entryId) {
      const rows = await executor.query<Row>(
        `${TIMETABLE_SELECT} WHERE id = $1 AND deleted_at IS NULL`,
        [entryId],
      );
      return rows[0] ? mapTimetable(rows[0]) : null;
    },

    async getCourseLevel(courseId) {
      const rows = await executor.query<Row>(
        `SELECT level FROM courses WHERE id = $1 AND deleted_at IS NULL`,
        [courseId],
      );
      const level = rows[0] ? nullableStr(rows[0].level) : null;
      return level as Level | null;
    },

    async createTimetableDraft({ id, level, fields, createdBy, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO timetable_entries
             (id, level, day_of_week, start_time, end_time, course_id,
              course_code, course_title, venue, status, created_by, updated_by, revision)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft', $10, $10, 0)
           RETURNING *`,
          [
            id,
            level,
            fields.dayOfWeek,
            fields.start,
            fields.end,
            fields.courseId ?? null,
            fields.courseCode,
            fields.courseTitle,
            fields.venue,
            createdBy,
          ],
        );
        const entry = mapTimetable(rows[0]);
        await tx.query(
          `INSERT INTO timetable_revisions (entry_id, actor_id, action, before_snapshot, after_snapshot)
           VALUES ($1, $2, 'draft_created', NULL, $3::jsonb)`,
          [id, createdBy, JSON.stringify(snapshotOf(entry))],
        );
        await insertAudit(tx, audit);
        return entry;
      });
    },

    async updateTimetableDraft({ entryId, actorId, fields, audit }) {
      return executor.transaction(async (tx) => {
        const beforeRows = await tx.query<Row>(
          `${TIMETABLE_SELECT} WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [entryId],
        );
        if (!beforeRows[0]) throw new PortalConflictError("not_found", "entry not found");
        const before = mapTimetable(beforeRows[0]);
        if (before.status !== "draft" || before.level !== fields.level) {
          throw new PortalConflictError("not_draft", "entry is not an editable draft");
        }
        const rows = await tx.query<Row>(
          `UPDATE timetable_entries
              SET day_of_week = $2, start_time = $3, end_time = $4, course_id = $5,
                  course_code = $6, course_title = $7, venue = $8,
                  updated_by = $9, revision = revision + 1, updated_at = NOW()
            WHERE id = $1 AND status = 'draft' AND level = $10 AND deleted_at IS NULL
            RETURNING *`,
          [
            entryId,
            fields.dayOfWeek,
            fields.start,
            fields.end,
            fields.courseId ?? null,
            fields.courseCode,
            fields.courseTitle,
            fields.venue,
            actorId,
            fields.level,
          ],
        );
        if (!rows[0]) throw new PortalConflictError("not_draft", "entry changed concurrently");
        const after = mapTimetable(rows[0]);
        await tx.query(
          `INSERT INTO timetable_revisions (entry_id, actor_id, action, before_snapshot, after_snapshot)
           VALUES ($1, $2, 'draft_updated', $3::jsonb, $4::jsonb)`,
          [entryId, actorId, JSON.stringify(snapshotOf(before)), JSON.stringify(snapshotOf(after))],
        );
        await insertAudit(tx, audit);
        return after;
      });
    },

    async approveTimetableEntry({ entryId, actorId, at, audit }) {
      try {
        return await executor.transaction(async (tx) => {
          const beforeRows = await tx.query<Row>(
            `${TIMETABLE_SELECT} WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [entryId],
          );
          if (!beforeRows[0]) throw new PortalConflictError("not_found", "entry not found");
          const before = mapTimetable(beforeRows[0]);
          if (before.status !== "draft") {
            throw new PortalConflictError("not_draft", "entry is not a draft");
          }
          const clash = await tx.query<Row>(
            `SELECT id FROM timetable_entries
              WHERE level = $1 AND day_of_week = $2 AND start_time = $3
                AND course_code = $4 AND status = 'approved'
                AND deleted_at IS NULL AND id <> $5
              LIMIT 1`,
            [before.level, before.dayOfWeek, before.start, before.courseCode, entryId],
          );
          if (clash[0]) throw new PortalConflictError("timetable_slot", "approved slot taken");
          const rows = await tx.query<Row>(
            `UPDATE timetable_entries
                SET status = 'approved', approved_by = $2, approved_at = $3,
                    updated_by = $2, revision = revision + 1, updated_at = $3
              WHERE id = $1 AND status = 'draft' AND deleted_at IS NULL
              RETURNING *`,
            [entryId, actorId, at.toISOString()],
          );
          if (!rows[0]) throw new PortalConflictError("not_draft", "entry changed concurrently");
          const after = mapTimetable(rows[0]);
          await tx.query(
            `INSERT INTO timetable_revisions (entry_id, actor_id, action, before_snapshot, after_snapshot)
             VALUES ($1, $2, 'approved', $3::jsonb, $4::jsonb)`,
            [entryId, actorId, JSON.stringify(snapshotOf(before)), JSON.stringify(snapshotOf(after))],
          );
          await insertAudit(tx, audit);
          return after;
        });
      } catch (error) {
        if (isSlotUniqueViolation(error)) {
          throw new PortalConflictError("timetable_slot", "approved slot taken");
        }
        throw error;
      }
    },

    async revertTimetableEntry({ entryId, actorId, at, audit }) {
      return executor.transaction(async (tx) => {
        const beforeRows = await tx.query<Row>(
          `${TIMETABLE_SELECT} WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [entryId],
        );
        if (!beforeRows[0]) throw new PortalConflictError("not_found", "entry not found");
        const before = mapTimetable(beforeRows[0]);
        if (before.status !== "approved") {
          throw new PortalConflictError("not_approved", "entry is not approved");
        }
        const rows = await tx.query<Row>(
          `UPDATE timetable_entries
              SET status = 'reverted', reverted_by = $2, reverted_at = $3,
                  updated_by = $2, revision = revision + 1, updated_at = $3
            WHERE id = $1 AND status = 'approved' AND deleted_at IS NULL
            RETURNING *`,
          [entryId, actorId, at.toISOString()],
        );
        if (!rows[0]) throw new PortalConflictError("not_approved", "entry changed concurrently");
        const after = mapTimetable(rows[0]);
        await tx.query(
          `INSERT INTO timetable_revisions (entry_id, actor_id, action, before_snapshot, after_snapshot)
           VALUES ($1, $2, 'reverted', $3::jsonb, $4::jsonb)`,
          [entryId, actorId, JSON.stringify(snapshotOf(before)), JSON.stringify(snapshotOf(after))],
        );
        await insertAudit(tx, audit);
        return after;
      });
    },

    async listApprovedResources(scope, query) {
      const params: unknown[] = [];
      const clauses = ["r.approval_status = 'approved'", "r.deleted_at IS NULL"];
      const scopeSql = scopeClause(scope, "r.level", params.length + 1, params);
      clauses.push(scopeSql);
      if (query.level) {
        params.push(query.level);
        clauses.push(`(r.level IS NULL OR r.level = $${params.length})`);
      }
      if (query.type) {
        params.push(query.type);
        clauses.push(`r.type = $${params.length}`);
      }
      if (query.courseId) {
        params.push(query.courseId);
        clauses.push(`r.course_id = $${params.length}`);
      }
      const where = clauses.join(" AND ");
      const count = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM resources r WHERE ${where}`,
        params,
      );
      const limitAt = params.length + 1;
      const rows = await executor.query<Row>(
        `${RESOURCE_SELECT.replaceAll("FROM resources", "FROM resources r")}
          WHERE ${where}
          ORDER BY r.created_at DESC, r.id DESC
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        [...params, query.pageSize, query.offset],
      );
      // RESOURCE_SELECT columns are unqualified; aliasing the table r
      // keeps them resolvable. Strip internal storage fields.
      return pagedResult(
        rows.map(toResource),
        Number(count[0]?.total ?? 0),
        query,
      );
    },

    async getApprovedResource(resourceId) {
      const rows = await executor.query<Row>(
        `${RESOURCE_SELECT}
          WHERE id = $1 AND approval_status = 'approved' AND deleted_at IS NULL`,
        [resourceId],
      );
      return rows[0] ? mapResource(rows[0]) : null;
    },

    async getResourceRecord(resourceId) {
      const rows = await executor.query<Row>(
        `${RESOURCE_SELECT} WHERE id = $1 AND deleted_at IS NULL`,
        [resourceId],
      );
      return rows[0] ? mapResource(rows[0]) : null;
    },

    async createResourcePending({ id, fields, level, uploaderId, audit }) {
      try {
        return await executor.transaction(async (tx) => {
          const rows = await tx.query<Row>(
            `INSERT INTO resources
               (id, course_id, level, type, title, description, approval_status,
                uploader_id, bucket, object_key, content_type, size_bytes, checksum)
             VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $10, $11, $12)
             RETURNING *`,
            [
              id,
              fields.courseId ?? null,
              level,
              fields.type,
              fields.title,
              fields.description ?? "",
              uploaderId,
              fields.bucket,
              fields.objectKey,
              fields.contentType,
              fields.sizeBytes,
              fields.checksum ?? null,
            ],
          );
          await insertAudit(tx, audit);
          return mapResource(rows[0]);
        });
      } catch (error) {
        if (isSlotUniqueViolation(error)) {
          throw new PortalConflictError("duplicate_key", "storage key already in use");
        }
        throw error;
      }
    },

    async approveResource({ resourceId, actorId, at, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `UPDATE resources
              SET approval_status = 'approved', approved_by = $2, approved_at = $3,
                  updated_at = $3
            WHERE id = $1 AND approval_status = 'pending' AND deleted_at IS NULL
            RETURNING *`,
          [resourceId, actorId, at.toISOString()],
        );
        if (!rows[0]) throw new PortalConflictError("not_pending", "resource is not pending");
        await insertAudit(tx, audit);
        return mapResource(rows[0]);
      });
    },

    async rejectResource({ resourceId, actorId, at, reason, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `UPDATE resources
              SET approval_status = 'rejected', rejected_by = $2, rejected_at = $3,
                  rejection_reason = $4, updated_at = $3
            WHERE id = $1 AND approval_status = 'pending' AND deleted_at IS NULL
            RETURNING *`,
          [resourceId, actorId, at.toISOString(), reason],
        );
        if (!rows[0]) throw new PortalConflictError("not_pending", "resource is not pending");
        await insertAudit(tx, audit);
        return mapResource(rows[0]);
      });
    },

    async search(scope, q, page) {
      const params: unknown[] = [q];
      // Courses have no all-levels row: scope restricts level directly.
      const courseScope =
        scope.levels === null
          ? "TRUE"
          : (() => {
              params.push(scope.levels);
              return `c.level = ANY($${params.length})`;
            })();
      const noticeScope = scopeClause(scope, "n.level", params.length + 1, params);
      const resourceScope = scopeClause(scope, "r.level", params.length + 1, params);
      const union = `
        SELECT 'course' AS kind, c.id::text AS id, c.title AS title,
               c.level AS level, c.code AS course_code, NULL::text AS resource_type,
               COALESCE(LEFT(c.description, 200), '') AS snippet
          FROM courses c
         WHERE c.approval_status = 'approved' AND c.deleted_at IS NULL
           AND ${courseScope}
           AND (c.search_tsv @@ websearch_to_tsquery('simple', $1)
                OR similarity(c.code, $1) > 0.25 OR c.code % $1)
        UNION ALL
        SELECT 'notice', n.id::text, n.title, n.level, NULL, NULL,
               LEFT(n.body, 200)
          FROM notices n
         WHERE n.approval_status = 'approved' AND n.deleted_at IS NULL
           AND ${noticeScope}
           AND n.search_tsv @@ websearch_to_tsquery('simple', $1)
        UNION ALL
        SELECT 'resource', r.id::text, r.title, r.level, NULL, r.type,
               LEFT(r.description, 200)
          FROM resources r
         WHERE r.approval_status = 'approved' AND r.deleted_at IS NULL
           AND ${resourceScope}
           AND r.search_tsv @@ websearch_to_tsquery('simple', $1)`;
      const count = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM (${union}) AS hits`,
        params,
      );
      const limitAt = params.length + 1;
      const rows = await executor.query<Row>(
        `${union}
          ORDER BY kind, title, id
          LIMIT $${limitAt} OFFSET $${limitAt + 1}`,
        [...params, page.pageSize, page.offset],
      );
      return pagedResult<PortalSearchItem>(
        rows.map((row) => ({
          kind: str(row.kind) as PortalSearchItem["kind"],
          id: str(row.id),
          title: str(row.title),
          level: nullableStr(row.level) as Level | null,
          courseCode: nullableStr(row.course_code),
          resourceType: nullableStr(row.resource_type) as PortalSearchItem["resourceType"],
          snippet: str(row.snippet),
        })),
        Number(count[0]?.total ?? 0),
        page,
      );
    },

    async insertAudit(event) {
      await insertAudit(executor, event);
    },
  };
}
