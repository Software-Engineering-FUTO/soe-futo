/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Admin/moderation + projects/SIWES/events service (Phase 5 FR-9,
 * Phase 6 FR-8).
 *
 * Authorization is decided here, server-side, on every operation, from
 * the verified principal plus the stored user record — a token role
 * that no longer matches the database, a suspended/deleted account, or
 * a missing record is denied (fail closed), exactly like Phase 4.
 *
 * - Phase 5 surfaces are admin-only. Nobody demotes/suspends/deletes
 *   themselves, and the last active admin cannot be demoted, suspended,
 *   or deleted (lockout guard, rechecked against the repository).
 * - Provisioning creates staff/rep/dues-officer/admin accounts outside
 *   student signup, email-unverified with an admin-set temporary
 *   password (hashed). Students only ever arrive via FR-2 signup.
 * - Nobody approves their own moderated content (showcase, events,
 *   announcements, courses, staff) — a second admin decides.
 * - Submissions: owner creates/resubmits/comments; lecturer/admin
 *   (never the owner) reviews submitted -> under_review ->
 *   approved | needs_changes. Approved is terminal.
 * - Every state change carries a sanitized audit event the repository
 *   appends atomically. Metadata never holds emails, passwords, or
 *   document keys.
 */

import { createAuditEvent, type AuditEvent } from "../security/audit.ts";
import {
  authorize,
  isLevel,
  isRole,
  PORTAL_ROLES,
  type Level,
  type Principal,
  type Role,
} from "../security/roles.ts";
import { normalizePage } from "../public-data/pagination.ts";
import {
  APPROVAL_KINDS,
  AdminConflictError,
  isContentKind,
  type AdminAccount,
  type AdminContentItem,
  type AdminProjectsService,
  type AdminProjectsServiceDeps,
  type AdminResult,
  type AuditListQuery,
  type ContentAction,
  type ContentFieldValue,
  type ContentKind,
  type EventProposeInput,
  type PageRequest,
  type Paged,
  type PortalEvent,
  type ProjectSubmitInput,
  type ProvisionAccountInput,
  type ShowcaseProject,
  type StoredUserSummary,
  type Submission,
  type SubmissionCreateInput,
  type SubmissionStatus,
  type UsageNumbers,
} from "./types.ts";

export type * from "./types.ts";

const FORBIDDEN = "Request could not be verified.";
const NOT_FOUND = "Not found.";
const UNAUTHENTICATED = "Your session has expired. Log in again.";

function forbidden<T>(): AdminResult<T> {
  return { ok: false, error: "forbidden", message: FORBIDDEN };
}
function notFound<T>(): AdminResult<T> {
  return { ok: false, error: "not_found", message: NOT_FOUND };
}
function unauthenticated<T>(): AdminResult<T> {
  return { ok: false, error: "unauthenticated", message: UNAUTHENTICATED };
}
function conflict<T>(message: string): AdminResult<T> {
  return { ok: false, error: "conflict", message };
}
function validation<T>(fields: Record<string, string>): AdminResult<T> {
  return {
    ok: false,
    error: "validation",
    message: Object.values(fields)[0] ?? "Check the details and try again.",
    fields,
  };
}

function mapConflict<T>(error: unknown): AdminResult<T> | null {
  if (!(error instanceof AdminConflictError)) return null;
  switch (error.kind) {
    case "not_found":
      return notFound();
    case "duplicate_email":
      return conflict("An account with that email already exists.");
    case "last_admin":
      return conflict("The last active admin cannot be removed.");
    case "invalid_transition":
      return conflict("That change is not allowed from the current state.");
    case "not_pending":
      return conflict("Only a pending item can be decided.");
    case "already_deleted":
      return conflict("That item is already deleted.");
    case "not_deleted":
      return conflict("That item is not deleted.");
  }
}

/* ------------------------------------------------------------------ */
/* Field validation helpers                                            */
/* ------------------------------------------------------------------ */

type Fields = Record<string, string>;

function reqString(
  errors: Fields,
  field: string,
  value: unknown,
  label: string,
  max: number,
  min = 1,
): string {
  if (typeof value !== "string" || value.trim().length < min) {
    errors[field] = `Enter ${label}.`;
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length > max) errors[field] = `${label} is too long.`;
  return trimmed;
}

function optString(
  errors: Fields,
  field: string,
  value: unknown,
  label: string,
  max: number,
): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") {
    errors[field] = `Check ${label}.`;
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > max) errors[field] = `${label} is too long.`;
  return trimmed || null;
}

function httpsUrl(errors: Fields, field: string, value: unknown): string | null {
  const raw = optString(errors, field, value, "the link", 500);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("bad");
    return url.toString();
  } catch {
    errors[field] = "Enter an https link without embedded credentials.";
    return null;
  }
}

function stringList(
  errors: Fields,
  field: string,
  value: unknown,
  label: string,
  maxItems: number,
  maxLen: number,
): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    errors[field] = `Check ${label}.`;
    return [];
  }
  const items = [...new Set(value.map((v) => (v as string).trim()).filter(Boolean))];
  if (items.length > maxItems || items.some((v) => v.length > maxLen)) {
    errors[field] = `${label} has too many or too-long entries.`;
  }
  return items;
}

function isoDate(errors: Fields, field: string, value: unknown, label: string): string {
  const raw = reqString(errors, field, value, label, 64);
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    errors[field] = `Enter a valid ${label}.`;
    return "";
  }
  return date.toISOString();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ------------------------------------------------------------------ */
/* Content field allowlists (per kind, create + update)                */
/* ------------------------------------------------------------------ */

interface FieldSpec {
  kind: "string" | "optString" | "level" | "optLevel" | "int" | "money" | "levels" | "date" | "optDate" | "url" | "enum" | "stringList";
  label: string;
  max?: number;
  min?: number;
  values?: readonly string[];
}

const CONTENT_FIELDS: Record<ContentKind, Record<string, FieldSpec>> = {
  courses: {
    code: { kind: "string", label: "the course code", max: 8 },
    title: { kind: "string", label: "the course title", max: 200 },
    level: { kind: "level", label: "the level" },
    units: { kind: "int", label: "the units", min: 1, max: 12 },
    semester: { kind: "enum", label: "the semester", values: ["harmattan", "rain"] },
    description: { kind: "optString", label: "the description", max: 2000 },
  },
  announcements: {
    title: { kind: "string", label: "the title", max: 200 },
    body: { kind: "string", label: "the announcement body", max: 8000 },
    level: { kind: "optLevel", label: "the level" },
    channel: { kind: "optString", label: "the channel", max: 80 },
  },
  timetable: {
    level: { kind: "level", label: "the level" },
    dayOfWeek: { kind: "int", label: "the day", min: 1, max: 5 },
    start: { kind: "string", label: "the start time", max: 5 },
    end: { kind: "string", label: "the end time", max: 5 },
    courseCode: { kind: "string", label: "the course code", max: 8 },
    courseTitle: { kind: "string", label: "the course title", max: 200 },
    venue: { kind: "string", label: "the venue", max: 160 },
  },
  showcase: {
    title: { kind: "string", label: "the title", max: 200 },
    description: { kind: "string", label: "the description", max: 4000 },
    stack: { kind: "stringList", label: "the stack", max: 12 },
    builders: { kind: "string", label: "the builders", max: 300 },
    repoUrl: { kind: "url", label: "the repo link" },
    level: { kind: "optLevel", label: "the level" },
  },
  events: {
    title: { kind: "string", label: "the title", max: 200 },
    kind: { kind: "enum", label: "the event kind", values: ["hackathon", "seminar", "demo_day", "other"] },
    description: { kind: "optString", label: "the description", max: 2000 },
    venue: { kind: "optString", label: "the venue", max: 200 },
    startsAt: { kind: "date", label: "start date and time" },
    endsAt: { kind: "optDate", label: "end date and time" },
  },
  elections: {
    title: { kind: "string", label: "the title", max: 200 },
    description: { kind: "optString", label: "the description", max: 2000 },
    publishedRules: { kind: "optString", label: "the published rules", max: 4000 },
    opensAt: { kind: "date", label: "opening date and time" },
    closesAt: { kind: "date", label: "closing date and time" },
  },
  dues_items: {
    // Canonical Phase 7 schema (0007, reconciled by 0006): deadline is
    // NOT NULL and applicable_levels must be non-empty, so both are
    // required here instead of failing at the database.
    name: { kind: "string", label: "the dues item name", max: 200 },
    description: { kind: "optString", label: "the description", max: 2000 },
    amountKobo: { kind: "money", label: "the amount" },
    applicableLevels: { kind: "levels", label: "the applicable levels" },
    deadline: { kind: "date", label: "deadline" },
    paymentInstructions: { kind: "optString", label: "the payment instructions", max: 4000 },
  },
  staff: {
    fullName: { kind: "string", label: "the full name", max: 160 },
    roleTitle: { kind: "string", label: "the role title", max: 160 },
    focus: { kind: "optString", label: "the focus", max: 300 },
    email: { kind: "optString", label: "the email", max: 254 },
    office: { kind: "optString", label: "the office", max: 160 },
    consultationHours: { kind: "optString", label: "the consultation hours", max: 200 },
  },
};

const COURSE_CODE_RE = /^[A-Z]{2,4}[0-9]{3}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function validateContentFields(
  kind: ContentKind,
  input: Record<string, unknown>,
  partial: boolean,
): { fields: Record<string, ContentFieldValue>; errors: Fields } {
  const specs = CONTENT_FIELDS[kind];
  const errors: Fields = {};
  const fields: Record<string, ContentFieldValue> = {};
  for (const key of Object.keys(input)) {
    if (!(key in specs)) errors._body = "Unexpected field in request.";
  }
  for (const [key, spec] of Object.entries(specs)) {
    const present = key in input && input[key] !== undefined;
    if (!present) {
      if (!partial && spec.kind !== "optString" && spec.kind !== "optLevel" && spec.kind !== "optDate" && spec.kind !== "url") {
        // enum with a DB default (events.kind) may be omitted on create.
        if (!((kind === "events" && key === "kind") || (kind === "courses" && key === "semester"))) errors[key] = `Enter ${spec.label}.`;
      }
      continue;
    }
    const value = input[key];
    switch (spec.kind) {
      case "string": {
        const v = reqString(errors, key, value, spec.label, spec.max ?? 500);
        if (v) fields[key] = v;
        break;
      }
      case "optString":
        fields[key] = optString(errors, key, value, spec.label, spec.max ?? 500);
        break;
      case "level":
        if (!isLevel(value)) errors[key] = "Choose a level (100L–500L).";
        else fields[key] = value;
        break;
      case "optLevel":
        if (value === null || value === "") fields[key] = null;
        else if (!isLevel(value)) errors[key] = "Choose a level (100L–500L) or all levels.";
        else fields[key] = value;
        break;
      case "int": {
        if (typeof value !== "number" || !Number.isInteger(value) || value < (spec.min ?? 0) || value > (spec.max ?? Number.MAX_SAFE_INTEGER)) {
          errors[key] = `Check ${spec.label}.`;
        } else fields[key] = value;
        break;
      }
      case "money": {
        if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
          errors[key] = "Enter the amount in kobo as a positive whole number.";
        } else fields[key] = value;
        break;
      }
      case "levels": {
        const levels = stringList(errors, key, value, spec.label, 5, 4);
        if (levels.length === 0) errors[key] = "Choose at least one level (100L–500L).";
        else if (levels.some((l) => !isLevel(l))) errors[key] = "Choose levels from 100L–500L.";
        else fields[key] = levels;
        break;
      }
      case "stringList":
        fields[key] = stringList(errors, key, value, spec.label, spec.max ?? 12, 60);
        break;
      case "date": {
        const v = isoDate(errors, key, value, spec.label);
        if (v) fields[key] = v;
        break;
      }
      case "optDate":
        if (value === null || value === "") fields[key] = null;
        else {
          const v = isoDate(errors, key, value, spec.label);
          if (v) fields[key] = v;
        }
        break;
      case "url":
        fields[key] = httpsUrl(errors, key, value);
        break;
      case "enum":
        if (typeof value !== "string" || !(spec.values ?? []).includes(value)) {
          errors[key] = `Check ${spec.label}.`;
        } else fields[key] = value;
        break;
    }
  }
  // Cross-field rules mirroring migration CHECKs, with field messages.
  const code = fields.code ?? fields.courseCode;
  if (typeof code === "string") {
    const upper = code.toUpperCase();
    if (!COURSE_CODE_RE.test(upper)) errors[fields.code ? "code" : "courseCode"] = "Enter a course code like SEN202.";
    else if (fields.code) fields.code = upper;
    else fields.courseCode = upper;
  }
  if (typeof fields.start === "string" && !TIME_RE.test(fields.start)) errors.start = "Enter a start time like 09:00.";
  if (typeof fields.end === "string" && !TIME_RE.test(fields.end)) errors.end = "Enter an end time like 11:00.";
  if (typeof fields.start === "string" && typeof fields.end === "string" && fields.end <= fields.start) {
    errors.end = "End time must be after start time.";
  }
  for (const [a, b] of [["startsAt", "endsAt"], ["opensAt", "closesAt"]] as const) {
    if (typeof fields[a] === "string" && typeof fields[b] === "string" && (fields[b] as string) <= (fields[a] as string)) {
      errors[b] = "End must be after start.";
    }
  }
  if (typeof fields.email === "string" && !EMAIL_RE.test(fields.email)) {
    errors.email = "Enter a valid email address.";
  } else if (typeof fields.email === "string") {
    fields.email = fields.email.toLowerCase();
  }
  return { fields, errors };
}

const ACTIONS_BY_KIND: Record<ContentKind, readonly ContentAction[]> = {
  courses: ["approve", "reject"],
  announcements: ["approve", "reject"],
  showcase: ["approve", "reject"],
  events: ["approve", "reject"],
  staff: ["approve", "reject"],
  timetable: ["approve", "revert"],
  // Canonical Phase 8 schema has no 'closed' status: voting ends at
  // closes_at, then results are published (or the election is voided
  // with a reason) through the dues-voting module.
  elections: ["publish"],
  dues_items: ["activate", "archive"],
};

/* ------------------------------------------------------------------ */
/* Service                                                             */
/* ------------------------------------------------------------------ */

export function createAdminProjectsService(deps: AdminProjectsServiceDeps): AdminProjectsService {
  const repo = deps.repository;
  const now = deps.now ?? (() => new Date());

  async function actor(
    principal: Principal | null,
    roles: readonly Role[],
  ): Promise<{ ok: true; principal: Principal; stored: StoredUserSummary } | { ok: false; result: AdminResult<never> }> {
    if (!principal) return { ok: false, result: unauthenticated() };
    const decision = authorize(principal, roles);
    if (!decision.allowed) {
      return { ok: false, result: decision.reason === "unauthenticated" ? unauthenticated() : forbidden() };
    }
    const stored = await repo.getUserSummary(principal.id);
    if (!stored || stored.deletedAt || stored.status !== "active" || stored.role !== principal.role) {
      return { ok: false, result: forbidden() };
    }
    return { ok: true, principal, stored };
  }

  function audit(principal: Principal, action: string, targetType: string, targetId?: string, metadata?: Record<string, unknown>): AuditEvent {
    return createAuditEvent({ actor: principal.id, action, targetType, targetId, metadata, at: now() });
  }

  async function mirror(event: AuditEvent): Promise<void> {
    if (deps.auditSink) { try { await deps.auditSink.write(event); } catch { /* best-effort mirror */ } }
  }

  async function guardAdmin<T>(
    principal: Principal | null,
    run: (p: Principal) => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> {
    const a = await actor(principal, ["admin"]);
    if (!a.ok) return a.result;
    try {
      return await run(a.principal);
    } catch (error) {
      const mapped = mapConflict<T>(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  async function guardPortal<T>(
    principal: Principal | null,
    run: (p: Principal, stored: StoredUserSummary) => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> {
    const a = await actor(principal, PORTAL_ROLES);
    if (!a.ok) return a.result;
    try {
      return await run(a.principal, a.stored);
    } catch (error) {
      const mapped = mapConflict<T>(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  /** Lockout guard for demote/suspend/delete of an admin account. */
  async function lastAdminGuard<T>(target: AdminAccount): Promise<AdminResult<T> | null> {
    if (target.role !== "admin" || target.status !== "active" || target.deletedAt) return null;
    const others = await repo.countOtherActiveAdmins(target.id);
    return others === 0 ? conflict("The last active admin cannot be removed.") : null;
  }

  return {
    getUsage(principal) {
      return guardAdmin<UsageNumbers>(principal, async () => ({ ok: true, value: await repo.usage(now()) }));
    },

    listAccounts(principal, query = {}) {
      return guardAdmin<Paged<AdminAccount>>(principal, async () => {
        const errors: Fields = {};
        if (query.role !== undefined && !isRole(query.role)) errors.role = "Check the role filter.";
        if (query.level !== undefined && !isLevel(query.level)) errors.level = "Check the level filter.";
        if (Object.keys(errors).length) return validation(errors);
        return { ok: true, value: await repo.listAccounts(query, normalizePage(query)) };
      });
    },

    provisionAccount(principal, input: ProvisionAccountInput) {
      return guardAdmin<AdminAccount>(principal, async (p) => {
        const errors: Fields = {};
        const email = reqString(errors, "email", input?.email, "the email address", 254).toLowerCase();
        if (email && !EMAIL_RE.test(email)) errors.email = "Enter a valid email address.";
        const displayName = reqString(errors, "displayName", input?.displayName, "the full name", 160);
        const role: unknown = input?.role;
        if (!isRole(role) || role === "student") {
          errors.role = "Provisioned accounts are class rep, lecturer, dues officer, or admin. Students sign up themselves.";
        }
        let level: Level | null = null;
        if (role === "class_rep") {
          if (!isLevel(input?.level)) errors.level = "Choose the level this class rep represents.";
          else level = input.level;
        }
        const password = typeof input?.temporaryPassword === "string" ? input.temporaryPassword : "";
        if (password.length < 10 || password.length > 256) {
          errors.temporaryPassword = "Set a temporary password of at least 10 characters.";
        }
        if (Object.keys(errors).length) return validation(errors);
        const event = audit(p, "admin.account_provisioned", "user", undefined, { role: role as Role, level });
        const account = await repo.provisionAccount(
          { email, displayName, role: role as Role, level, passwordHash: await deps.hashPassword(password), provisionedBy: p.id },
          event,
        );
        await mirror(event);
        return { ok: true, value: account };
      });
    },

    changeAccountRole(principal, id, role) {
      return guardAdmin<AdminAccount>(principal, async (p) => {
        if (!isRole(role)) return validation({ role: "Choose a valid role." });
        if (id === p.id) return conflict("You cannot change your own role.");
        const target = await repo.getAccount(id);
        if (!target || target.deletedAt) return notFound();
        if (role !== "admin") {
          const guard = await lastAdminGuard<AdminAccount>(target);
          if (guard) return guard;
        }
        const event = audit(p, "admin.account_role_changed", "user", id, { from: target.role, to: role });
        const account = await repo.updateAccount(id, { role }, event);
        await mirror(event);
        return { ok: true, value: account };
      });
    },

    setAccountStatus(principal, id, status) {
      return guardAdmin<AdminAccount>(principal, async (p) => {
        if (status !== "active" && status !== "suspended") return validation({ status: "Check the status." });
        if (id === p.id) return conflict("You cannot suspend your own account.");
        const target = await repo.getAccount(id);
        if (!target || target.deletedAt) return notFound();
        if (status === "suspended") {
          const guard = await lastAdminGuard<AdminAccount>(target);
          if (guard) return guard;
        }
        const event = audit(p, status === "suspended" ? "admin.account_suspended" : "admin.account_reactivated", "user", id);
        const account = await repo.updateAccount(id, { status }, event);
        await mirror(event);
        return { ok: true, value: account };
      });
    },

    setAccountDeleted(principal, id, deleted) {
      return guardAdmin<AdminAccount>(principal, async (p) => {
        if (deleted && id === p.id) return conflict("You cannot delete your own account.");
        const target = await repo.getAccount(id);
        if (!target) return notFound();
        if (deleted && target.deletedAt) return conflict("That account is already deleted.");
        if (!deleted && !target.deletedAt) return conflict("That account is not deleted.");
        if (deleted) {
          const guard = await lastAdminGuard<AdminAccount>(target);
          if (guard) return guard;
        }
        const event = audit(p, deleted ? "admin.account_deleted" : "admin.account_restored", "user", id);
        const account = await repo.updateAccount(id, { deleted }, event);
        await mirror(event);
        return { ok: true, value: account };
      });
    },

    listContent(principal, kind, query = {}) {
      return guardAdmin<Paged<AdminContentItem>>(principal, async () => {
        if (!isContentKind(kind)) return validation({ kind: "Check the content type." });
        return { ok: true, value: await repo.listContent(kind, query, normalizePage(query)) };
      });
    },

    createContent(principal, kind, fields) {
      return guardAdmin<AdminContentItem>(principal, async (p) => {
        if (!isContentKind(kind)) return validation({ kind: "Check the content type." });
        const { fields: clean, errors } = validateContentFields(kind, fields ?? {}, false);
        if (Object.keys(errors).length) return validation(errors);
        const event = audit(p, "content.created", kind, undefined, { via: "admin" });
        const item = await repo.createContent(kind, clean, p.id, event);
        await mirror(event);
        return { ok: true, value: item };
      });
    },

    updateContent(principal, kind, id, fields) {
      return guardAdmin<AdminContentItem>(principal, async (p) => {
        if (!isContentKind(kind)) return validation({ kind: "Check the content type." });
        const existing = await repo.getContent(kind, id);
        if (!existing || existing.deletedAt) return notFound();
        const { fields: clean, errors } = validateContentFields(kind, fields ?? {}, true);
        if (Object.keys(errors).length) return validation(errors);
        if (Object.keys(clean).length === 0) return validation({ _body: "Nothing to update." });
        const event = audit(p, "content.updated", kind, id);
        const item = await repo.updateContent(kind, id, clean, event);
        await mirror(event);
        return { ok: true, value: item };
      });
    },

    decideContent(principal, kind, id, action, reason) {
      return guardAdmin<AdminContentItem>(principal, async (p) => {
        if (!isContentKind(kind)) return validation({ kind: "Check the content type." });
        if (!ACTIONS_BY_KIND[kind].includes(action)) {
          return validation({ action: "That action does not apply to this content type." });
        }
        const existing = await repo.getContent(kind, id);
        if (!existing || existing.deletedAt) return notFound();
        const errors: Fields = {};
        const cleanReason = action === "reject" ? reqString(errors, "reason", reason ?? "", "a rejection reason", 500) : null;
        if (Object.keys(errors).length) return validation(errors);
        if (action === "approve" && APPROVAL_KINDS.includes(kind) && existing.authorId === p.id) {
          return conflict("You cannot approve your own submission. Another admin must decide.");
        }
        const event = audit(p, `content.${action === "approve" ? "approved" : action === "reject" ? "rejected" : action}`, kind, id);
        const item = await repo.decideContent(kind, id, action, cleanReason, p.id, now(), event);
        await mirror(event);
        return { ok: true, value: item };
      });
    },

    setContentDeleted(principal, kind, id, deleted) {
      return guardAdmin<AdminContentItem>(principal, async (p) => {
        if (!isContentKind(kind)) return validation({ kind: "Check the content type." });
        const event = audit(p, deleted ? "content.deleted" : "content.restored", kind, id);
        const item = await repo.setContentDeleted(kind, id, deleted, event);
        await mirror(event);
        return { ok: true, value: item };
      });
    },

    listAudit(principal, query: AuditListQuery = {}) {
      return guardAdmin(principal, async () => {
        const errors: Fields = {};
        for (const key of ["from", "to"] as const) {
          if (query[key] && Number.isNaN(new Date(query[key] as string).getTime())) {
            errors[key] = "Enter a valid date.";
          }
        }
        if (Object.keys(errors).length) return validation(errors);
        return { ok: true, value: await repo.listAudit(query, normalizePage(query)) };
      });
    },

    /* ---------------- Phase 6 ---------------- */

    submitProject(principal, input: ProjectSubmitInput) {
      return guardPortal<ShowcaseProject>(principal, async (p, stored) => {
        const errors: Fields = {};
        const title = reqString(errors, "title", input?.title, "the project title", 200);
        const description = reqString(errors, "description", input?.description, "the description", 4000);
        const builders = reqString(errors, "builders", input?.builders, "the builders", 300);
        const stack = stringList(errors, "stack", input?.stack ?? [], "the stack", 12, 60);
        const repoUrl = httpsUrl(errors, "repoUrl", input?.repoUrl ?? null);
        if (Object.keys(errors).length) return validation(errors);
        const event = audit(p, "project.submitted", "showcase");
        const project = await repo.createProject(
          { title, description, builders, stack, repoUrl, level: stored.level },
          p.id,
          event,
        );
        await mirror(event);
        return { ok: true, value: project };
      });
    },

    listMyProjects(principal, query: PageRequest = {}) {
      return guardPortal(principal, async (p) => ({
        ok: true,
        value: await repo.listProjectsByOwner(p.id, normalizePage(query)),
      }));
    },

    createSubmission(principal, input: SubmissionCreateInput) {
      return guardPortal<Submission>(principal, async (p, stored) => {
        const errors: Fields = {};
        if (input?.type !== "siwes" && input?.type !== "fyp") errors.type = "Choose SIWES or final-year project.";
        const title = reqString(errors, "title", input?.title, "the submission title", 200);
        const summary = optString(errors, "summary", input?.summary ?? "", "the summary", 4000) ?? "";
        const supervisorOrCompany = reqString(
          errors, "supervisorOrCompany", input?.supervisorOrCompany,
          input?.type === "fyp" ? "the supervisor" : "the host company or organisation", 200,
        );
        const repoUrl = httpsUrl(errors, "repoUrl", input?.repoUrl ?? null);
        if (Object.keys(errors).length) return validation(errors);
        const event = audit(p, "submission.created", "submission", undefined, { type: input.type });
        const submission = await repo.createSubmission(
          { type: input.type, title, summary, supervisorOrCompany, repoUrl, level: stored.level },
          p.id,
          event,
        );
        await mirror(event);
        return { ok: true, value: submission };
      });
    },

    listSubmissions(principal, query = {}) {
      return guardPortal<Paged<Submission>>(principal, async (p, stored) => {
        const filter = { status: query.status, type: query.type };
        if (query.queue) {
          if (stored.role !== "lecturer" && stored.role !== "admin") return forbidden();
          return { ok: true, value: await repo.listSubmissions({ reviewer: true }, filter, normalizePage(query)) };
        }
        return { ok: true, value: await repo.listSubmissions({ ownerId: p.id }, filter, normalizePage(query)) };
      });
    },

    getSubmission(principal, id) {
      return guardPortal<Submission>(principal, async (p, stored) => {
        const submission = await repo.getSubmission(id);
        if (!submission) return notFound();
        const isOwner = submission.ownerId === p.id;
        const isReviewer = stored.role === "lecturer" || stored.role === "admin";
        // Existence hiding: other students get the same 404 as missing.
        if (!isOwner && !isReviewer) return notFound();
        return { ok: true, value: submission };
      });
    },

    commentOnSubmission(principal, id, body) {
      return guardPortal(principal, async (p, stored) => {
        const errors: Fields = {};
        const clean = reqString(errors, "body", body, "a comment", 2000);
        if (Object.keys(errors).length) return validation(errors);
        const submission = await repo.getSubmission(id);
        if (!submission) return notFound();
        const isOwner = submission.ownerId === p.id;
        const isReviewer = stored.role === "lecturer" || stored.role === "admin";
        if (!isOwner && !isReviewer) return notFound();
        const event = audit(p, "submission.commented", "submission", id);
        const comment = await repo.addSubmissionComment(id, p.id, clean, event);
        await mirror(event);
        return { ok: true, value: comment };
      });
    },

    reviewSubmission(principal, id, action, comment) {
      return guardPortal<Submission>(principal, async (p, stored) => {
        if (stored.role !== "lecturer" && stored.role !== "admin") return forbidden();
        const submission = await repo.getSubmission(id);
        if (!submission) return notFound();
        if (submission.ownerId === p.id) return conflict("You cannot review your own submission.");
        const transitions: Record<string, { from: SubmissionStatus[]; to: SubmissionStatus }> = {
          start_review: { from: ["submitted"], to: "under_review" },
          approve: { from: ["under_review"], to: "approved" },
          needs_changes: { from: ["under_review", "submitted"], to: "needs_changes" },
        };
        const t = transitions[action];
        if (!t) return validation({ action: "Check the review action." });
        const errors: Fields = {};
        const cleanComment =
          action === "needs_changes"
            ? reqString(errors, "comment", comment ?? "", "feedback for the student", 2000)
            : optString(errors, "comment", comment ?? null, "the comment", 2000);
        if (Object.keys(errors).length) return validation(errors);
        const event = audit(p, `submission.${t.to}`, "submission", id, { from: submission.status });
        const updated = await repo.transitionSubmission(id, t.from, t.to, p.id, {}, now(), event);
        if (cleanComment) {
          await repo.addSubmissionComment(id, p.id, cleanComment, audit(p, "submission.commented", "submission", id));
        }
        await mirror(event);
        return { ok: true, value: { ...updated, comments: (await repo.getSubmission(id))?.comments ?? updated.comments } };
      });
    },

    resubmitSubmission(principal, id, summary) {
      return guardPortal<Submission>(principal, async (p) => {
        const submission = await repo.getSubmission(id);
        if (!submission || submission.ownerId !== p.id) return notFound();
        const errors: Fields = {};
        const cleanSummary = summary === undefined ? undefined : (optString(errors, "summary", summary, "the summary", 4000) ?? "");
        if (Object.keys(errors).length) return validation(errors);
        const event = audit(p, "submission.resubmitted", "submission", id);
        const updated = await repo.transitionSubmission(
          id, ["needs_changes"], "submitted", null,
          cleanSummary === undefined ? {} : { summary: cleanSummary }, now(), event,
        );
        await mirror(event);
        return { ok: true, value: updated };
      });
    },

    listEvents(principal, query: PageRequest = {}) {
      return guardPortal<Paged<PortalEvent>>(principal, async () => ({
        ok: true,
        value: await repo.listApprovedEvents(now(), normalizePage(query)),
      }));
    },

    proposeEvent(principal, input: EventProposeInput) {
      return guardPortal<PortalEvent>(principal, async (p, stored) => {
        if (stored.role === "student" || stored.role === "dues_officer") {
          return forbidden();
        }
        const { fields, errors } = validateContentFields("events", { ...(input ?? {}) }, false);
        if (Object.keys(errors).length) return validation(errors);
        const event = audit(p, "event.proposed", "events");
        const created = await repo.createEventProposal(
          {
            title: fields.title as string,
            kind: (fields.kind as EventProposeInput["kind"]) ?? "other",
            description: (fields.description as string | null) ?? "",
            venue: fields.venue as string | null,
            startsAt: fields.startsAt as string,
            endsAt: fields.endsAt as string | null,
          },
          p.id,
          event,
        );
        await mirror(event);
        return { ok: true, value: created };
      });
    },
  };
}
