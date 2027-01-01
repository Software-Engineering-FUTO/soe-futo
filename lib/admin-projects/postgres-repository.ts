/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * PostgreSQL adapter for Phase 5/6 (migrations 0002-0006; dues and
 * elections use the canonical Phase 7/8 schema from 0007/0008 as
 * reconciled by 0006: dues_items.is_active, elections.rules).
 * Driver-agnostic like the Phase 2/4 adapters: the caller supplies a
 * SqlExecutor; every value is a bound parameter and table/column names
 * come only from the allowlisted maps below, never from request input.
 * Every mutation appends its audit event in the same transaction.
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
import type { AuditEvent } from "../security/audit.ts";
import { LEVELS, type Level } from "../security/roles.ts";
import {
  AdminConflictError,
  type AdminAccount,
  type AdminContentItem,
  type AdminProjectsRepository,
  type AuditEntry,
  type ContentAction,
  type ContentFieldValue,
  type ContentKind,
  type NormalizedPage,
  type Paged,
  type PortalEvent,
  type ShowcaseProject,
  type Submission,
  type SubmissionComment,
  type UsageNumbers,
} from "./types.ts";

type Row = Record<string, unknown>;

const str = (v: unknown): string => String(v ?? "");
const nstr = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const iso = (v: unknown): string => (v instanceof Date ? v : new Date(String(v))).toISOString();
const niso = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));
const num = (v: unknown): number => Number(v ?? 0);
const strArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : typeof v === "string" ? v.replace(/^\{|\}$/g, "").split(",").filter(Boolean) : [];

function paged<T>(items: T[], total: number, page: NormalizedPage): Paged<T> {
  return {
    source: "database",
    items,
    total,
    page: page.page,
    pageSize: page.pageSize,
    totalPages: total === 0 ? 0 : Math.ceil(total / page.pageSize),
  };
}

async function insertAudit(tx: SqlExecutor, event: AuditEvent): Promise<void> {
  await tx.query(
    `INSERT INTO audit_log (actor, action, target_type, target_id, metadata, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [event.actor, event.action, event.targetType ?? null, event.targetId ?? null, JSON.stringify(event.metadata), event.at],
  );
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

const ACCOUNT_SELECT = `
  SELECT u.id, u.email, COALESCE(u.display_name, s.full_name, u.signup_name) AS display_name,
         u.role, u.status, COALESCE(s.level, u.level) AS level, u.student_id,
         u.provisioned_by, u.created_at, u.last_active_at, u.deleted_at
    FROM users u LEFT JOIN students s ON s.id = u.student_id`;

function mapAccount(row: Row): AdminAccount {
  return {
    id: str(row.id),
    email: str(row.email),
    displayName: str(row.display_name),
    role: str(row.role) as AdminAccount["role"],
    status: str(row.status) as AdminAccount["status"],
    level: nstr(row.level) as Level | null,
    studentId: row.student_id === null || row.student_id === undefined ? null : num(row.student_id),
    provisionedBy: nstr(row.provisioned_by),
    createdAt: iso(row.created_at),
    lastActiveAt: niso(row.last_active_at),
    deletedAt: niso(row.deleted_at),
  };
}

/* ------------------------------------------------------------------ */
/* Moderated content                                                   */
/* ------------------------------------------------------------------ */

interface KindConfig {
  table: string;
  statusCol: string;
  authorCol: string | null;
  levelCol: string | null;
  titleCol: string;
  searchCols: string[];
  /** service field -> column */
  columns: Record<string, string>;
  createStatus: string;
  /** SELECT list; dues_items derives its status text from is_active. */
  selectSql?: string;
  /** Column/value written on create when status is not a plain column. */
  createCol?: string;
  createValue?: string | boolean;
}

const KINDS: Record<ContentKind, KindConfig> = {
  courses: {
    table: "courses", statusCol: "approval_status", authorCol: null, levelCol: "level",
    titleCol: "title", searchCols: ["code", "title"], createStatus: "pending",
    columns: { code: "code", title: "title", level: "level", units: "units", semester: "semester", description: "description" },
  },
  announcements: {
    table: "notices", statusCol: "approval_status", authorCol: "author_id", levelCol: "level",
    titleCol: "title", searchCols: ["title", "body"], createStatus: "pending",
    columns: { title: "title", body: "body", level: "level", channel: "channel" },
  },
  timetable: {
    table: "timetable_entries", statusCol: "status", authorCol: "created_by", levelCol: "level",
    titleCol: "course_title", searchCols: ["course_code", "course_title", "venue"], createStatus: "draft",
    columns: { level: "level", dayOfWeek: "day_of_week", start: "start_time", end: "end_time", courseCode: "course_code", courseTitle: "course_title", venue: "venue" },
  },
  showcase: {
    table: "projects", statusCol: "approval_status", authorCol: "submitted_by", levelCol: "level",
    titleCol: "title", searchCols: ["title", "builders"], createStatus: "pending",
    columns: { title: "title", description: "description", stack: "stack", builders: "builders", repoUrl: "repo_url", level: "level" },
  },
  events: {
    table: "events", statusCol: "approval_status", authorCol: "created_by", levelCol: null,
    titleCol: "title", searchCols: ["title", "venue"], createStatus: "pending",
    columns: { title: "title", kind: "kind", description: "description", venue: "venue", startsAt: "starts_at", endsAt: "ends_at" },
  },
  elections: {
    table: "elections", statusCol: "status", authorCol: "created_by", levelCol: null,
    titleCol: "title", searchCols: ["title"], createStatus: "draft",
    columns: { title: "title", description: "description", publishedRules: "rules", opensAt: "opens_at", closesAt: "closes_at" },
  },
  dues_items: {
    // Canonical 0007 schema has no status column: active/archived is
    // is_active. The admin API keeps the status text, derived here.
    table: "dues_items",
    statusCol: "(CASE WHEN is_active THEN 'active' ELSE 'archived' END)",
    authorCol: "created_by", levelCol: null,
    titleCol: "name", searchCols: ["name"], createStatus: "active",
    selectSql: "*, CASE WHEN is_active THEN 'active' ELSE 'archived' END AS status",
    createCol: "is_active", createValue: true,
    columns: { name: "name", description: "description", amountKobo: "amount_kobo", applicableLevels: "applicable_levels", deadline: "deadline", paymentInstructions: "payment_instructions" },
  },
  staff: {
    table: "staff", statusCol: "approval_status", authorCol: null, levelCol: null,
    titleCol: "full_name", searchCols: ["full_name", "role_title"], createStatus: "pending",
    columns: { fullName: "full_name", roleTitle: "role_title", focus: "focus", email: "email", office: "office", consultationHours: "consultation_hours" },
  },
};

function mapContent(kind: ContentKind, row: Row): AdminContentItem {
  const cfg = KINDS[kind];
  const fields: Record<string, ContentFieldValue> = {};
  for (const [field, col] of Object.entries(cfg.columns)) {
    const v = row[col];
    if (v === null || v === undefined) fields[field] = null;
    else if (Array.isArray(v)) fields[field] = v.map(String);
    else if (v instanceof Date) fields[field] = v.toISOString();
    else if (typeof v === "number" || typeof v === "boolean") fields[field] = v;
    else fields[field] = String(v).slice(0, 5) === String(v) && (field === "start" || field === "end") ? String(v).slice(0, 5) : String(v);
  }
  if (kind === "dues_items") fields.amountKobo = num(row.amount_kobo);
  if (kind === "courses") fields.units = num(row.units);
  if (kind === "timetable") fields.dayOfWeek = num(row.day_of_week);
  const subtitle =
    kind === "courses" ? `${str(row.code)} · ${str(row.level)}`
    : kind === "timetable" ? `${str(row.course_code)} · ${str(row.level)} · ${str(row.venue)}`
    : kind === "showcase" ? str(row.builders)
    : kind === "events" ? `${str(row.kind)} · ${str(row.venue ?? "")}`
    : kind === "staff" ? str(row.role_title)
    : kind === "dues_items" ? `₦${(num(row.amount_kobo) / 100).toLocaleString("en-NG")}`
    : nstr(row.level) ?? "All levels";
  return {
    id: str(row.id),
    kind,
    title: str(row[cfg.titleCol]),
    subtitle,
    status: str(row[cfg.statusCol]),
    level: cfg.levelCol ? (nstr(row[cfg.levelCol]) as Level | null) : null,
    authorId: cfg.authorCol ? nstr(row[cfg.authorCol]) : null,
    rejectionReason: nstr(row.rejection_reason),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    deletedAt: niso(row.deleted_at),
    fields,
  };
}

/** Status transitions for decideContent, enforced in the UPDATE's WHERE. */
const DECISIONS: Record<ContentAction, { from: string[]; to: string }> = {
  approve: { from: ["pending", "draft"], to: "approved" },
  reject: { from: ["pending"], to: "rejected" },
  revert: { from: ["approved"], to: "reverted" },
  publish: { from: ["draft"], to: "published" },
  activate: { from: ["archived"], to: "active" },
  archive: { from: ["active"], to: "archived" },
};

/* ------------------------------------------------------------------ */
/* Submissions / projects / events                                     */
/* ------------------------------------------------------------------ */

function mapProject(row: Row): ShowcaseProject {
  return {
    id: str(row.id), title: str(row.title), description: str(row.description),
    stack: strArray(row.stack), builders: str(row.builders), repoUrl: nstr(row.repo_url),
    level: nstr(row.level) as Level | null,
    status: str(row.approval_status) as ShowcaseProject["status"],
    submittedBy: nstr(row.submitted_by), rejectionReason: nstr(row.rejection_reason),
    createdAt: iso(row.created_at),
  };
}

function mapSubmission(row: Row, comments: SubmissionComment[] = []): Submission {
  return {
    id: str(row.id), type: str(row.type) as Submission["type"], title: str(row.title),
    summary: str(row.summary), supervisorOrCompany: str(row.supervisor_or_company),
    repoUrl: nstr(row.repo_url), hasDocument: row.document_key !== null && row.document_key !== undefined,
    ownerId: str(row.owner_id), level: nstr(row.level) as Level | null,
    status: str(row.status) as Submission["status"], reviewerId: nstr(row.reviewer_id),
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), comments,
  };
}

function mapComment(row: Row): SubmissionComment {
  return { id: str(row.id), authorId: str(row.author_id), body: str(row.body), createdAt: iso(row.created_at) };
}

function mapEvent(row: Row): PortalEvent {
  return {
    id: str(row.id), title: str(row.title), kind: str(row.kind) as PortalEvent["kind"],
    description: str(row.description ?? ""), venue: nstr(row.venue),
    startsAt: iso(row.starts_at), endsAt: niso(row.ends_at),
    status: str(row.approval_status) as PortalEvent["status"], createdBy: nstr(row.created_by),
  };
}

export function createPostgresAdminProjectsRepository(
  executor: SqlExecutor,
): AdminProjectsRepository {
  async function getContentRow(kind: ContentKind, id: string): Promise<Row | null> {
    const cfg = KINDS[kind];
    const rows = await executor.query<Row>(`SELECT ${cfg.selectSql ?? "*"} FROM ${cfg.table} WHERE id = $1`, [id]);
    return rows[0] ?? null;
  }

  async function commentsFor(ids: string[]): Promise<Map<string, SubmissionComment[]>> {
    const map = new Map<string, SubmissionComment[]>();
    if (ids.length === 0) return map;
    const rows = await executor.query<Row>(
      `SELECT * FROM submission_comments WHERE submission_id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY created_at, id`,
      [ids],
    );
    for (const row of rows) {
      const list = map.get(str(row.submission_id)) ?? [];
      list.push(mapComment(row));
      map.set(str(row.submission_id), list);
    }
    return map;
  }

  return {
    source: "database",

    async getUserSummary(userId) {
      const rows = await executor.query<Row>(
        `SELECT u.id, u.role, u.status, COALESCE(s.level, u.level) AS level, u.deleted_at
           FROM users u LEFT JOIN students s ON s.id = u.student_id WHERE u.id = $1`,
        [userId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: str(row.id), role: str(row.role) as AdminAccount["role"],
        status: str(row.status) as AdminAccount["status"],
        level: nstr(row.level) as Level | null, deletedAt: niso(row.deleted_at),
      };
    },

    async listAccounts(query, page) {
      const where: string[] = [];
      const params: unknown[] = [];
      const push = (clause: string, value: unknown) => { params.push(value); where.push(clause.replace("?", `$${params.length}`)); };
      if (!query.includeDeleted) where.push("u.deleted_at IS NULL");
      if (query.role) push("u.role = ?", query.role);
      if (query.status) push("u.status = ?", query.status);
      if (query.level) push("COALESCE(s.level, u.level) = ?", query.level);
      if (query.q) {
        params.push(`%${query.q}%`);
        where.push(`(COALESCE(u.display_name, s.full_name, u.signup_name) ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
      }
      const sql = `${ACCOUNT_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
      const countRows = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM users u LEFT JOIN students s ON s.id = u.student_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`,
        params,
      );
      const rows = await executor.query<Row>(
        `${sql} ORDER BY u.created_at DESC, u.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, page.pageSize, page.offset],
      );
      return paged(rows.map(mapAccount), num(countRows[0]?.total), page);
    },

    async getAccount(id) {
      const rows = await executor.query<Row>(`${ACCOUNT_SELECT} WHERE u.id = $1`, [id]);
      return rows[0] ? mapAccount(rows[0]) : null;
    },

    async countOtherActiveAdmins(excludeId) {
      const rows = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM users
          WHERE role = 'admin' AND status = 'active' AND deleted_at IS NULL AND id <> $1`,
        [excludeId],
      );
      return num(rows[0]?.total);
    },

    async provisionAccount(input, audit) {
      try {
        return await executor.transaction(async (tx) => {
          const rows = await tx.query<Row>(
            `INSERT INTO users (student_id, email, signup_name, display_name, password_hash, status, role, level, provisioned_by)
             VALUES (NULL, $1, $2, $2, $3, 'email_unverified', $4, $5, $6) RETURNING id`,
            [input.email, input.displayName, input.passwordHash, input.role, input.level, input.provisionedBy],
          );
          const id = str(rows[0].id);
          await insertAudit(tx, { ...audit, targetId: id });
          const account = await tx.query<Row>(`${ACCOUNT_SELECT} WHERE u.id = $1`, [id]);
          return mapAccount(account[0]);
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new AdminConflictError("duplicate_email");
        throw error;
      }
    },

    async updateAccount(id, patch, audit) {
      return executor.transaction(async (tx) => {
        const sets: string[] = ["updated_at = NOW()"];
        const params: unknown[] = [id];
        if (patch.role) { params.push(patch.role); sets.push(`role = $${params.length}`); }
        if (patch.status) { params.push(patch.status); sets.push(`status = $${params.length}`); }
        if (patch.deleted !== undefined) sets.push(patch.deleted ? "deleted_at = NOW()" : "deleted_at = NULL");
        const rows = await tx.query<Row>(
          `UPDATE users SET ${sets.join(", ")} WHERE id = $1 RETURNING id`, params,
        );
        if (!rows[0]) throw new AdminConflictError("not_found");
        // Suspending/deleting revokes refresh-token families (Phase 2).
        if (patch.status === "suspended" || patch.deleted) {
          await tx.query(
            `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [id],
          );
        }
        await insertAudit(tx, audit);
        const account = await tx.query<Row>(`${ACCOUNT_SELECT} WHERE u.id = $1`, [id]);
        return mapAccount(account[0]);
      });
    },

    async listContent(kind, query, page) {
      const cfg = KINDS[kind];
      const where: string[] = [query.deletedOnly ? "deleted_at IS NOT NULL" : "deleted_at IS NULL"];
      const params: unknown[] = [];
      const push = (clause: string, value: unknown) => { params.push(value); where.push(clause.replace("?", `$${params.length}`)); };
      if (query.status) push(`${cfg.statusCol} = ?`, query.status);
      if (query.level && cfg.levelCol) push(`${cfg.levelCol} = ?`, query.level);
      if (query.q) {
        params.push(`%${query.q}%`);
        where.push(`(${cfg.searchCols.map((c) => `${c} ILIKE $${params.length}`).join(" OR ")})`);
      }
      const whereSql = `WHERE ${where.join(" AND ")}`;
      const countRows = await executor.query<Row>(`SELECT COUNT(*)::int AS total FROM ${cfg.table} ${whereSql}`, params);
      const order = query.deletedOnly ? "deleted_at DESC, id DESC" : "created_at DESC, id DESC";
      const rows = await executor.query<Row>(
        `SELECT ${cfg.selectSql ?? "*"} FROM ${cfg.table} ${whereSql} ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, page.pageSize, page.offset],
      );
      return paged(rows.map((r) => mapContent(kind, r)), num(countRows[0]?.total), page);
    },

    async getContent(kind, id) {
      const row = await getContentRow(kind, id);
      return row ? mapContent(kind, row) : null;
    },

    async createContent(kind, fields, authorId, audit) {
      const cfg = KINDS[kind];
      return executor.transaction(async (tx) => {
        const cols: string[] = [cfg.createCol ?? cfg.statusCol];
        const params: unknown[] = [cfg.createValue ?? cfg.createStatus];
        for (const [field, col] of Object.entries(cfg.columns)) {
          if (field in fields) { cols.push(col); params.push(fields[field]); }
        }
        if (cfg.authorCol) { cols.push(cfg.authorCol); params.push(authorId); }
        if (kind === "timetable") { cols.push("created_by", "updated_by"); params.push(authorId, authorId); }
        const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
        try {
          const rows = await tx.query<Row>(
            `INSERT INTO ${cfg.table} (${cols.join(", ")}) VALUES (${placeholders}) RETURNING ${cfg.selectSql ?? "*"}`, params,
          );
          await insertAudit(tx, { ...audit, targetId: str(rows[0].id) });
          return mapContent(kind, rows[0]);
        } catch (error) {
          if (isUniqueViolation(error)) throw new AdminConflictError("invalid_transition");
          throw error;
        }
      });
    },

    async updateContent(kind, id, fields, audit) {
      const cfg = KINDS[kind];
      return executor.transaction(async (tx) => {
        const sets: string[] = ["updated_at = NOW()"];
        const params: unknown[] = [id];
        for (const [field, col] of Object.entries(cfg.columns)) {
          if (field in fields) { params.push(fields[field]); sets.push(`${col} = $${params.length}`); }
        }
        const rows = await tx.query<Row>(
          `UPDATE ${cfg.table} SET ${sets.join(", ")} WHERE id = $1 AND deleted_at IS NULL RETURNING ${cfg.selectSql ?? "*"}`, params,
        );
        if (!rows[0]) throw new AdminConflictError("not_found");
        await insertAudit(tx, audit);
        return mapContent(kind, rows[0]);
      });
    },

    async decideContent(kind, id, action, reason, actorId, at, audit) {
      const cfg = KINDS[kind];
      const decision = DECISIONS[action];
      return executor.transaction(async (tx) => {
        // dues_items activate/archive flips is_active (0007); every
        // other kind writes its status column.
        const duesToggle = kind === "dues_items" && (action === "activate" || action === "archive");
        const sets: string[] = duesToggle
          ? ["is_active = $2", "updated_at = NOW()"]
          : [`${cfg.statusCol} = $2`, "updated_at = NOW()"];
        const params: unknown[] = [id, duesToggle ? action === "activate" : decision.to];
        const add = (clause: string, value: unknown) => { params.push(value); sets.push(clause.replace("?", `$${params.length}`)); };
        if (action === "approve" && kind !== "timetable") {
          add("approved_by = ?", actorId); add("approved_at = ?", at.toISOString());
          sets.push("rejected_by = NULL", "rejected_at = NULL", "rejection_reason = NULL");
          if (kind === "announcements") add("published_at = ?", at.toISOString());
        }
        if (action === "approve" && kind === "timetable") {
          add("approved_by = ?", actorId); add("approved_at = ?", at.toISOString());
          add("updated_by = ?", actorId); sets.push("revision = revision + 1");
        }
        if (action === "reject") {
          add("rejected_by = ?", actorId); add("rejected_at = ?", at.toISOString());
          add("rejection_reason = ?", reason);
        }
        if (action === "revert") {
          add("reverted_by = ?", actorId); add("reverted_at = ?", at.toISOString());
          add("updated_by = ?", actorId); sets.push("revision = revision + 1");
        }
        params.push(duesToggle ? action === "archive" : decision.from);
        const rows = await tx.query<Row>(
          duesToggle
            ? `UPDATE ${cfg.table} SET ${sets.join(", ")}
                WHERE id = $1 AND deleted_at IS NULL AND is_active = $${params.length}
                RETURNING ${cfg.selectSql ?? "*"}`
            : `UPDATE ${cfg.table} SET ${sets.join(", ")}
                WHERE id = $1 AND deleted_at IS NULL AND ${cfg.statusCol} = ANY($${params.length}::text[])
                RETURNING ${cfg.selectSql ?? "*"}`,
          params,
        );
        if (!rows[0]) {
          const existing = await getContentRow(kind, id);
          throw new AdminConflictError(existing && !existing.deleted_at ? "not_pending" : "not_found");
        }
        await insertAudit(tx, audit);
        return mapContent(kind, rows[0]);
      });
    },

    async setContentDeleted(kind, id, deleted, audit) {
      const cfg = KINDS[kind];
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `UPDATE ${cfg.table}
              SET deleted_at = ${deleted ? "NOW()" : "NULL"}, updated_at = NOW()
            WHERE id = $1 AND deleted_at IS ${deleted ? "NULL" : "NOT NULL"} RETURNING ${cfg.selectSql ?? "*"}`,
          [id],
        );
        if (!rows[0]) {
          const existing = await getContentRow(kind, id);
          if (!existing) throw new AdminConflictError("not_found");
          throw new AdminConflictError(deleted ? "already_deleted" : "not_deleted");
        }
        await insertAudit(tx, audit);
        return mapContent(kind, rows[0]);
      });
    },

    async listAudit(query, page) {
      const where: string[] = [];
      const params: unknown[] = [];
      const push = (clause: string, value: unknown) => { params.push(value); where.push(clause.replace("?", `$${params.length}`)); };
      if (query.actor) push("actor = ?", query.actor);
      if (query.action) push("action = ?", query.action);
      if (query.targetType) push("target_type = ?", query.targetType);
      if (query.from) push("created_at >= ?", query.from);
      if (query.to) push("created_at <= ?", query.to);
      const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const countRows = await executor.query<Row>(`SELECT COUNT(*)::int AS total FROM audit_log ${whereSql}`, params);
      const rows = await executor.query<Row>(
        `SELECT * FROM audit_log ${whereSql} ORDER BY created_at DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, page.pageSize, page.offset],
      );
      const items: AuditEntry[] = rows.map((row) => ({
        id: str(row.id), at: iso(row.created_at), actor: str(row.actor), action: str(row.action),
        targetType: nstr(row.target_type), targetId: nstr(row.target_id),
        metadata: (typeof row.metadata === "object" && row.metadata !== null ? row.metadata : {}) as AuditEntry["metadata"],
      }));
      return paged(items, num(countRows[0]?.total), page);
    },

    async usage(now): Promise<UsageNumbers> {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const [levels, weekly, courses, showcase, pending] = await Promise.all([
        executor.query<Row>(
          `SELECT COALESCE(s.level, u.level) AS level, COUNT(*)::int AS total
             FROM users u LEFT JOIN students s ON s.id = u.student_id
            WHERE u.deleted_at IS NULL AND u.status = 'active' GROUP BY 1`, [],
        ),
        executor.query<Row>(
          `SELECT COUNT(*)::int AS total FROM users
            WHERE deleted_at IS NULL AND last_active_at >= $1`, [weekAgo],
        ),
        executor.query<Row>(
          `SELECT (SELECT COUNT(*)::int FROM courses WHERE deleted_at IS NULL AND approval_status = 'approved') AS total,
                  (SELECT COUNT(DISTINCT course_id)::int FROM resources
                    WHERE deleted_at IS NULL AND approval_status = 'approved' AND course_id IS NOT NULL) AS with_resources`, [],
        ),
        executor.query<Row>(
          `SELECT COUNT(*)::int AS total FROM projects WHERE deleted_at IS NULL AND approval_status = 'approved'`, [],
        ),
        executor.query<Row>(
          `SELECT (SELECT COUNT(*)::int FROM projects WHERE deleted_at IS NULL AND approval_status = 'pending') AS showcase,
                  (SELECT COUNT(*)::int FROM submissions WHERE deleted_at IS NULL AND status IN ('submitted', 'under_review')) AS submissions,
                  (SELECT COUNT(*)::int FROM events WHERE deleted_at IS NULL AND approval_status = 'pending') AS events`, [],
        ),
      ]);
      const registeredByLevel = Object.fromEntries(LEVELS.map((l) => [l, 0])) as Record<Level, number>;
      let totalRegistered = 0;
      for (const row of levels) {
        totalRegistered += num(row.total);
        if (row.level && (LEVELS as readonly string[]).includes(str(row.level))) {
          registeredByLevel[str(row.level) as Level] = num(row.total);
        }
      }
      return {
        registeredByLevel,
        totalRegistered,
        weeklyActive: num(weekly[0]?.total),
        coursesTotal: num(courses[0]?.total),
        coursesWithResources: num(courses[0]?.with_resources),
        showcaseApproved: num(showcase[0]?.total),
        pendingShowcase: num(pending[0]?.showcase),
        pendingSubmissions: num(pending[0]?.submissions),
        pendingEvents: num(pending[0]?.events),
      };
    },

    async createProject(input, ownerId, audit) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO projects (title, description, stack, builders, repo_url, level, submitted_by, approval_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending') RETURNING *`,
          [input.title, input.description, input.stack, input.builders, input.repoUrl ?? null, input.level, ownerId],
        );
        await insertAudit(tx, { ...audit, targetId: str(rows[0].id) });
        return mapProject(rows[0]);
      });
    },

    async listProjectsByOwner(ownerId, page) {
      const countRows = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM projects WHERE submitted_by = $1 AND deleted_at IS NULL`, [ownerId],
      );
      const rows = await executor.query<Row>(
        `SELECT * FROM projects WHERE submitted_by = $1 AND deleted_at IS NULL
          ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
        [ownerId, page.pageSize, page.offset],
      );
      return paged(rows.map(mapProject), num(countRows[0]?.total), page);
    },

    async createSubmission(input, ownerId, audit) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO submissions (type, title, summary, supervisor_or_company, repo_url, owner_id, level, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'submitted') RETURNING *`,
          [input.type, input.title, input.summary, input.supervisorOrCompany, input.repoUrl ?? null, ownerId, input.level],
        );
        await insertAudit(tx, { ...audit, targetId: str(rows[0].id) });
        return mapSubmission(rows[0]);
      });
    },

    async listSubmissions(scope, filter, page) {
      const where: string[] = ["deleted_at IS NULL"];
      const params: unknown[] = [];
      const push = (clause: string, value: unknown) => { params.push(value); where.push(clause.replace("?", `$${params.length}`)); };
      if ("ownerId" in scope) push("owner_id = ?", scope.ownerId);
      if (filter.status) push("status = ?", filter.status);
      if (filter.type) push("type = ?", filter.type);
      const whereSql = `WHERE ${where.join(" AND ")}`;
      const countRows = await executor.query<Row>(`SELECT COUNT(*)::int AS total FROM submissions ${whereSql}`, params);
      const rows = await executor.query<Row>(
        `SELECT * FROM submissions ${whereSql} ORDER BY created_at DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, page.pageSize, page.offset],
      );
      const comments = await commentsFor(rows.map((r) => str(r.id)));
      return paged(rows.map((r) => mapSubmission(r, comments.get(str(r.id)) ?? [])), num(countRows[0]?.total), page);
    },

    async getSubmission(id) {
      const rows = await executor.query<Row>(
        `SELECT * FROM submissions WHERE id = $1 AND deleted_at IS NULL`, [id],
      );
      if (!rows[0]) return null;
      const comments = await commentsFor([id]);
      return mapSubmission(rows[0], comments.get(id) ?? []);
    },

    async transitionSubmission(id, from, to, reviewerId, patch, at, audit) {
      return executor.transaction(async (tx) => {
        const sets: string[] = ["status = $2", "updated_at = NOW()"];
        const params: unknown[] = [id, to];
        if (reviewerId) {
          params.push(reviewerId); sets.push(`reviewer_id = $${params.length}`);
          params.push(at.toISOString()); sets.push(`reviewed_at = $${params.length}`);
        }
        if (patch.summary !== undefined) {
          params.push(patch.summary); sets.push(`summary = $${params.length}`);
        }
        params.push([...from]);
        const rows = await tx.query<Row>(
          `UPDATE submissions SET ${sets.join(", ")}
            WHERE id = $1 AND deleted_at IS NULL AND status = ANY($${params.length}::text[])
            RETURNING *`,
          params,
        );
        if (!rows[0]) {
          const existing = await tx.query<Row>(`SELECT id FROM submissions WHERE id = $1 AND deleted_at IS NULL`, [id]);
          throw new AdminConflictError(existing[0] ? "invalid_transition" : "not_found");
        }
        await insertAudit(tx, audit);
        const comments = await commentsFor([id]);
        return mapSubmission(rows[0], comments.get(id) ?? []);
      });
    },

    async addSubmissionComment(id, authorId, body, audit) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO submission_comments (submission_id, author_id, body) VALUES ($1, $2, $3) RETURNING *`,
          [id, authorId, body],
        );
        await insertAudit(tx, audit);
        return mapComment(rows[0]);
      });
    },

    async listApprovedEvents(now, page) {
      const countRows = await executor.query<Row>(
        `SELECT COUNT(*)::int AS total FROM events
          WHERE approval_status = 'approved' AND deleted_at IS NULL AND COALESCE(ends_at, starts_at) >= $1`,
        [now.toISOString()],
      );
      const rows = await executor.query<Row>(
        `SELECT * FROM events
          WHERE approval_status = 'approved' AND deleted_at IS NULL AND COALESCE(ends_at, starts_at) >= $1
          ORDER BY starts_at, id LIMIT $2 OFFSET $3`,
        [now.toISOString(), page.pageSize, page.offset],
      );
      return paged(rows.map(mapEvent), num(countRows[0]?.total), page);
    },

    async createEventProposal(input, createdBy, audit) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO events (title, kind, description, venue, starts_at, ends_at, created_by, approval_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending') RETURNING *`,
          [input.title, input.kind, input.description, input.venue ?? null, input.startsAt, input.endsAt ?? null, createdBy],
        );
        await insertAudit(tx, { ...audit, targetId: str(rows[0].id) });
        return mapEvent(rows[0]);
      });
    },
  };
}
