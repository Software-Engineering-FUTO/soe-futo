/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Admin/moderation + projects/SIWES/events contracts (build plan
 * Phase 5 FR-9, Phase 6 FR-8; migration 0005).
 *
 * Provenance: `source: "database"` is the only source. There is NO
 * demo/sample fallback in this layer (factory.ts fails closed, API
 * answers 503 until a database executor is wired); demo-labelled UI
 * shells keep sample data in lib/demo-*.ts and never call this layer
 * pretending it saved. Elections and dues items are admin-managed
 * shells only — voting is Phase 8, dues payments Phase 7.
 *
 * Authorization is decided in service.ts from the verified principal
 * plus the stored user record, never from client role/level/status
 * fields (the HTTP layer rejects those as unknown fields).
 */

import type { AuditEvent } from "../security/audit.ts";
import type { Level, Principal, Role } from "../security/roles.ts";

export type { Level, Principal, Role };

export interface PageRequest {
  page?: number;
  pageSize?: number;
}

export interface Paged<T> {
  source: "database";
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/* ------------------------------------------------------------------ */
/* Accounts (FR-9)                                                     */
/* ------------------------------------------------------------------ */

/** users.status values (0002). "suspended" is the disabled state. */
export type AccountStatus = "email_unverified" | "active" | "suspended";

export interface AdminAccount {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  status: AccountStatus;
  /** Students: from the class-list row. Provisioned reps: users.level. */
  level: Level | null;
  /** Null for provisioned staff/rep/admin accounts (no class-list row). */
  studentId: number | null;
  provisionedBy: string | null;
  createdAt: string;
  lastActiveAt: string | null;
  deletedAt: string | null;
}

export interface AccountListQuery extends PageRequest {
  role?: Role;
  status?: AccountStatus;
  level?: Level;
  /** Free-text match on display name / email (admin-only surface). */
  q?: string;
  includeDeleted?: boolean;
}

/** Provisioning input. Students are never provisioned here (FR-2 signup). */
export interface ProvisionAccountInput {
  email: string;
  displayName: string;
  role: Exclude<Role, "student">;
  /** Required for class_rep; ignored (stored null) otherwise. */
  level?: Level | null;
  /** Temporary password set by the admin; hashed before storage. */
  temporaryPassword: string;
}

/* ------------------------------------------------------------------ */
/* Moderated content (FR-9)                                            */
/* ------------------------------------------------------------------ */

export const CONTENT_KINDS = [
  "courses",
  "announcements",
  "timetable",
  "showcase",
  "events",
  "elections",
  "dues_items",
  "staff",
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export function isContentKind(value: unknown): value is ContentKind {
  return typeof value === "string" && (CONTENT_KINDS as readonly string[]).includes(value);
}

/** Kinds moderated by approve/reject (others: timetable approve/revert,
 * elections publish (no 'closed' in the canonical Phase 8 schema),
 * dues_items activate/archive via is_active). */
export const APPROVAL_KINDS: readonly ContentKind[] = [
  "courses",
  "announcements",
  "showcase",
  "events",
  "staff",
];

export type ContentAction =
  | "approve"
  | "reject"
  | "revert"
  | "publish"
  | "activate"
  | "archive";

export type ContentFieldValue = string | number | boolean | null | string[];

export interface AdminContentItem {
  id: string;
  kind: ContentKind;
  title: string;
  subtitle: string;
  /** Approval/workflow status as stored (pending/approved/draft/...). */
  status: string;
  level: Level | null;
  authorId: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Kind-specific editable fields (allowlisted in service.ts). */
  fields: Record<string, ContentFieldValue>;
}

export interface ContentListQuery extends PageRequest {
  status?: string;
  level?: Level;
  q?: string;
  /** true = recovery view (only soft-deleted); false/omit = live rows. */
  deletedOnly?: boolean;
}

/* ------------------------------------------------------------------ */
/* Audit + usage (FR-9)                                                */
/* ------------------------------------------------------------------ */

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

export interface AuditListQuery extends PageRequest {
  actor?: string;
  action?: string;
  targetType?: string;
  /** ISO-8601 bounds on created_at. */
  from?: string;
  to?: string;
}

export interface UsageNumbers {
  registeredByLevel: Record<Level, number>;
  totalRegistered: number;
  /** Accounts with last_active_at inside the trailing 7 days. */
  weeklyActive: number;
  coursesTotal: number;
  coursesWithResources: number;
  showcaseApproved: number;
  pendingShowcase: number;
  pendingSubmissions: number;
  pendingEvents: number;
}

/* ------------------------------------------------------------------ */
/* Projects / SIWES / events (FR-8)                                    */
/* ------------------------------------------------------------------ */

export interface ShowcaseProject {
  id: string;
  title: string;
  description: string;
  stack: string[];
  builders: string;
  repoUrl: string | null;
  level: Level | null;
  status: "pending" | "approved" | "rejected";
  submittedBy: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export interface ProjectSubmitInput {
  title: string;
  description: string;
  stack: string[];
  builders: string;
  repoUrl?: string | null;
}

export type SubmissionType = "siwes" | "fyp";
export type SubmissionStatus =
  | "submitted"
  | "under_review"
  | "approved"
  | "needs_changes";

export interface SubmissionComment {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export interface Submission {
  id: string;
  type: SubmissionType;
  title: string;
  summary: string;
  supervisorOrCompany: string;
  repoUrl: string | null;
  /** True when a private document key is stored; the key never leaves
   * the server and downloads stay closed until R2 signing is wired. */
  hasDocument: boolean;
  ownerId: string;
  level: Level | null;
  status: SubmissionStatus;
  reviewerId: string | null;
  createdAt: string;
  updatedAt: string;
  comments: SubmissionComment[];
}

export interface SubmissionCreateInput {
  type: SubmissionType;
  title: string;
  summary: string;
  supervisorOrCompany: string;
  repoUrl?: string | null;
}

export type EventKind = "hackathon" | "seminar" | "demo_day" | "other";

export interface PortalEvent {
  id: string;
  title: string;
  kind: EventKind;
  description: string;
  venue: string | null;
  startsAt: string;
  endsAt: string | null;
  status: "pending" | "approved" | "rejected";
  createdBy: string | null;
}

export interface EventProposeInput {
  title: string;
  kind: EventKind;
  description: string;
  venue?: string | null;
  startsAt: string;
  endsAt?: string | null;
}

/* ------------------------------------------------------------------ */
/* Repository + service contracts                                      */
/* ------------------------------------------------------------------ */

export interface StoredUserSummary {
  id: string;
  role: Role;
  status: AccountStatus;
  level: Level | null;
  deletedAt: string | null;
}

export type ConflictKind =
  | "not_found"
  | "duplicate_email"
  | "last_admin"
  | "invalid_transition"
  | "not_pending"
  | "already_deleted"
  | "not_deleted";

export class AdminConflictError extends Error {
  readonly kind: ConflictKind;
  constructor(kind: ConflictKind) {
    super(kind);
    this.name = "AdminConflictError";
    this.kind = kind;
  }
}

export interface NormalizedPage {
  page: number;
  pageSize: number;
  offset: number;
}

export interface AdminProjectsRepository {
  readonly source: "database";

  getUserSummary(userId: string): Promise<StoredUserSummary | null>;

  listAccounts(query: AccountListQuery, page: NormalizedPage): Promise<Paged<AdminAccount>>;
  getAccount(id: string): Promise<AdminAccount | null>;
  /** Active, non-deleted admins other than `excludeId`. */
  countOtherActiveAdmins(excludeId: string): Promise<number>;
  provisionAccount(
    input: { email: string; displayName: string; role: Role; level: Level | null; passwordHash: string; provisionedBy: string },
    audit: AuditEvent,
  ): Promise<AdminAccount>;
  updateAccount(
    id: string,
    patch: { role?: Role; status?: AccountStatus; deleted?: boolean },
    audit: AuditEvent,
  ): Promise<AdminAccount>;

  listContent(kind: ContentKind, query: ContentListQuery, page: NormalizedPage): Promise<Paged<AdminContentItem>>;
  getContent(kind: ContentKind, id: string): Promise<AdminContentItem | null>;
  createContent(
    kind: ContentKind,
    fields: Record<string, ContentFieldValue>,
    authorId: string,
    audit: AuditEvent,
  ): Promise<AdminContentItem>;
  updateContent(
    kind: ContentKind,
    id: string,
    fields: Record<string, ContentFieldValue>,
    audit: AuditEvent,
  ): Promise<AdminContentItem>;
  decideContent(
    kind: ContentKind,
    id: string,
    action: ContentAction,
    reason: string | null,
    actorId: string,
    at: Date,
    audit: AuditEvent,
  ): Promise<AdminContentItem>;
  setContentDeleted(
    kind: ContentKind,
    id: string,
    deleted: boolean,
    audit: AuditEvent,
  ): Promise<AdminContentItem>;

  listAudit(query: AuditListQuery, page: NormalizedPage): Promise<Paged<AuditEntry>>;
  usage(now: Date): Promise<UsageNumbers>;

  createProject(input: ProjectSubmitInput & { level: Level | null }, ownerId: string, audit: AuditEvent): Promise<ShowcaseProject>;
  listProjectsByOwner(ownerId: string, page: NormalizedPage): Promise<Paged<ShowcaseProject>>;

  createSubmission(input: SubmissionCreateInput & { level: Level | null }, ownerId: string, audit: AuditEvent): Promise<Submission>;
  listSubmissions(
    scope: { ownerId: string } | { reviewer: true },
    filter: { status?: SubmissionStatus; type?: SubmissionType },
    page: NormalizedPage,
  ): Promise<Paged<Submission>>;
  getSubmission(id: string): Promise<Submission | null>;
  transitionSubmission(
    id: string,
    from: readonly SubmissionStatus[],
    to: SubmissionStatus,
    reviewerId: string | null,
    patch: { summary?: string },
    at: Date,
    audit: AuditEvent,
  ): Promise<Submission>;
  addSubmissionComment(id: string, authorId: string, body: string, audit: AuditEvent): Promise<SubmissionComment>;

  listApprovedEvents(now: Date, page: NormalizedPage): Promise<Paged<PortalEvent>>;
  createEventProposal(input: EventProposeInput, createdBy: string, audit: AuditEvent): Promise<PortalEvent>;
}

export type AdminErrorKind =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "storage_unavailable";

export type AdminResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AdminErrorKind; message: string; fields?: Record<string, string> };

export interface AdminProjectsServiceDeps {
  repository: AdminProjectsRepository;
  /** Password hasher for provisioned accounts (lib/auth/password.ts). */
  hashPassword: (password: string) => Promise<string>;
  auditSink?: import("../security/audit.ts").AuditSink;
  now?: () => Date;
}

export interface AdminProjectsService {
  // Phase 5 — admin only.
  getUsage(principal: Principal | null): Promise<AdminResult<UsageNumbers>>;
  listAccounts(principal: Principal | null, query?: AccountListQuery): Promise<AdminResult<Paged<AdminAccount>>>;
  provisionAccount(principal: Principal | null, input: ProvisionAccountInput): Promise<AdminResult<AdminAccount>>;
  changeAccountRole(principal: Principal | null, id: string, role: Role): Promise<AdminResult<AdminAccount>>;
  setAccountStatus(principal: Principal | null, id: string, status: "active" | "suspended"): Promise<AdminResult<AdminAccount>>;
  setAccountDeleted(principal: Principal | null, id: string, deleted: boolean): Promise<AdminResult<AdminAccount>>;
  listContent(principal: Principal | null, kind: ContentKind, query?: ContentListQuery): Promise<AdminResult<Paged<AdminContentItem>>>;
  createContent(principal: Principal | null, kind: ContentKind, fields: Record<string, unknown>): Promise<AdminResult<AdminContentItem>>;
  updateContent(principal: Principal | null, kind: ContentKind, id: string, fields: Record<string, unknown>): Promise<AdminResult<AdminContentItem>>;
  decideContent(principal: Principal | null, kind: ContentKind, id: string, action: ContentAction, reason?: string | null): Promise<AdminResult<AdminContentItem>>;
  setContentDeleted(principal: Principal | null, kind: ContentKind, id: string, deleted: boolean): Promise<AdminResult<AdminContentItem>>;
  listAudit(principal: Principal | null, query?: AuditListQuery): Promise<AdminResult<Paged<AuditEntry>>>;

  // Phase 6 — portal roles; review by lecturer/admin.
  submitProject(principal: Principal | null, input: ProjectSubmitInput): Promise<AdminResult<ShowcaseProject>>;
  listMyProjects(principal: Principal | null, query?: PageRequest): Promise<AdminResult<Paged<ShowcaseProject>>>;
  createSubmission(principal: Principal | null, input: SubmissionCreateInput): Promise<AdminResult<Submission>>;
  listSubmissions(principal: Principal | null, query?: { status?: SubmissionStatus; type?: SubmissionType; queue?: boolean } & PageRequest): Promise<AdminResult<Paged<Submission>>>;
  getSubmission(principal: Principal | null, id: string): Promise<AdminResult<Submission>>;
  commentOnSubmission(principal: Principal | null, id: string, body: string): Promise<AdminResult<SubmissionComment>>;
  reviewSubmission(principal: Principal | null, id: string, action: "start_review" | "approve" | "needs_changes", comment?: string | null): Promise<AdminResult<Submission>>;
  resubmitSubmission(principal: Principal | null, id: string, summary?: string): Promise<AdminResult<Submission>>;
  listEvents(principal: Principal | null, query?: PageRequest): Promise<AdminResult<Paged<PortalEvent>>>;
  proposeEvent(principal: Principal | null, input: EventProposeInput): Promise<AdminResult<PortalEvent>>;
}
