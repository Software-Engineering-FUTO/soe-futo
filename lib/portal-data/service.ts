/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Portal core service (Phase 4 slice A; FR-3/FR-4/FR-5 data layer).
 *
 * Authorization is decided here, server-side, on every operation,
 * from the verified principal plus the stored user record — never
 * from client-supplied role/level/status fields (the HTTP layer
 * rejects those as unknown fields, and the typed inputs here carry
 * no such fields at all). Rules:
 *
 * - Unknown/disabled principal, missing user record, a DB role that
 *   no longer matches the token role, or a non-active DB status:
 *   denied (fail closed).
 * - Students/class reps must have a valid record level; their level
 *   is read from the students row via the repository summary.
 * - Reads default to the own record level (+ all-levels rows); an
 *   explicit level argument widens to that level. Approved content
 *   is department material, so explicit other-level reads and direct
 *   resource downloads by id are allowed for any portal role.
 * - Class reps create/edit timetable DRAFTS for their own record
 *   level only, and can never approve. Admins approve/revert.
 *   Nobody approves their own timetable draft or resource upload.
 * - Resources are created PENDING by class_rep/lecturer/admin only
 *   (students and dues officers cannot); only a different admin may
 *   approve/reject. Downloads are approved-only and fail closed
 *   when storage signing is unavailable.
 * - "Today" is the Africa/Lagos calendar date at request time,
 *   derived here server-side (never from the client).
 * - Every state change carries a sanitized audit event that the
 *   repository appends atomically with the change (see types.ts).
 *   Metadata never contains reg numbers, emails, tokens, signed
 *   URLs, or storage keys.
 *
 * Existence hiding: role-level denials are generic 403s; rows this
 * principal cannot see (other-level drafts, pending/rejected/deleted
 * or nonexistent ids) answer the same generic 404 as missing rows.
 */

import {
  createAuditEvent,
  recordAudit,
  type AuditEvent,
} from "../security/audit.ts";
import { authorize, PORTAL_ROLES, type Principal } from "../security/roles.ts";
import { normalizePage } from "../public-data/pagination.ts";
import { WEEKDAYS, type Weekday } from "../public-data/types.ts";
import {
  DEFAULT_SIGNED_LINK_TTL_SECONDS,
  isValidBucket,
  isValidObjectKey,
} from "./signed-links.ts";
import {
  isLevel,
  PortalConflictError,
  RESOURCE_TYPES,
  type DisplayPreferences,
  type Level,
  type PortalNotice,
  type PortalPaged,
  type PortalProfile,
  type PortalResource,
  type PortalResult,
  type PortalService,
  type PortalServiceDeps,
  type PortalTimetableEntry,
  type ProfileLink,
  type ProfilePatch,
  type ResourceCreateInput,
  type ResourceRecord,
  type ResourceType,
  type SearchQuery,
  type TimetableDraftInput,
  type TimetableDraftPatch,
  type VisibleScope,
} from "./types.ts";

export type * from "./types.ts";

/* ------------------------------------------------------------------ */
/* Africa/Lagos calendar helpers                                       */
/* ------------------------------------------------------------------ */

const LAGOS = "Africa/Lagos";

export function lagosDateString(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LAGOS,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** 1=Monday..5=Friday in Africa/Lagos, or null on weekends. */
export function lagosWeekdayNumber(at: Date): number | null {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: LAGOS,
    weekday: "long",
  }).format(at);
  const index = WEEKDAYS.indexOf(name as Weekday);
  return index === -1 ? null : index + 1;
}

/* ------------------------------------------------------------------ */
/* Generic result helpers                                              */
/* ------------------------------------------------------------------ */

const FORBIDDEN_MESSAGE = "Request could not be verified.";
const NOT_FOUND_MESSAGE = "Not found.";
const UNAUTHENTICATED_MESSAGE = "Your session has expired. Log in again.";

function forbidden<T>(): PortalResult<T> {
  return { ok: false, error: "forbidden", message: FORBIDDEN_MESSAGE };
}
function notFound<T>(): PortalResult<T> {
  return { ok: false, error: "not_found", message: NOT_FOUND_MESSAGE };
}
function unauthenticated<T>(): PortalResult<T> {
  return { ok: false, error: "unauthenticated", message: UNAUTHENTICATED_MESSAGE };
}
function conflict<T>(message: string): PortalResult<T> {
  return { ok: false, error: "conflict", message };
}
function validation<T>(fields: Record<string, string>): PortalResult<T> {
  const first = Object.values(fields)[0] ?? "Check the details and try again.";
  return { ok: false, error: "validation", message: first, fields };
}

function mapConflict(error: unknown): PortalResult<never> | null {
  if (!(error instanceof PortalConflictError)) return null;
  switch (error.kind) {
    case "timetable_slot":
      return conflict<never>("That timetable slot is already taken.");
    case "not_draft":
      return conflict<never>("Only a draft can change that way.");
    case "not_approved":
      return conflict<never>("Only an approved entry can be reverted.");
    case "not_pending":
      return conflict<never>("Only a pending resource can be decided.");
    case "duplicate_key":
      return conflict<never>("That storage key is already in use.");
    case "not_found":
      return notFound<never>();
  }
}

function toResource(record: ResourceRecord): PortalResource {
  return {
    id: record.id,
    courseId: record.courseId,
    level: record.level,
    type: record.type,
    title: record.title,
    description: record.description,
    approvalStatus: record.approvalStatus,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/* ------------------------------------------------------------------ */
/* Pure validation (shared shape rules; HTTP re-checks transport)     */
/* ------------------------------------------------------------------ */

type Fields = Record<string, string>;

const SENSITIVE_PREF_KEY = /pass(word)?|token|secret|code|cookie|auth|email|phone|reg/i;
const PREF_KEY = /^[a-z][a-z0-9_]{0,31}$/;

export function validateProfilePatch(
  raw: unknown,
): { ok: true; patch: ProfilePatch } | { ok: false; fields: Fields } {
  const fields: Fields = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, fields: { _body: "Check the details and try again." } };
  }
  const body = raw as Record<string, unknown>;
  const allowed = ["phone", "bio", "skills", "links", "displayPreferences"];
  if (Object.keys(body).some((k) => !allowed.includes(k))) {
    fields._body = "Unexpected field in request.";
  }
  const patch: ProfilePatch = {};

  if ("phone" in body) {
    const v = body.phone;
    if (v === null) patch.phone = null;
    else if (typeof v !== "string") fields.phone = "Enter a valid phone number.";
    else {
      const phone = v.trim();
      if (phone.length > 32) fields.phone = "Enter a valid phone number.";
      else patch.phone = phone === "" ? null : phone;
    }
  }
  if ("bio" in body) {
    const v = body.bio;
    if (v === null) patch.bio = null;
    else if (typeof v !== "string") fields.bio = "Enter a short bio.";
    else {
      const bio = v.trim();
      if (bio.length > 500) fields.bio = "Bio must be 500 characters or fewer.";
      else patch.bio = bio === "" ? null : bio;
    }
  }
  if ("skills" in body) {
    const v = body.skills;
    if (!Array.isArray(v)) fields.skills = "Skills must be a list.";
    else if (v.length > 30) fields.skills = "At most 30 skills.";
    else {
      const seen = new Set<string>();
      const skills: string[] = [];
      let bad = false;
      for (const item of v) {
        if (typeof item !== "string" || item.trim().length === 0 || item.trim().length > 50) {
          bad = true;
          break;
        }
        const skill = item.trim();
        const key = skill.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          skills.push(skill);
        }
      }
      if (bad) fields.skills = "Each skill must be 1-50 characters.";
      else patch.skills = skills;
    }
  }
  if ("links" in body) {
    const v = body.links;
    if (!Array.isArray(v)) fields.links = "Links must be a list.";
    else if (v.length > 10) fields.links = "At most 10 links.";
    else {
      const links: ProfileLink[] = [];
      let badField: string | null = null;
      for (const item of v) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) {
          badField = "links";
          break;
        }
        const link = item as Record<string, unknown>;
        const keys = Object.keys(link);
        if (keys.length !== 2 || !keys.includes("label") || !keys.includes("url")) {
          badField = "links";
          break;
        }
        const label = typeof link.label === "string" ? link.label.trim() : "";
        const url = typeof link.url === "string" ? link.url.trim() : "";
        if (label.length < 1 || label.length > 80 || url.length < 1 || url.length > 500) {
          badField = "links";
          break;
        }
        let parsed: URL;
        try {
          parsed = new URL(url);
        } catch {
          badField = "links";
          break;
        }
        if (
          (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
          !parsed.hostname ||
          parsed.username ||
          parsed.password
        ) {
          badField = "links";
          break;
        }
        links.push({ label, url });
      }
      if (badField) fields.links = "Each link needs a label and an http(s) web address.";
      else patch.links = links;
    }
  }
  if ("displayPreferences" in body) {
    const v = body.displayPreferences;
    if (typeof v !== "object" || v === null || Array.isArray(v)) {
      fields.displayPreferences = "Display preferences must be a small settings object.";
    } else {
      const entries = Object.entries(v as Record<string, unknown>);
      if (entries.length > 10) {
        fields.displayPreferences = "At most 10 display preferences.";
      } else {
        const prefs: DisplayPreferences = {};
        let bad = false;
        for (const [key, value] of entries) {
          if (!PREF_KEY.test(key) || SENSITIVE_PREF_KEY.test(key)) {
            bad = true;
            break;
          }
          if (typeof value === "string") {
            if (value.length > 100) { bad = true; break; }
            prefs[key] = value;
          } else if (typeof value === "boolean") {
            prefs[key] = value;
          } else if (typeof value === "number" && Number.isFinite(value)) {
            prefs[key] = value;
          } else {
            bad = true;
            break;
          }
        }
        if (bad) fields.displayPreferences = "Display preferences are not valid.";
        else patch.displayPreferences = prefs;
      }
    }
  }

  if (Object.keys(patch).length === 0 && Object.keys(fields).length === 0) {
    fields._body = "Nothing to update.";
  }
  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, patch };
}

const COURSE_CODE_PATTERN = /^[A-Z]{2,4}[0-9]{3}$/;

function normalizeTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const second = m[3] === undefined ? 0 : Number(m[3]);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return `${m[1]}:${m[2]}`;
}

export function validateTimetableFields(
  raw: unknown,
  options: { partial: boolean },
): { ok: true; fields: Partial<TimetableDraftInput> } | { ok: false; fields: Fields } {
  const fields: Fields = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, fields: { _body: "Check the details and try again." } };
  }
  const body = raw as Record<string, unknown>;
  const allowed = ["dayOfWeek", "start", "end", "courseId", "courseCode", "courseTitle", "venue"];
  if (Object.keys(body).some((k) => !allowed.includes(k))) {
    fields._body = "Unexpected field in request.";
  }
  const out: Partial<TimetableDraftInput> = {};
  const present = (k: string) => k in body && body[k] !== undefined;

  if (!options.partial || present("dayOfWeek")) {
    const v = body.dayOfWeek;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 5) {
      fields.dayOfWeek = "Select a weekday, Monday to Friday.";
    } else out.dayOfWeek = v;
  }
  if (!options.partial || present("start")) {
    const t = normalizeTime(body.start);
    if (!t) fields.start = "Enter a start time like 08:00.";
    else out.start = t;
  }
  if (!options.partial || present("end")) {
    const t = normalizeTime(body.end);
    if (!t) fields.end = "Enter an end time like 10:00.";
    else out.end = t;
  }
  if (present("courseId")) {
    const v = body.courseId;
    if (v === null) out.courseId = null;
    else if (!isUuid(v)) fields.courseId = "That course link is not valid.";
    else out.courseId = v;
  } else if (!options.partial) {
    out.courseId = null;
  }
  if (!options.partial || present("courseCode")) {
    const v = typeof body.courseCode === "string"
      ? body.courseCode.trim().toUpperCase().replace(/\s+/g, "")
      : "";
    if (!COURSE_CODE_PATTERN.test(v)) fields.courseCode = "Enter a course code like SEN201.";
    else out.courseCode = v;
  }
  if (!options.partial || present("courseTitle")) {
    const v = typeof body.courseTitle === "string" ? body.courseTitle.trim() : "";
    if (v.length < 1 || v.length > 200) fields.courseTitle = "Enter the course title.";
    else out.courseTitle = v;
  }
  if (!options.partial || present("venue")) {
    const v = typeof body.venue === "string" ? body.venue.trim() : "";
    if (v.length < 1 || v.length > 200) fields.venue = "Enter the venue.";
    else out.venue = v;
  }
  const start = out.start;
  const end = out.end;
  // On partial edits the end>start rule is re-checked against the
  // stored entry by the caller; here it applies when both are given.
  if (start !== undefined && end !== undefined && !(end > start)) {
    fields.end = "End time must be after the start time.";
  }
  if (options.partial && Object.keys(out).length === 0 && Object.keys(fields).length === 0) {
    fields._body = "Nothing to update.";
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, fields: out };
}

const CONTENT_TYPE_PATTERN =
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*(;.*)?$/i;

export function validateResourceCreate(
  raw: unknown,
): { ok: true; input: ResourceCreateInput } | { ok: false; fields: Fields } {
  const fields: Fields = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, fields: { _body: "Check the details and try again." } };
  }
  const body = raw as Record<string, unknown>;
  const allowed = [
    "courseId", "level", "type", "title", "description",
    "bucket", "objectKey", "contentType", "sizeBytes", "checksum",
  ];
  if (Object.keys(body).some((k) => !allowed.includes(k))) {
    fields._body = "Unexpected field in request.";
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 1 || title.length > 200) fields.title = "Enter a resource title.";

  let description = "";
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== "string" || body.description.length > 2000) {
      fields.description = "Description must be 2000 characters or fewer.";
    } else description = body.description.trim();
  }

  if (typeof body.type !== "string" || !(RESOURCE_TYPES as readonly string[]).includes(body.type)) {
    fields.type = "Select a resource type.";
  }
  let level: Level | null = null;
  if (body.level !== undefined && body.level !== null) {
    if (!isLevel(body.level)) fields.level = "Select a valid level.";
    else level = body.level;
  }
  let courseId: string | null = null;
  if (body.courseId !== undefined && body.courseId !== null) {
    if (!isUuid(body.courseId)) fields.courseId = "That course link is not valid.";
    else courseId = body.courseId;
  }
  if (!isValidBucket(body.bucket)) fields.bucket = "That storage bucket is not valid.";
  if (!isValidObjectKey(body.objectKey)) fields.objectKey = "That storage key is not valid.";
  const contentType = typeof body.contentType === "string" ? body.contentType.trim() : "";
  if (contentType.length < 1 || contentType.length > 128 || !CONTENT_TYPE_PATTERN.test(contentType)) {
    fields.contentType = "Enter a valid content type.";
  }
  const sizeBytes = body.sizeBytes;
  if (
    typeof sizeBytes !== "number" ||
    !Number.isInteger(sizeBytes) ||
    sizeBytes < 0 ||
    sizeBytes > 100_000_000
  ) {
    fields.sizeBytes = "Enter a valid file size.";
  }
  let checksum: string | null = null;
  if (body.checksum !== undefined && body.checksum !== null) {
    if (typeof body.checksum !== "string" || !/^[0-9a-fA-F]{64}$/.test(body.checksum)) {
      fields.checksum = "Checksum must be a SHA-256 hex digest.";
    } else checksum = body.checksum.toLowerCase();
  }

  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    input: {
      courseId,
      level,
      type: body.type as ResourceType,
      title,
      description,
      bucket: body.bucket as string,
      objectKey: body.objectKey as string,
      contentType,
      sizeBytes: sizeBytes as number,
      checksum,
    },
  };
}

/** Pure role predicates (exported for the authorization matrix tests). */
export const canCreateTimetableDraft = (role: Principal["role"]) => role === "class_rep";
export const canDecideTimetable = (role: Principal["role"]) => role === "admin";
export const canCreateResource = (role: Principal["role"]) =>
  role === "class_rep" || role === "lecturer" || role === "admin";
export const canDecideResource = (role: Principal["role"]) => role === "admin";

export function visibleScopeFor(
  ownLevel: Level | null,
  requestedLevel?: Level,
): VisibleScope {
  if (requestedLevel !== undefined) return { levels: [requestedLevel] };
  return ownLevel ? { levels: [ownLevel] } : { levels: null };
}

/* ------------------------------------------------------------------ */
/* Service                                                             */
/* ------------------------------------------------------------------ */

export function createPortalService(deps: PortalServiceDeps): PortalService {
  const { repository } = deps;
  const now = deps.now ?? (() => new Date());

  async function auditEvent(
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata: Record<string, unknown> = {},
  ): Promise<AuditEvent> {
    const event = createAuditEvent({
      actor,
      action,
      targetType,
      targetId,
      metadata,
      at: now(),
    });
    return event;
  }

  async function mirrorToSink(event: AuditEvent): Promise<void> {
    if (!deps.auditSink) return;
    await recordAudit(
      deps.auditSink,
      {
        actor: event.actor,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        metadata: event.metadata,
        at: new Date(event.at),
      },
      { bestEffort: true },
    );
  }

  interface Ctx {
    principal: Principal;
    level: Level | null;
  }

  async function resolveContext(
    principal: Principal | null,
  ): Promise<{ ok: true; ctx: Ctx } | { ok: false; result: PortalResult<never> }> {
    const decision = authorize(principal, PORTAL_ROLES);
    if (!decision.allowed) {
      return {
        ok: false,
        result:
          decision.reason === "unauthenticated"
            ? unauthenticated<never>()
            : forbidden<never>(),
      };
    }
    const summary = await repository.getUserSummary(decision.principal.id);
    // Fail closed when the stored account disagrees with the token:
    // suspended or re-roled after issuance must take effect at once.
    if (
      !summary ||
      summary.status !== "active" ||
      summary.role !== decision.principal.role
    ) {
      return { ok: false, result: forbidden<never>() };
    }
    const recordLevel = isLevel(summary.level) ? summary.level : null;
    if (
      (decision.principal.role === "student" ||
        decision.principal.role === "class_rep") &&
      recordLevel === null
    ) {
      return { ok: false, result: forbidden<never>() };
    }
    return {
      ok: true,
      ctx: { principal: decision.principal, level: recordLevel },
    };
  }

  function pageOf(query: { page?: number; pageSize?: number }) {
    try {
      return normalizePage(query);
    } catch {
      return null;
    }
  }

  async function getHome(principal: Principal | null): Promise<PortalResult<import("./types.ts").PortalHome>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    const at = now();
    const date = lagosDateString(at);
    const weekdayNumber = lagosWeekdayNumber(at);
    const scope = visibleScopeFor(ctx.level);
    const notices = await repository.listNoticesForDate(
      scope,
      date,
      ctx.principal.id,
      20,
    );
    let timetable: PortalTimetableEntry[] = [];
    if (weekdayNumber !== null) {
      const page = await repository.listApprovedTimetable(
        scope,
        { dayOfWeek: weekdayNumber },
        { page: 1, pageSize: 50, offset: 0 },
      );
      timetable = page.items;
    }
    return {
      ok: true as const,
      value: {
        date,
        weekday: weekdayNumber === null ? null : WEEKDAYS[weekdayNumber - 1],
        notices,
        timetable,
      },
    };
  }

  async function listNotices(principal: Principal | null, query: { level?: Level; page?: number; pageSize?: number } = {}): Promise<PortalResult<PortalPaged<PortalNotice>>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    if (query.level !== undefined && !isLevel(query.level)) {
      return validation({ level: "Select a valid level." });
    }
    const page = pageOf(query);
    if (!page) return validation({ page: "Check the page details." });
    const scope = visibleScopeFor(resolved.ctx.level, query.level);
    return {
      ok: true as const,
      value: await repository.listNotices(scope, resolved.ctx.principal.id, page),
    };
  }

  async function markNoticeRead(principal: Principal | null, noticeId: string): Promise<PortalResult<{ noticeId: string; read: true; alreadyRead: boolean }>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (!isUuid(noticeId)) return notFound();
    const scope = visibleScopeFor(ctx.level);
    const event = await auditEvent(ctx.principal.id, "portal.notice_read", "notice", noticeId, {
      levelScope: ctx.level ?? "unrestricted",
    });
    let outcome;
    try {
      outcome = await repository.markNoticeRead(scope, ctx.principal.id, noticeId, now(), event);
    } catch (error) {
      const mapped = mapConflict(error);
      if (mapped) return mapped;
      throw error;
    }
    if (outcome === "not_visible") return notFound();
    if (outcome === "inserted") await mirrorToSink(event);
    return {
      ok: true as const,
      value: { noticeId, read: true as const, alreadyRead: outcome === "already" },
    };
  }

  async function getProfile(principal: Principal | null): Promise<PortalResult<PortalProfile>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const profile = await repository.getOwnProfile(resolved.ctx.principal.id);
    if (!profile) return notFound();
    return { ok: true as const, value: profile };
  }

  async function updateProfile(principal: Principal | null, rawPatch: ProfilePatch): Promise<PortalResult<PortalProfile>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const checked = validateProfilePatch(rawPatch);
    if (!checked.ok) return validation(checked.fields);
    const { ctx } = resolved;
    const event = await auditEvent(ctx.principal.id, "portal.profile_updated", "user", ctx.principal.id, {
      fields: Object.keys(checked.patch).sort().join(","),
    });
    const profile = await repository.updateOwnProfile(
      ctx.principal.id,
      checked.patch,
      event,
      now(),
    );
    await mirrorToSink(event);
    return { ok: true as const, value: profile satisfies PortalProfile };
  }

  async function listTimetable(
    principal: Principal | null,
    query: { level?: Level; dayOfWeek?: number; page?: number; pageSize?: number } = {},
  ): Promise<PortalResult<PortalPaged<PortalTimetableEntry>>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    if (query.level !== undefined && !isLevel(query.level)) {
      return validation({ level: "Select a valid level." });
    }
    if (
      query.dayOfWeek !== undefined &&
      (!Number.isInteger(query.dayOfWeek) || query.dayOfWeek < 1 || query.dayOfWeek > 5)
    ) {
      return validation({ dayOfWeek: "Select a weekday, Monday to Friday." });
    }
    const page = pageOf(query);
    if (!page) return validation({ page: "Check the page details." });
    const scope = visibleScopeFor(resolved.ctx.level, query.level);
    return {
      ok: true as const,
      value: await repository.listApprovedTimetable(
        scope,
        query.dayOfWeek === undefined ? {} : { dayOfWeek: query.dayOfWeek },
        page,
      ),
    };
  }

  async function listTimetableDrafts(
    principal: Principal | null,
    query: { level?: Level; page?: number; pageSize?: number } = {},
  ): Promise<PortalResult<PortalPaged<PortalTimetableEntry>>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (query.level !== undefined && !isLevel(query.level)) {
      return validation({ level: "Select a valid level." });
    }
    let level: Level | undefined;
    if (ctx.principal.role === "admin") {
      level = query.level;
    } else if (ctx.principal.role === "class_rep") {
      if (query.level !== undefined && query.level !== ctx.level) return forbidden();
      level = ctx.level ?? undefined;
    } else {
      return forbidden();
    }
    const page = pageOf(query);
    if (!page) return validation({ page: "Check the page details." });
    return {
      ok: true as const,
      value: await repository.listTimetableDrafts(level ? { level } : {}, page),
    };
  }

  async function createTimetableDraft(principal: Principal | null, rawInput: TimetableDraftInput): Promise<PortalResult<PortalTimetableEntry>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (!canCreateTimetableDraft(ctx.principal.role) || ctx.level === null) {
      return forbidden();
    }
    const checked = validateTimetableFields(rawInput, { partial: false });
    if (!checked.ok) return validation(checked.fields);
    const fields = checked.fields as TimetableDraftInput;
    const entryId = crypto.randomUUID();
    const event = await auditEvent(
      ctx.principal.id,
      "portal.timetable_draft_created",
      "timetable_entry",
      entryId,
      { level: ctx.level },
    );
    try {
      const entry = await repository.createTimetableDraft({
        id: entryId,
        level: ctx.level,
        fields,
        createdBy: ctx.principal.id,
        audit: event,
      });
      await mirrorToSink(event);
      return { ok: true as const, value: entry };
    } catch (error) {
      const mapped = mapConflict(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  async function updateTimetableDraft(
    principal: Principal | null,
    entryId: string,
    rawPatch: TimetableDraftPatch,
  ): Promise<PortalResult<PortalTimetableEntry>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (!canCreateTimetableDraft(ctx.principal.role) || ctx.level === null) {
      return forbidden();
    }
    if (!isUuid(entryId)) return notFound();
    const existing = await repository.getTimetableEntry(entryId);
    // Other-level drafts are invisible to this rep: same 404 as missing.
    if (!existing || existing.level !== ctx.level) return notFound();
    if (existing.status !== "draft") {
      return conflict("Only a draft can be edited.");
    }
    const checked = validateTimetableFields(rawPatch, { partial: true });
    if (!checked.ok) return validation(checked.fields);
    const merged: TimetableDraftInput & { level: Level } = {
      level: existing.level,
      dayOfWeek: checked.fields.dayOfWeek ?? existing.dayOfWeek,
      start: checked.fields.start ?? existing.start,
      end: checked.fields.end ?? existing.end,
      courseId: checked.fields.courseId !== undefined ? checked.fields.courseId : existing.courseId,
      courseCode: checked.fields.courseCode ?? existing.courseCode,
      courseTitle: checked.fields.courseTitle ?? existing.courseTitle,
      venue: checked.fields.venue ?? existing.venue,
    };
    if (!(merged.end > merged.start)) {
      return validation({ end: "End time must be after the start time." });
    }
    const event = await auditEvent(
      ctx.principal.id,
      "portal.timetable_draft_updated",
      "timetable_entry",
      entryId,
      { level: existing.level },
    );
    try {
      const entry = await repository.updateTimetableDraft({
        entryId,
        actorId: ctx.principal.id,
        fields: merged,
        audit: event,
      });
      await mirrorToSink(event);
      return { ok: true as const, value: entry };
    } catch (error) {
      const mapped = mapConflict(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  async function approveTimetableEntry(principal: Principal | null, entryId: string): Promise<PortalResult<PortalTimetableEntry>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (!canDecideTimetable(ctx.principal.role)) return forbidden();
    if (!isUuid(entryId)) return notFound();
    const existing = await repository.getTimetableEntry(entryId);
    if (!existing) return notFound();
    if (existing.createdBy === ctx.principal.id) return forbidden();
    if (existing.status !== "draft") return conflict("Only a draft can be approved.");
    const event = await auditEvent(
      ctx.principal.id,
      "portal.timetable_approved",
      "timetable_entry",
      entryId,
      { level: existing.level },
    );
    try {
      const entry = await repository.approveTimetableEntry({
        entryId,
        actorId: ctx.principal.id,
        at: now(),
        audit: event,
      });
      await mirrorToSink(event);
      return { ok: true as const, value: entry };
    } catch (error) {
      const mapped = mapConflict(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  async function revertTimetableEntry(principal: Principal | null, entryId: string): Promise<PortalResult<PortalTimetableEntry>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (!canDecideTimetable(ctx.principal.role)) return forbidden();
    if (!isUuid(entryId)) return notFound();
    const existing = await repository.getTimetableEntry(entryId);
    if (!existing) return notFound();
    if (existing.status !== "approved") {
      return conflict("Only an approved entry can be reverted.");
    }
    const event = await auditEvent(
      ctx.principal.id,
      "portal.timetable_reverted",
      "timetable_entry",
      entryId,
      { level: existing.level },
    );
    try {
      const entry = await repository.revertTimetableEntry({
        entryId,
        actorId: ctx.principal.id,
        at: now(),
        audit: event,
      });
      await mirrorToSink(event);
      return { ok: true as const, value: entry };
    } catch (error) {
      const mapped = mapConflict(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  async function listResources(principal: Principal | null, query: Parameters<PortalService["listResources"]>[1] = {}): Promise<PortalResult<PortalPaged<PortalResource>>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const q = query ?? {};
    if (q.level !== undefined && !isLevel(q.level)) {
      return validation({ level: "Select a valid level." });
    }
    if (q.type !== undefined && !(RESOURCE_TYPES as readonly string[]).includes(q.type)) {
      return validation({ type: "Select a valid resource type." });
    }
    if (q.courseId !== undefined && !isUuid(q.courseId)) {
      return validation({ courseId: "That course link is not valid." });
    }
    const page = pageOf(q);
    if (!page) return validation({ page: "Check the page details." });
    const scope = visibleScopeFor(resolved.ctx.level, q.level);
    const value: PortalPaged<PortalResource> = await repository.listApprovedResources(
      scope,
      { ...q, ...page },
    );
    return { ok: true as const, value };
  }

  async function getResource(principal: Principal | null, resourceId: string): Promise<PortalResult<PortalResource>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    if (!isUuid(resourceId)) return notFound();
    const record = await repository.getApprovedResource(resourceId);
    if (!record) return notFound();
    return { ok: true as const, value: toResource(record) };
  }

  async function createResource(principal: Principal | null, rawInput: ResourceCreateInput): Promise<PortalResult<PortalResource>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (!canCreateResource(ctx.principal.role)) return forbidden();
    const checked = validateResourceCreate(rawInput);
    if (!checked.ok) return validation(checked.fields);
    const input = checked.input;
    let level: Level | null = input.level ?? null;
    if (input.courseId) {
      const courseLevel = await repository.getCourseLevel(input.courseId);
      if (courseLevel === null) {
        return validation({ courseId: "That course link is not valid." });
      }
      if (level !== null && level !== courseLevel) {
        return validation({ level: "Level must match the linked course." });
      }
      level = courseLevel;
    }
    if (ctx.principal.role === "class_rep" && level !== null && level !== ctx.level) {
      return forbidden();
    }
    const resourceId = crypto.randomUUID();
    const event = await auditEvent(
      ctx.principal.id,
      "portal.resource_created",
      "resource",
      resourceId,
      { type: input.type, level: level ?? "all" },
    );
    try {
      const record = await repository.createResourcePending({
        id: resourceId,
        fields: input,
        level,
        uploaderId: ctx.principal.id,
        audit: event,
      });
      await mirrorToSink(event);
      return { ok: true as const, value: toResource(record) };
    } catch (error) {
      const mapped = mapConflict(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  async function decideResource(
    principal: Principal | null,
    resourceId: string,
    decision: "approve" | "reject",
    reason?: string,
  ): Promise<PortalResult<PortalResource>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const { ctx } = resolved;
    if (!canDecideResource(ctx.principal.role)) return forbidden();
    if (!isUuid(resourceId)) return notFound();
    let cleanReason = "";
    if (decision === "reject") {
      cleanReason = typeof reason === "string" ? reason.trim() : "";
      if (cleanReason.length < 1 || cleanReason.length > 500) {
        return validation({ reason: "Enter a rejection reason." });
      }
    }
    const existing = await repository.getResourceRecord(resourceId);
    if (!existing) return notFound();
    // Nobody decides their own upload.
    if (existing.uploaderId === ctx.principal.id) return forbidden();
    if (existing.approvalStatus !== "pending") {
      return conflict("Only a pending resource can be decided.");
    }
    const event = await auditEvent(
      ctx.principal.id,
      decision === "approve" ? "portal.resource_approved" : "portal.resource_rejected",
      "resource",
      resourceId,
      { type: existing.type },
    );
    try {
      const record =
        decision === "approve"
          ? await repository.approveResource({
              resourceId,
              actorId: ctx.principal.id,
              at: now(),
              audit: event,
            })
          : await repository.rejectResource({
              resourceId,
              actorId: ctx.principal.id,
              at: now(),
              reason: cleanReason,
              audit: event,
            });
      await mirrorToSink(event);
      return { ok: true as const, value: toResource(record) };
    } catch (error) {
      const mapped = mapConflict(error);
      if (mapped) return mapped;
      throw error;
    }
  }

  async function getResourceDownloadLink(principal: Principal | null, resourceId: string): Promise<PortalResult<{ resourceId: string; url: string; expiresAt: string }>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    if (!isUuid(resourceId)) return notFound();
    const record = await repository.getApprovedResource(resourceId);
    if (!record) return notFound();
    try {
      const signed = await deps.signedLinks.createSignedUrl({
        bucket: record.bucket,
        objectKey: record.objectKey,
        expiresInSeconds: DEFAULT_SIGNED_LINK_TTL_SECONDS,
      });
      // The URL is returned once to this caller only: never logged,
      // never audited, never stored.
      return {
        ok: true as const,
        value: {
          resourceId: record.id,
          url: signed.url,
          expiresAt: signed.expiresAt.toISOString(),
        },
      };
    } catch {
      return {
        ok: false as const,
        error: "storage_unavailable" as const,
        message: "Downloads are not available yet.",
      };
    }
  }

  async function search(principal: Principal | null, query: SearchQuery): Promise<PortalResult<PortalPaged<import("./types.ts").PortalSearchItem>>> {
    const resolved = await resolveContext(principal);
    if (!resolved.ok) return resolved.result;
    const q = typeof query?.q === "string" ? query.q.trim() : "";
    if (q.length < 1 || q.length > 100 || /[\u0000-\u001f\u007f]/.test(q)) {
      return validation({ q: "Enter a search term up to 100 characters." });
    }
    if (query.level !== undefined && !isLevel(query.level)) {
      return validation({ level: "Select a valid level." });
    }
    const page = pageOf(query);
    if (!page) return validation({ page: "Check the page details." });
    const scope = visibleScopeFor(resolved.ctx.level, query.level);
    return {
      ok: true as const,
      value: await repository.search(scope, q, page),
    };
  }

  return {
    getHome: (p) => getHome(p),
    listNotices: (p, q) => listNotices(p, q ?? {}),
    markNoticeRead: (p, id) => markNoticeRead(p, id),
    getProfile: (p) => getProfile(p),
    updateProfile: (p, patch) => updateProfile(p, patch),
    listTimetable: (p, q) => listTimetable(p, q ?? {}),
    listTimetableDrafts: (p, q) => listTimetableDrafts(p, q ?? {}),
    createTimetableDraft: (p, input) => createTimetableDraft(p, input),
    updateTimetableDraft: (p, id, patch) => updateTimetableDraft(p, id, patch),
    approveTimetableEntry: (p, id) => approveTimetableEntry(p, id),
    revertTimetableEntry: (p, id) => revertTimetableEntry(p, id),
    listResources: (p, q) => listResources(p, q ?? {}),
    getResource: (p, id) => getResource(p, id),
    createResource: (p, input) => createResource(p, input),
    approveResource: (p, id) => decideResource(p, id, "approve"),
    rejectResource: (p, id, reason) => decideResource(p, id, "reject", reason),
    getResourceDownloadLink: (p, id) => getResourceDownloadLink(p, id),
    search: (p, q) => search(p, q),
  };
}
