/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Portal data contracts (Phase 4 slice A / FR-3, FR-4, FR-5 data layer).
 *
 * Provenance: `source: "database"` is the only source. The portal has
 * NO demo/sample fallback (factory.ts fails closed), so every value
 * here is official department content or an honest unavailable.
 *
 * Visibility and scoping decisions (enforced in service.ts, repeated
 * in SQL predicates in postgres-repository.ts):
 * - Approved + not soft-deleted only. Pending/rejected/draft/reverted
 *   rows never appear in reads; they are reachable only through the
 *   role-gated workflow operations below.
 * - Level scoping is a default-relevance filter, not a confidentiality
 *   boundary: approved content is department-wide material. Reads
 *   default to the principal's own record level (+ all-levels rows);
 *   an explicit other level is allowed when requested. Direct access
 *   by id (resource download) follows the same rule.
 * - Level and role always come from the verified principal and the
 *   linked students record — never from client fields. HTTP inputs
 *   carrying `role`, `level` (for writes), `status`, or actor ids are
 *   rejected as unknown fields.
 * - Resource DTOs handed to clients never carry bucket or object_key;
 *   those stay in the internal record used only for signed downloads.
 * - Audit metadata must never contain reg numbers, emails, tokens,
 *   signed URLs, or private keys (the audit primitive also redacts
 *   sensitive-looking keys; callers simply do not pass them).
 */

import type { AuditEvent } from "../security/audit.ts";
import type { Principal } from "../security/roles.ts";
import type { Level, Weekday } from "../public-data/types.ts";

export type { Level, Weekday, Principal };

export const LEVELS: readonly Level[] = ["100L", "200L", "300L", "400L", "500L"];

export function isLevel(value: unknown): value is Level {
  return typeof value === "string" && (LEVELS as readonly string[]).includes(value);
}

export interface PageRequest {
  page?: number;
  pageSize?: number;
}

export interface PortalPaged<T> {
  source: "database";
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/* ------------------------------------------------------------------ */
/* Notices                                                             */
/* ------------------------------------------------------------------ */

export interface PortalNotice {
  id: string;
  /** Null = all levels. */
  level: Level | null;
  title: string;
  body: string;
  channel: string;
  publishedAt: string;
  read: boolean;
}

export interface NoticeListQuery extends PageRequest {
  /** Explicit level (own or other); omit for the own-level default. */
  level?: Level;
}

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

export interface ProfileLink {
  label: string;
  url: string;
}

/**
 * Minimal display preferences: caller-defined keys matching
 * /^[a-z][a-z0-9_]{0,31}$/ (never email/reg/token-shaped), values are
 * short strings, finite numbers, or booleans. At most 10 keys.
 */
export type DisplayPreferences = Record<string, string | number | boolean>;

export interface PortalProfile {
  userId: string;
  /** From the linked students record; never client-editable. */
  displayName: string;
  /** From the linked students record; never client-editable. */
  level: Level | null;
  /** Own account contact fields (users row); phone is editable here. */
  email: string;
  phone: string | null;
  bio: string | null;
  skills: string[];
  links: ProfileLink[];
  displayPreferences: DisplayPreferences;
}

/** Validated patch; absent fields are unchanged, present fields replace. */
export interface ProfilePatch {
  phone?: string | null;
  bio?: string | null;
  skills?: string[];
  links?: ProfileLink[];
  displayPreferences?: DisplayPreferences;
}

/* ------------------------------------------------------------------ */
/* Timetable                                                           */
/* ------------------------------------------------------------------ */

export type TimetableStatus = "draft" | "approved" | "reverted";

export interface PortalTimetableEntry {
  id: string;
  level: Level;
  dayOfWeek: number;
  day: Weekday;
  /** "HH:MM" 24-hour wall time as stored. */
  start: string;
  end: string;
  courseId: string | null;
  courseCode: string;
  courseTitle: string;
  venue: string;
  status: TimetableStatus;
  revision: number;
  createdBy: string | null;
  updatedBy: string | null;
  revertedBy: string | null;
  revertedAt: string | null;
}

/** Draft create input. Level is resolved server-side, never supplied. */
export interface TimetableDraftInput {
  dayOfWeek: number;
  start: string;
  end: string;
  courseId?: string | null;
  courseCode: string;
  courseTitle: string;
  venue: string;
}

/** Partial draft edit; absent fields are unchanged. */
export type TimetableDraftPatch = Partial<TimetableDraftInput>;

/* ------------------------------------------------------------------ */
/* Resources                                                           */
/* ------------------------------------------------------------------ */

export type ResourceType = "handout" | "note" | "reading_list" | "past_question";
export const RESOURCE_TYPES: readonly ResourceType[] = [
  "handout",
  "note",
  "reading_list",
  "past_question",
];
export type ResourceApprovalStatus = "pending" | "approved" | "rejected";

/** Client-safe resource metadata: no bucket, no object_key, no uploader. */
export interface PortalResource {
  id: string;
  courseId: string | null;
  level: Level | null;
  type: ResourceType;
  title: string;
  description: string;
  approvalStatus: ResourceApprovalStatus;
  createdAt: string;
  updatedAt: string;
}

/** Internal record: bucket/object_key exist only for signed downloads. */
export interface ResourceRecord extends PortalResource {
  bucket: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  checksum: string | null;
  uploaderId: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
}

export interface ResourceListQuery extends PageRequest {
  courseId?: string;
  level?: Level;
  type?: ResourceType;
}

export interface ResourceCreateInput {
  courseId?: string | null;
  level?: Level | null;
  type: ResourceType;
  title: string;
  description?: string;
  bucket: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  checksum?: string | null;
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export type SearchKind = "course" | "notice" | "resource";

export interface PortalSearchItem {
  kind: SearchKind;
  id: string;
  title: string;
  level: Level | null;
  courseCode: string | null;
  resourceType: ResourceType | null;
  /** Short plain-text excerpt of the matched body, or "". */
  snippet: string;
}

export interface SearchQuery extends PageRequest {
  q: string;
  level?: Level;
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

export interface PortalHome {
  /** Africa/Lagos calendar date (yyyy-mm-dd) at request time. */
  date: string;
  /** Monday..Friday name, or null on weekends (no timetable days). */
  weekday: Weekday | null;
  /** Approved notices published today (Lagos), own + all-levels. */
  notices: PortalNotice[];
  /** Approved timetable for today, own level; empty on weekends. */
  timetable: PortalTimetableEntry[];
}

/* ------------------------------------------------------------------ */
/* Repository (storage contract; postgres adapter + test fakes)        */
/* ------------------------------------------------------------------ */

/**
 * The principal's account as stored: identity fields come from the
 * users row joined to its linked students record. `level` is the
 * record level (null only when no valid students row backs the user).
 */
export interface PortalUserSummary {
  id: string;
  email: string;
  phone: string | null;
  displayName: string;
  level: Level | null;
  role: Principal["role"];
  status: string;
}

export interface VisibleScope {
  /**
   * Levels the caller may see, or null for unrestricted (staff/admin
   * reads with no record level). Notices/resources with level NULL
   * (all-levels) are included whenever this non-null scope is used.
   */
  levels: Level[] | null;
}

export interface TimetableSnapshot {
  level: Level;
  dayOfWeek: number;
  start: string;
  end: string;
  courseId: string | null;
  courseCode: string;
  courseTitle: string;
  venue: string;
  status: TimetableStatus;
  revision: number;
}

export class PortalConflictError extends Error {
  readonly kind:
    | "timetable_slot"
    | "not_draft"
    | "not_approved"
    | "not_pending"
    | "duplicate_key"
    | "not_found";
  constructor(
    kind: PortalConflictError["kind"],
    message: string,
  ) {
    super(message);
    this.name = "PortalConflictError";
    this.kind = kind;
  }
}

/**
 * Storage contract. Every mutating method takes the sanitized audit
 * event to append and must write it atomically with the state change
 * (single transaction in the Postgres adapter; all-or-nothing in
 * fakes): either the change, its revision row (timetable), and its
 * audit row all land, or none do. Conditional transitions must check
 * their precondition inside that same transaction so competing
 * writers cannot both win; slot conflicts surface as
 * PortalConflictError("timetable_slot") with no partial state.
 */
export interface PortalRepository {
  readonly source: "database";

  getUserSummary(userId: string): Promise<PortalUserSummary | null>;

  getOwnProfile(userId: string): Promise<PortalProfile | null>;
  /** Updates users.phone (when present) + upserts user_profiles, atomically. */
  updateOwnProfile(
    userId: string,
    patch: ProfilePatch,
    audit: AuditEvent,
    at: Date,
  ): Promise<PortalProfile>;

  listNoticesForDate(
    scope: VisibleScope,
    dateISO: string,
    userId: string,
    limit: number,
  ): Promise<PortalNotice[]>;
  listNotices(
    scope: VisibleScope,
    userId: string,
    page: { page: number; pageSize: number; offset: number },
  ): Promise<PortalPaged<PortalNotice>>;
  /** Notice visible to this user under `scope`, or null (no existence leak). */
  findVisibleNotice(
    scope: VisibleScope,
    userId: string,
    noticeId: string,
  ): Promise<PortalNotice | null>;
  /** Idempotent. Returns false when the notice is not visible. */
  markNoticeRead(
    scope: VisibleScope,
    userId: string,
    noticeId: string,
    readAt: Date,
    audit: AuditEvent,
  ): Promise<"inserted" | "already" | "not_visible">;

  listApprovedTimetable(
    scope: VisibleScope,
    filter: { dayOfWeek?: number },
    page: { page: number; pageSize: number; offset: number },
  ): Promise<PortalPaged<PortalTimetableEntry>>;
  listTimetableDrafts(
    filter: { level?: Level },
    page: { page: number; pageSize: number; offset: number },
  ): Promise<PortalPaged<PortalTimetableEntry>>;
  getTimetableEntry(entryId: string): Promise<PortalTimetableEntry | null>;
  /** Course level for a resources.course_id, or null when unknown/deleted. */
  getCourseLevel(courseId: string): Promise<Level | null>;

  createTimetableDraft(input: {
    id: string;
    level: Level;
    fields: TimetableDraftInput;
    createdBy: string;
    audit: AuditEvent;
  }): Promise<PortalTimetableEntry>;
  updateTimetableDraft(input: {
    entryId: string;
    actorId: string;
    /** Merged fields, computed by the service from the stored draft. */
    fields: TimetableDraftInput & { level: Level };
    audit: AuditEvent;
  }): Promise<PortalTimetableEntry>;
  approveTimetableEntry(input: {
    entryId: string;
    actorId: string;
    at: Date;
    audit: AuditEvent;
  }): Promise<PortalTimetableEntry>;
  revertTimetableEntry(input: {
    entryId: string;
    actorId: string;
    at: Date;
    audit: AuditEvent;
  }): Promise<PortalTimetableEntry>;

  listApprovedResources(
    scope: VisibleScope,
    query: ResourceListQuery & { page: number; pageSize: number; offset: number },
  ): Promise<PortalPaged<PortalResource>>;
  /** Internal record (incl. storage key) for signing; approved only. */
  getApprovedResource(resourceId: string): Promise<ResourceRecord | null>;
  /** Internal record in any approval state (not deleted); workflow only. */
  getResourceRecord(resourceId: string): Promise<ResourceRecord | null>;
  createResourcePending(input: {
    id: string;
    fields: ResourceCreateInput;
    /** Resolved by the service (input level or course level). */
    level: Level | null;
    uploaderId: string;
    audit: AuditEvent;
  }): Promise<ResourceRecord>;
  approveResource(input: {
    resourceId: string;
    actorId: string;
    at: Date;
    audit: AuditEvent;
  }): Promise<ResourceRecord>;
  rejectResource(input: {
    resourceId: string;
    actorId: string;
    at: Date;
    reason: string;
    audit: AuditEvent;
  }): Promise<ResourceRecord>;

  search(
    scope: VisibleScope,
    q: string,
    page: { page: number; pageSize: number; offset: number },
  ): Promise<PortalPaged<PortalSearchItem>>;

  /** Append one audit event (audit_log). Never update or delete. */
  insertAudit(event: AuditEvent): Promise<void>;
}

/* ------------------------------------------------------------------ */
/* Service results                                                     */
/* ------------------------------------------------------------------ */

export type PortalErrorKind =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation"
  | "storage_unavailable";

export type PortalResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: PortalErrorKind;
      message: string;
      fields?: Record<string, string>;
    };

export interface PortalServiceDeps {
  repository: PortalRepository;
  /** Signed-link signer from signed-links.ts (fail-closed by default). */
  signedLinks: import("./signed-links.ts").SignedLinkSigner;
  /**
   * Optional observer sink. Mutations already append their audit event
   * atomically through the repository (the database sink); when a
   * custom sink is supplied the service also mirrors each event to it
   * best-effort (tests use this). Production wiring omits it.
   */
  auditSink?: import("../security/audit.ts").AuditSink;
  now?: () => Date;
}

export interface PortalService {
  getHome(principal: Principal | null): Promise<PortalResult<PortalHome>>;
  listNotices(
    principal: Principal | null,
    query?: NoticeListQuery,
  ): Promise<PortalResult<PortalPaged<PortalNotice>>>;
  markNoticeRead(
    principal: Principal | null,
    noticeId: string,
  ): Promise<PortalResult<{ noticeId: string; read: true; alreadyRead: boolean }>>;

  getProfile(principal: Principal | null): Promise<PortalResult<PortalProfile>>;
  updateProfile(
    principal: Principal | null,
    patch: ProfilePatch,
  ): Promise<PortalResult<PortalProfile>>;

  listTimetable(
    principal: Principal | null,
    query?: { level?: Level; dayOfWeek?: number } & PageRequest,
  ): Promise<PortalResult<PortalPaged<PortalTimetableEntry>>>;
  listTimetableDrafts(
    principal: Principal | null,
    query?: { level?: Level } & PageRequest,
  ): Promise<PortalResult<PortalPaged<PortalTimetableEntry>>>;
  createTimetableDraft(
    principal: Principal | null,
    input: TimetableDraftInput,
  ): Promise<PortalResult<PortalTimetableEntry>>;
  updateTimetableDraft(
    principal: Principal | null,
    entryId: string,
    patch: TimetableDraftPatch,
  ): Promise<PortalResult<PortalTimetableEntry>>;
  approveTimetableEntry(
    principal: Principal | null,
    entryId: string,
  ): Promise<PortalResult<PortalTimetableEntry>>;
  revertTimetableEntry(
    principal: Principal | null,
    entryId: string,
  ): Promise<PortalResult<PortalTimetableEntry>>;

  listResources(
    principal: Principal | null,
    query?: ResourceListQuery,
  ): Promise<PortalResult<PortalPaged<PortalResource>>>;
  getResource(
    principal: Principal | null,
    resourceId: string,
  ): Promise<PortalResult<PortalResource>>;
  createResource(
    principal: Principal | null,
    input: ResourceCreateInput,
  ): Promise<PortalResult<PortalResource>>;
  approveResource(
    principal: Principal | null,
    resourceId: string,
  ): Promise<PortalResult<PortalResource>>;
  rejectResource(
    principal: Principal | null,
    resourceId: string,
    reason: string,
  ): Promise<PortalResult<PortalResource>>;
  getResourceDownloadLink(
    principal: Principal | null,
    resourceId: string,
  ): Promise<
    PortalResult<{ resourceId: string; url: string; expiresAt: string }>
  >;

  search(
    principal: Principal | null,
    query: SearchQuery,
  ): Promise<PortalResult<PortalPaged<PortalSearchItem>>>;
}
