/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 4 portal data/service tests. In-memory fake repository only:
 * no database, no storage provider, no real student data — every
 * name, id, and email below is an obviously fake fixture.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuditEvent } from "../lib/security/audit.ts";
import type { SqlExecutor } from "../lib/auth/postgres-store.ts";
import type { Principal } from "../lib/security/roles.ts";
import {
  getPortalService,
  portalServiceStatus,
  selectPortalData,
} from "../lib/portal-data/factory.ts";
import { createPostgresPortalRepository } from "../lib/portal-data/postgres-repository.ts";
import {
  createPortalService,
  lagosDateString,
  lagosWeekdayNumber,
  validateProfilePatch,
} from "../lib/portal-data/service.ts";
import {
  isValidBucket,
  isValidObjectKey,
  selectSignedLinkSigner,
  signedLinkStatus,
  unavailableSignedLinkSigner,
  validatingSigner,
  type SignedLinkSigner,
} from "../lib/portal-data/signed-links.ts";
import {
  PortalConflictError,
  type Level,
  type ProfilePatch,
  type VisibleScope,
  type PortalRepository,
  type PortalTimetableEntry,
  type PortalUserSummary,
  type ResourceRecord,
  type TimetableSnapshot,
} from "../lib/portal-data/types.ts";

/* ------------------------------------------------------------------ */
/* Fake repository                                                     */
/* ------------------------------------------------------------------ */

const NOW = new Date("2027-01-04T08:00:00Z"); // Monday 09:00 in Lagos

function uid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

type PageArg = { page: number; pageSize: number; offset: number };

interface NoticeRow {
  id: string; level: Level | null; title: string; body: string;
  channel: string; publishedAt: string; approval: string; deleted: boolean;
}
interface CourseRow {
  id: string; code: string; title: string; level: Level;
  description: string; approval: string; deleted: boolean;
}
interface ResourceRow extends ResourceRecord { deleted: boolean }
interface TimetableRow { entry: PortalTimetableEntry; deleted: boolean }
interface RevisionRow {
  entryId: string; actorId: string | null; action: string;
  before: TimetableSnapshot | null; after: TimetableSnapshot;
}

class FakePortalRepository implements PortalRepository {
  readonly source = "database" as const;
  users: PortalUserSummary[] = [];
  notices: NoticeRow[] = [];
  courses: CourseRow[] = [];
  resources: ResourceRow[] = [];
  timetable: TimetableRow[] = [];
  revisions: RevisionRow[] = [];
  reads = new Set<string>();
  profiles = new Map<string, PortalUserSummary>();
  profileData = new Map<string, { bio: string | null; skills: string[]; links: { label: string; url: string }[]; displayPreferences: Record<string, string | number | boolean> }>();
  audit: AuditEvent[] = [];

  visible(scope: { levels: Level[] | null }, level: Level | null): boolean {
    return scope.levels === null || level === null || scope.levels.includes(level);
  }
  paged<T>(all: T[], page: { page: number; pageSize: number; offset: number }) {
    return {
      source: "database" as const,
      items: all.slice(page.offset, page.offset + page.pageSize),
      total: all.length,
      page: page.page,
      pageSize: page.pageSize,
      totalPages: all.length === 0 ? 0 : Math.ceil(all.length / page.pageSize),
    };
  }
  noticeView(row: NoticeRow, userId: string) {
    return {
      id: row.id, level: row.level, title: row.title, body: row.body,
      channel: row.channel, publishedAt: row.publishedAt,
      read: this.reads.has(`${userId}:${row.id}`),
    };
  }

  async getUserSummary(userId: string) { return this.users.find((u) => u.id === userId) ?? null; }
  async getOwnProfile(userId: string) {
    const user = this.users.find((u) => u.id === userId);
    if (!user) return null;
    const data = this.profileData.get(userId) ?? { bio: null, skills: [] as string[], links: [] as {label:string;url:string}[], displayPreferences: {} };
    return {
      userId, displayName: user.displayName, level: user.level,
      email: user.email, phone: user.phone, bio: data.bio,
      skills: [...data.skills], links: data.links.map((l) => ({ ...l })),
      displayPreferences: { ...data.displayPreferences },
    };
  }
  async updateOwnProfile(userId: string, patch: ProfilePatch, audit: AuditEvent) {
    const user = this.users.find((u) => u.id === userId);
    if (!user) throw new PortalConflictError("not_found", "missing");
    if ("phone" in patch) user.phone = patch.phone ?? null;
    const data = this.profileData.get(userId) ?? { bio: null, skills: [] as string[], links: [] as {label:string;url:string}[], displayPreferences: {} };
    if ("bio" in patch) data.bio = patch.bio ?? null;
    if (patch.skills) data.skills = [...patch.skills];
    if (patch.links) data.links = patch.links.map((l) => ({ ...l }));
    if (patch.displayPreferences) data.displayPreferences = { ...patch.displayPreferences };
    this.profileData.set(userId, data);
    this.audit.push(audit);
    return (await this.getOwnProfile(userId))!;
  }
  async listNoticesForDate(scope: VisibleScope, dateISO: string, userId: string, limit: number) {
    return this.notices
      .filter((n) => n.approval === "approved" && !n.deleted && this.visible(scope, n.level) && lagosDateString(new Date(n.publishedAt)) === dateISO)
      .sort((a, b) => (a.publishedAt === b.publishedAt ? (a.id < b.id ? 1 : -1) : a.publishedAt < b.publishedAt ? 1 : -1))
      .slice(0, limit)
      .map((n) => this.noticeView(n, userId));
  }
  async listNotices(scope: VisibleScope, userId: string, page: PageArg) {
    const rows = this.notices
      .filter((n) => n.approval === "approved" && !n.deleted && this.visible(scope, n.level))
      .sort((a, b) => (a.publishedAt === b.publishedAt ? (a.id < b.id ? 1 : -1) : a.publishedAt < b.publishedAt ? 1 : -1))
      .map((n) => this.noticeView(n, userId));
    return this.paged(rows, page);
  }
  async findVisibleNotice(scope: VisibleScope, userId: string, noticeId: string) {
    const row = this.notices.find((n) => n.id === noticeId && n.approval === "approved" && !n.deleted && this.visible(scope, n.level));
    return row ? this.noticeView(row, userId) : null;
  }
  async markNoticeRead(scope: VisibleScope, userId: string, noticeId: string, _readAt: Date, audit: AuditEvent) {
    const visible = await this.findVisibleNotice(scope, userId, noticeId);
    if (!visible) return "not_visible" as const;
    const key = `${userId}:${noticeId}`;
    if (this.reads.has(key)) return "already" as const;
    this.reads.add(key);
    this.audit.push(audit);
    return "inserted" as const;
  }
  async listApprovedTimetable(scope: VisibleScope, filter: { dayOfWeek?: number }, page: PageArg) {
    const rows = this.timetable
      .filter((t) => !t.deleted && t.entry.status === "approved" && this.visible(scope, t.entry.level) && (filter.dayOfWeek === undefined || t.entry.dayOfWeek === filter.dayOfWeek))
      .map((t) => ({ ...t.entry }));
    return this.paged(rows, page);
  }
  async listTimetableDrafts(filter: { level?: Level }, page: PageArg) {
    const rows = this.timetable
      .filter((t) => !t.deleted && t.entry.status === "draft" && (filter.level === undefined || t.entry.level === filter.level))
      .map((t) => ({ ...t.entry }));
    return this.paged(rows, page);
  }
  async getTimetableEntry(entryId: string) {
    const row = this.timetable.find((t) => t.entry.id === entryId && !t.deleted);
    return row ? { ...row.entry } : null;
  }
  async getCourseLevel(courseId: string) {
    const course = this.courses.find((c) => c.id === courseId && !c.deleted);
    return course ? course.level : null;
  }
  async createTimetableDraft({ id, level, fields, createdBy, audit }: Parameters<PortalRepository["createTimetableDraft"]>[0]) {
    const entry: PortalTimetableEntry = {
      id, level, dayOfWeek: fields.dayOfWeek,
      day: (["Monday","Tuesday","Wednesday","Thursday","Friday"] as const)[fields.dayOfWeek - 1],
      start: fields.start, end: fields.end, courseId: fields.courseId ?? null,
      courseCode: fields.courseCode, courseTitle: fields.courseTitle, venue: fields.venue,
      status: "draft", revision: 0, createdBy, updatedBy: createdBy,
      revertedBy: null, revertedAt: null,
    };
    this.timetable.push({ entry, deleted: false });
    this.revisions.push({ entryId: id, actorId: createdBy, action: "draft_created", before: null, after: snapshot(entry) });
    this.audit.push(audit);
    return { ...entry };
  }
  async updateTimetableDraft({ entryId, actorId, fields, audit }: Parameters<PortalRepository["updateTimetableDraft"]>[0]) {
    const row = this.timetable.find((t) => t.entry.id === entryId && !t.deleted);
    if (!row) throw new PortalConflictError("not_found", "missing");
    if (row.entry.status !== "draft" || row.entry.level !== fields.level) throw new PortalConflictError("not_draft", "not draft");
    const before = snapshot(row.entry);
    row.entry = {
      ...row.entry, dayOfWeek: fields.dayOfWeek, start: fields.start, end: fields.end,
      courseId: fields.courseId ?? null, courseCode: fields.courseCode,
      courseTitle: fields.courseTitle, venue: fields.venue,
      updatedBy: actorId, revision: row.entry.revision + 1,
      day: (["Monday","Tuesday","Wednesday","Thursday","Friday"] as const)[fields.dayOfWeek - 1],
    };
    this.revisions.push({ entryId, actorId, action: "draft_updated", before, after: snapshot(row.entry) });
    this.audit.push(audit);
    return { ...row.entry };
  }
  async approveTimetableEntry({ entryId, actorId, at, audit }: Parameters<PortalRepository["approveTimetableEntry"]>[0]) {
    const row = this.timetable.find((t) => t.entry.id === entryId && !t.deleted);
    if (!row) throw new PortalConflictError("not_found", "missing");
    if (row.entry.status !== "draft") throw new PortalConflictError("not_draft", "not draft");
    const clash = this.timetable.some((t) => !t.deleted && t.entry.id !== entryId && t.entry.status === "approved" && t.entry.level === row!.entry.level && t.entry.dayOfWeek === row!.entry.dayOfWeek && t.entry.start === row!.entry.start && t.entry.courseCode === row!.entry.courseCode);
    if (clash) throw new PortalConflictError("timetable_slot", "slot taken");
    const before = snapshot(row.entry);
    row.entry = { ...row.entry, status: "approved", updatedBy: actorId, revision: row.entry.revision + 1 };
    void at;
    this.revisions.push({ entryId, actorId, action: "approved", before, after: snapshot(row.entry) });
    this.audit.push(audit);
    return { ...row.entry };
  }
  async revertTimetableEntry({ entryId, actorId, at, audit }: Parameters<PortalRepository["revertTimetableEntry"]>[0]) {
    const row = this.timetable.find((t) => t.entry.id === entryId && !t.deleted);
    if (!row) throw new PortalConflictError("not_found", "missing");
    if (row.entry.status !== "approved") throw new PortalConflictError("not_approved", "not approved");
    const before = snapshot(row.entry);
    row.entry = { ...row.entry, status: "reverted", revertedBy: actorId, revertedAt: at.toISOString(), updatedBy: actorId, revision: row.entry.revision + 1 };
    this.revisions.push({ entryId, actorId, action: "reverted", before, after: snapshot(row.entry) });
    this.audit.push(audit);
    return { ...row.entry };
  }
  async listApprovedResources(scope: VisibleScope, query: import("../lib/portal-data/types.ts").ResourceListQuery & PageArg) {
    const rows = this.resources
      .filter((r) => !r.deleted && r.approvalStatus === "approved" && this.visible(scope, r.level)
        && (query.level === undefined || r.level === null || r.level === query.level)
        && (query.type === undefined || r.type === query.type)
        && (query.courseId === undefined || r.courseId === query.courseId))
      .sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1))
      .map((r) => stripResource(r));
    return this.paged(rows, query);
  }
  async getApprovedResource(resourceId: string) {
    const row = this.resources.find((r) => r.id === resourceId && !r.deleted && r.approvalStatus === "approved");
    return row ? { ...row } : null;
  }
  async getResourceRecord(resourceId: string) {
    const row = this.resources.find((r) => r.id === resourceId && !r.deleted);
    return row ? { ...row } : null;
  }
  async createResourcePending({ id, fields, level, uploaderId, audit }: Parameters<PortalRepository["createResourcePending"]>[0]) {
    if (this.resources.some((r) => r.objectKey === fields.objectKey)) {
      throw new PortalConflictError("duplicate_key", "key in use");
    }
    const record: ResourceRow = {
      id, courseId: fields.courseId ?? null, level, type: fields.type,
      title: fields.title, description: fields.description ?? "",
      approvalStatus: "pending", createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
      bucket: fields.bucket, objectKey: fields.objectKey, contentType: fields.contentType,
      sizeBytes: fields.sizeBytes, checksum: fields.checksum ?? null, uploaderId,
      approvedBy: null, approvedAt: null, rejectedBy: null, rejectedAt: null,
      rejectionReason: null, deleted: false,
    };
    this.resources.push(record);
    this.audit.push(audit);
    return { ...record };
  }
  async approveResource({ resourceId, actorId, at, audit }: Parameters<PortalRepository["approveResource"]>[0]) {
    const row = this.resources.find((r) => r.id === resourceId && !r.deleted);
    if (!row || row.approvalStatus !== "pending") throw new PortalConflictError("not_pending", "not pending");
    row.approvalStatus = "approved"; row.approvedBy = actorId; row.approvedAt = at.toISOString(); row.updatedAt = at.toISOString();
    this.audit.push(audit);
    return { ...row };
  }
  async rejectResource({ resourceId, actorId, at, reason, audit }: Parameters<PortalRepository["rejectResource"]>[0]) {
    const row = this.resources.find((r) => r.id === resourceId && !r.deleted);
    if (!row || row.approvalStatus !== "pending") throw new PortalConflictError("not_pending", "not pending");
    row.approvalStatus = "rejected"; row.rejectedBy = actorId; row.rejectedAt = at.toISOString(); row.rejectionReason = reason; row.updatedAt = at.toISOString();
    this.audit.push(audit);
    return { ...row };
  }
  async search(scope: VisibleScope, q: string, page: PageArg) {
    const needle = q.toLowerCase();
    const hits: { kind: "course" | "notice" | "resource"; id: string; title: string; level: Level | null; courseCode: string | null; resourceType: ResourceRecord["type"] | null; snippet: string }[] = [];
    for (const c of this.courses) {
      if (c.approval === "approved" && !c.deleted && this.visible(scope, c.level)
        && `${c.code} ${c.title} ${c.description}`.toLowerCase().includes(needle)) {
        hits.push({ kind: "course", id: c.id, title: c.title, level: c.level, courseCode: c.code, resourceType: null, snippet: c.description.slice(0, 200) });
      }
    }
    for (const n of this.notices) {
      if (n.approval === "approved" && !n.deleted && this.visible(scope, n.level)
        && `${n.title} ${n.body}`.toLowerCase().includes(needle)) {
        hits.push({ kind: "notice", id: n.id, title: n.title, level: n.level, courseCode: null, resourceType: null, snippet: n.body.slice(0, 200) });
      }
    }
    for (const r of this.resources) {
      if (r.approvalStatus === "approved" && !r.deleted && this.visible(scope, r.level)
        && `${r.title} ${r.description}`.toLowerCase().includes(needle)) {
        hits.push({ kind: "resource", id: r.id, title: r.title, level: r.level, courseCode: null, resourceType: r.type, snippet: r.description.slice(0, 200) });
      }
    }
    hits.sort((a, b) => (a.kind === b.kind ? (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : 1) : a.kind < b.kind ? -1 : 1));
    return this.paged(hits, page);
  }
  async insertAudit(event: AuditEvent) { this.audit.push(event); }
}

function snapshot(entry: PortalTimetableEntry): TimetableSnapshot {
  return {
    level: entry.level, dayOfWeek: entry.dayOfWeek, start: entry.start, end: entry.end,
    courseId: entry.courseId, courseCode: entry.courseCode, courseTitle: entry.courseTitle,
    venue: entry.venue, status: entry.status, revision: entry.revision,
  };
}

function stripResource(row: ResourceRow) {
  const { bucket: _b, objectKey: _k, contentType: _c, sizeBytes: _s, checksum: _sum, uploaderId: _u, approvedBy: _ab, approvedAt: _aa, rejectedBy: _rb, rejectedAt: _ra, rejectionReason: _rr, deleted: _d, ...safe } = row;
  void _b; void _k; void _c; void _s; void _sum; void _u; void _ab; void _aa; void _rb; void _ra; void _rr; void _d;
  return safe;
}

/* ------------------------------------------------------------------ */
/* Harness                                                             */
/* ------------------------------------------------------------------ */

const IDS = {
  student200: uid(101), rep200: uid(102), rep300: uid(103), admin: uid(104),
  admin2: uid(105), lecturer: uid(106), noLevelStudent: uid(107), dues: uid(108),
  suspended: uid(109),
  noticeOwnToday: uid(201), noticeAllToday: uid(202), noticeOtherToday: uid(203),
  noticeOwnOld: uid(204), noticePending: uid(205), noticeDeleted: uid(206),
  course200: uid(301), course300: uid(302), coursePending: uid(303),
  entryApprovedMon200: uid(401), entryApproved300: uid(402), entryDraft200: uid(403),
  entryDraft300: uid(404), entryDraftByAdmin: uid(405),
  resourceApproved200: uid(501), resourceApprovedAll: uid(502), resourceApproved300: uid(503),
  resourcePending: uid(504), resourceRejected: uid(505), resourceDeleted: uid(506),
};

function user(id: string, role: Principal["role"], level: Level | null, extra: Partial<PortalUserSummary> = {}): PortalUserSummary {
  return {
    id, email: `${role}-${id.slice(-3)}@example.com`, phone: null,
    displayName: "FAKE FIXTURE", level, role, status: "active", ...extra,
  };
}

function seededRepo(): FakePortalRepository {
  const repo = new FakePortalRepository();
  repo.users = [
    user(IDS.student200, "student", "200L"),
    user(IDS.rep200, "class_rep", "200L"),
    user(IDS.rep300, "class_rep", "300L"),
    user(IDS.admin, "admin", "400L"),
    user(IDS.admin2, "admin", "400L"),
    user(IDS.lecturer, "lecturer", null),
    user(IDS.noLevelStudent, "student", null),
    user(IDS.dues, "dues_officer", "200L"),
    user(IDS.suspended, "student", "200L", { status: "suspended" }),
  ];
  repo.notices = [
    { id: IDS.noticeOwnToday, level: "200L", title: "Own today notice", body: "data structures venue moved (fixture)", channel: "fixture", publishedAt: "2027-01-04T07:00:00.000Z", approval: "approved", deleted: false },
    { id: IDS.noticeAllToday, level: null, title: "All levels today", body: "semester starts (fixture)", channel: "fixture", publishedAt: "2027-01-04T06:00:00.000Z", approval: "approved", deleted: false },
    { id: IDS.noticeOtherToday, level: "300L", title: "300L today notice", body: "databases briefing (fixture)", channel: "fixture", publishedAt: "2027-01-04T07:30:00.000Z", approval: "approved", deleted: false },
    { id: IDS.noticeOwnOld, level: "200L", title: "Own old notice", body: "earlier (fixture)", channel: "fixture", publishedAt: "2027-01-02T07:00:00.000Z", approval: "approved", deleted: false },
    { id: IDS.noticePending, level: "200L", title: "Pending secret notice", body: "not yet approved (fixture)", channel: "fixture", publishedAt: "2027-01-04T07:00:00.000Z", approval: "pending", deleted: false },
    { id: IDS.noticeDeleted, level: "200L", title: "Deleted notice", body: "gone (fixture)", channel: "fixture", publishedAt: "2027-01-04T07:00:00.000Z", approval: "approved", deleted: true },
  ];
  repo.courses = [
    { id: IDS.course200, code: "SEN201", title: "Data Structures", level: "200L", description: "Trees and graphs (fixture)", approval: "approved", deleted: false },
    { id: IDS.course300, code: "SEN301", title: "Database Systems", level: "300L", description: "Relational data (fixture)", approval: "approved", deleted: false },
    { id: IDS.coursePending, code: "SEN299", title: "Pending Course", level: "200L", description: "data pending (fixture)", approval: "pending", deleted: false },
  ];
  const entry = (id: string, level: Level, dayOfWeek: number, start: string, status: PortalTimetableEntry["status"], createdBy: string, code = "SEN201"): PortalTimetableEntry => ({
    id, level, dayOfWeek,
    day: (["Monday","Tuesday","Wednesday","Thursday","Friday"] as const)[dayOfWeek - 1],
    start, end: "10:00", courseId: IDS.course200, courseCode: code,
    courseTitle: "Fixture Course", venue: "Fixture Hall", status,
    revision: 0, createdBy, updatedBy: createdBy, revertedBy: null, revertedAt: null,
  });
  repo.timetable = [
    { entry: entry(IDS.entryApprovedMon200, "200L", 1, "08:00", "approved", IDS.rep200), deleted: false },
    { entry: entry(IDS.entryApproved300, "300L", 1, "08:00", "approved", IDS.rep300, "SEN301"), deleted: false },
    { entry: entry(IDS.entryDraft200, "200L", 1, "08:00", "draft", IDS.rep200), deleted: false },
    { entry: entry(IDS.entryDraft300, "300L", 2, "09:00", "draft", IDS.rep300, "SEN301"), deleted: false },
    { entry: entry(IDS.entryDraftByAdmin, "200L", 3, "09:00", "draft", IDS.admin), deleted: false },
  ];
  const resource = (id: string, level: Level | null, status: ResourceRecord["approvalStatus"], key: string, extra: Partial<ResourceRow> = {}): ResourceRow => ({
    id, courseId: IDS.course200, level, type: "handout", title: `Fixture ${id.slice(-3)} data handout`,
    description: "data fixture description", approvalStatus: status,
    createdAt: "2027-01-03T08:00:00.000Z", updatedAt: "2027-01-03T08:00:00.000Z",
    bucket: "fixture-bucket", objectKey: key, contentType: "application/pdf",
    sizeBytes: 1234, checksum: null, uploaderId: IDS.lecturer,
    approvedBy: status === "approved" ? IDS.admin : null,
    approvedAt: status === "approved" ? "2027-01-03T09:00:00.000Z" : null,
    rejectedBy: null, rejectedAt: null, rejectionReason: null, deleted: false, ...extra,
  });
  repo.resources = [
    resource(IDS.resourceApproved200, "200L", "approved", "resources/aaa/handout.pdf"),
    resource(IDS.resourceApprovedAll, null, "approved", "resources/bbb/all.pdf"),
    resource(IDS.resourceApproved300, "300L", "approved", "resources/ccc/handout300.pdf"),
    resource(IDS.resourcePending, "200L", "pending", "resources/ddd/pending.pdf"),
    resource(IDS.resourceRejected, "200L", "rejected", "resources/eee/rejected.pdf", { rejectedAt: "2027-01-03T10:00:00.000Z", rejectionReason: "fixture reason" }),
    resource(IDS.resourceDeleted, "200L", "approved", "resources/fff/deleted.pdf", { deleted: true }),
  ];
  return repo;
}

function principal(id: string, role: Principal["role"], level?: Level | null): Principal {
  return { id, role, status: "active", ...(level ? { level } : {}) };
}
const student200 = () => principal(IDS.student200, "student", "200L");
const rep200 = () => principal(IDS.rep200, "class_rep", "200L");
const rep300 = () => principal(IDS.rep300, "class_rep", "300L");
const admin = () => principal(IDS.admin, "admin", "400L");
const admin2 = () => principal(IDS.admin2, "admin", "400L");
const lecturer = () => principal(IDS.lecturer, "lecturer");

function harness(options: { now?: Date; signer?: SignedLinkSigner } = {}) {
  const repo = seededRepo();
  const service = createPortalService({
    repository: repo,
    signedLinks: options.signer ?? unavailableSignedLinkSigner,
    now: () => options.now ?? NOW,
  });
  return { repo, service };
}

function okValue<T>(result: { ok: boolean; value?: T }): T {
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { value: T }).value;
}
function errKind(result: { ok: boolean; error?: string }): string {
  assert.equal(result.ok, false, JSON.stringify(result));
  return (result as { error: string }).error;
}

/* ------------------------------------------------------------------ */
/* Lagos helpers                                                       */
/* ------------------------------------------------------------------ */

test("Lagos date/weekday derive server-side across the UTC midnight boundary", () => {
  assert.equal(lagosDateString(new Date("2027-01-04T23:30:00Z")), "2027-01-05");
  assert.equal(lagosWeekdayNumber(new Date("2027-01-04T23:30:00Z")), 2); // Tuesday in Lagos
  assert.equal(lagosWeekdayNumber(new Date("2027-01-03T12:00:00Z")), null); // Sunday
  assert.equal(lagosWeekdayNumber(new Date("2027-01-04T08:00:00Z")), 1); // Monday
});

/* ------------------------------------------------------------------ */
/* Authorization matrix (principal/record gates)                       */
/* ------------------------------------------------------------------ */

test("unauthenticated, unknown-role, disabled, suspended-in-db, and role-mismatch principals are denied", async () => {
  const { service } = harness();
  assert.equal(errKind(await service.getHome(null)), "unauthenticated");
  assert.equal(
    errKind(await service.getHome({ id: IDS.student200, role: "superuser", status: "active" } as never)),
    "unauthenticated",
  );
  assert.equal(
    errKind(await service.getHome({ id: IDS.student200, role: "student", status: "disabled" })),
    "forbidden",
  );
  // Token says active student, DB says suspended: fail closed.
  assert.equal(errKind(await service.getHome(principal(IDS.suspended, "student", "200L"))), "forbidden");
  // Token role no longer matches the stored role (demoted/promoted).
  assert.equal(errKind(await service.getHome(principal(IDS.student200, "admin", "200L"))), "forbidden");
  // Student with no record level cannot be scoped: denied.
  assert.equal(errKind(await service.getHome(principal(IDS.noLevelStudent, "student"))), "forbidden");
  // Unknown user id (no record): denied.
  assert.equal(errKind(await service.getHome(principal(uid(999), "student", "200L"))), "forbidden");
});

/* ------------------------------------------------------------------ */
/* Home + notices                                                      */
/* ------------------------------------------------------------------ */

test("home shows today's own + all-levels notices with read state and today's timetable", async () => {
  const { service, repo } = harness();
  repo.reads.add(`${IDS.student200}:${IDS.noticeAllToday}`);
  const home = okValue(await service.getHome(student200()));
  assert.equal(home.date, "2027-01-04");
  assert.equal(home.weekday, "Monday");
  assert.deepEqual(
    home.notices.map((n) => n.id).sort(),
    [IDS.noticeOwnToday, IDS.noticeAllToday].sort(),
  );
  assert.equal(home.notices.find((n) => n.id === IDS.noticeAllToday)?.read, true);
  assert.equal(home.notices.find((n) => n.id === IDS.noticeOwnToday)?.read, false);
  assert.deepEqual(home.timetable.map((t) => t.id), [IDS.entryApprovedMon200]);

  const saturday = harness({ now: new Date("2027-01-02T08:00:00Z") }).service;
  const weekend = okValue(await saturday.getHome(student200()));
  assert.equal(weekend.weekday, null);
  assert.deepEqual(weekend.timetable, []);
});

test("notices default to own + all-levels; explicit other level widens; pending/deleted never appear", async () => {
  const { service } = harness();
  const own = okValue(await service.listNotices(student200()));
  const titles = own.items.map((n) => n.title);
  assert.ok(titles.includes("Own today notice"));
  assert.ok(titles.includes("All levels today"));
  assert.ok(!titles.includes("300L today notice"));
  assert.ok(!titles.some((t) => t.includes("Pending") || t.includes("Deleted")));

  const other = okValue(await service.listNotices(student200(), { level: "300L" }));
  const otherTitles = other.items.map((n) => n.title);
  assert.ok(otherTitles.includes("300L today notice"));
  assert.ok(otherTitles.includes("All levels today"));
  assert.ok(!otherTitles.includes("Own today notice"));

  assert.equal(errKind(await service.listNotices(student200(), { level: "900L" as never })), "validation");
});

test("mark-read is idempotent, visibility-scoped, and audited exactly once", async () => {
  const { service, repo } = harness();
  const first = okValue(await service.markNoticeRead(student200(), IDS.noticeOwnToday));
  assert.deepEqual(first, { noticeId: IDS.noticeOwnToday, read: true, alreadyRead: false });
  const second = okValue(await service.markNoticeRead(student200(), IDS.noticeOwnToday));
  assert.equal(second.alreadyRead, true);
  assert.equal(repo.audit.filter((e) => e.action === "portal.notice_read").length, 1);

  // Other-level, pending, and missing notices are indistinguishable 404s.
  for (const id of [IDS.noticeOtherToday, IDS.noticePending, uid(4242)]) {
    assert.equal(errKind(await service.markNoticeRead(student200(), id)), "not_found", id);
  }
  assert.equal(repo.audit.filter((e) => e.action === "portal.notice_read").length, 1, "no audit for denied reads");
});

/* ------------------------------------------------------------------ */
/* Profile                                                             */
/* ------------------------------------------------------------------ */

test("profile is own-only, record-sourced, validated, and audited", async () => {
  const { service, repo } = harness();
  // Token level disagrees with the record; the record wins.
  const me = principal(IDS.student200, "student", "100L");
  const profile = okValue(await service.getProfile(me));
  assert.equal(profile.level, "200L");
  assert.equal(profile.displayName, "FAKE FIXTURE");

  const updated = okValue(await service.updateProfile(me, {
    phone: "08030000000",
    bio: "Fixture bio",
    skills: ["TypeScript", " typescript ", "SQL"],
    links: [{ label: "Site", url: "https://example.com/me" }],
    displayPreferences: { compact: true, theme: "dark" },
  }));
  assert.equal(updated.phone, "08030000000");
  assert.deepEqual(updated.skills, ["TypeScript", "SQL"]);
  assert.equal(updated.level, "200L", "profile edits cannot change record level");
  assert.ok(repo.audit.some((e) => e.action === "portal.profile_updated"));
  assert.ok(!JSON.stringify(repo.audit).includes("example.com"), "audit carries no emails/links target data");

  for (const bad of [
    { links: [{ label: "x", url: "javascript:alert(1)" }] },
    { links: [{ label: "x", url: "data:text/html;base64,AAAA" }] },
    { links: [{ label: "x", url: "https://user:pass@example.com/" }] },
    { links: Array.from({ length: 11 }, () => ({ label: "x", url: "https://example.com/" })) },
    { skills: ["ok", ""] },
    { phone: "1".repeat(33) },
    { displayPreferences: { email: "a@b.example" } },
  ]) {
    assert.equal(errKind(await service.updateProfile(me, bad as never)), "validation", JSON.stringify(bad));
  }
  const sneaky = validateProfilePatch({ role: "admin", level: "500L" });
  assert.equal(sneaky.ok, false);
});

test("profile of another user cannot be addressed at all (no target parameter)", async () => {
  const { service } = harness();
  const mine = okValue(await service.getProfile(student200()));
  assert.equal(mine.userId, IDS.student200);
  assert.equal(errKind(await service.getProfile(null)), "unauthenticated");
});

/* ------------------------------------------------------------------ */
/* Timetable workflow                                                  */
/* ------------------------------------------------------------------ */

const draftInput = {
  dayOfWeek: 2, start: "11:00", end: "12:00",
  courseId: IDS.course200, courseCode: "sen202", courseTitle: "Fixture OOP", venue: "Fixture Lab",
};

test("student reads approved timetable own-level by default, explicit other level allowed", async () => {
  const { service } = harness();
  const own = okValue(await service.listTimetable(student200()));
  assert.deepEqual(own.items.map((t) => t.id), [IDS.entryApprovedMon200]);
  const other = okValue(await service.listTimetable(student200(), { level: "300L" }));
  assert.deepEqual(other.items.map((t) => t.id), [IDS.entryApproved300]);
  // Drafts are never in the approved read.
  assert.ok(!own.items.some((t) => t.id === IDS.entryDraft200));
  assert.equal(errKind(await service.listTimetable(student200(), { dayOfWeek: 7 })), "validation");
});

test("only class reps create drafts, for their own record level, with revision + audit", async () => {
  const { service, repo } = harness();
  assert.equal(errKind(await service.createTimetableDraft(student200(), draftInput)), "forbidden");
  assert.equal(errKind(await service.createTimetableDraft(lecturer(), draftInput)), "forbidden");
  assert.equal(errKind(await service.createTimetableDraft(admin(), draftInput)), "forbidden");

  const created = okValue(await service.createTimetableDraft(rep200(), draftInput));
  assert.equal(created.level, "200L");
  assert.equal(created.status, "draft");
  assert.equal(created.courseCode, "SEN202");
  assert.equal(created.createdBy, IDS.rep200);
  assert.equal(repo.revisions.filter((r) => r.entryId === created.id && r.action === "draft_created").length, 1);
  assert.ok(repo.audit.some((e) => e.action === "portal.timetable_draft_created" && e.targetId === created.id));

  // Client-smuggled level/status are rejected, never honoured.
  const smuggled = await service.createTimetableDraft(rep200(), { ...draftInput, level: "300L", status: "approved" } as never);
  assert.equal(errKind(smuggled), "validation");
  const badTime = await service.createTimetableDraft(rep200(), { ...draftInput, start: "12:00", end: "11:00" });
  assert.equal(errKind(badTime), "validation");
});

test("rep edits own-level drafts only; approved entries and other levels are not editable", async () => {
  const { service, repo } = harness();
  const edited = okValue(await service.updateTimetableDraft(rep200(), IDS.entryDraft200, { venue: "New Fixture Hall" }));
  assert.equal(edited.venue, "New Fixture Hall");
  assert.equal(edited.revision, 1);
  assert.ok(repo.revisions.some((r) => r.action === "draft_updated" && r.after.venue === "New Fixture Hall"));
  assert.ok(repo.audit.some((e) => e.action === "portal.timetable_draft_updated"));

  // Another level's draft: indistinguishable from missing.
  assert.equal(errKind(await service.updateTimetableDraft(rep200(), IDS.entryDraft300, { venue: "x" })), "not_found");
  // Approved entries cannot be edited as drafts.
  assert.equal(errKind(await service.updateTimetableDraft(rep200(), IDS.entryApprovedMon200, { venue: "x" })), "conflict");
  // Students cannot edit at all.
  assert.equal(errKind(await service.updateTimetableDraft(student200(), IDS.entryDraft200, { venue: "x" })), "forbidden");
});

test("rep cannot approve; admin approves, slot conflicts are typed and leave no partial state", async () => {
  const { service, repo } = harness();
  assert.equal(errKind(await service.approveTimetableEntry(rep200(), IDS.entryDraft200)), "forbidden");
  assert.equal(errKind(await service.approveTimetableEntry(lecturer(), IDS.entryDraft200)), "forbidden");

  // Seed draft occupies the same approved slot (Mon 08:00 SEN201 200L).
  const auditsBefore = repo.audit.length;
  const revisionsBefore = repo.revisions.length;
  const clash = await service.approveTimetableEntry(admin(), IDS.entryDraft200);
  assert.equal(errKind(clash), "conflict");
  assert.match((clash as { message: string }).message, /slot/i);
  const stillDraft = await repo.getTimetableEntry(IDS.entryDraft200);
  assert.equal(stillDraft?.status, "draft", "conflict leaves the draft untouched");
  assert.equal(repo.audit.length, auditsBefore, "no audit row for the failed approval");
  assert.equal(repo.revisions.length, revisionsBefore, "no revision row for the failed approval");

  // A free slot approves cleanly. Wednesday draft by admin himself is
  // self-approval and must be refused even for admins.
  assert.equal(errKind(await service.approveTimetableEntry(admin(), IDS.entryDraftByAdmin)), "forbidden");
  const admin2Draft = okValue(await service.approveTimetableEntry(admin2(), IDS.entryDraftByAdmin));
  assert.equal(admin2Draft.status, "approved");
  assert.equal(admin2Draft.revision, 1);
  assert.ok(repo.revisions.some((r) => r.entryId === IDS.entryDraftByAdmin && r.action === "approved"));
  assert.ok(repo.audit.some((e) => e.action === "portal.timetable_approved"));
  assert.equal(errKind(await service.approveTimetableEntry(admin2(), IDS.entryDraftByAdmin)), "conflict");
});

test("admin reverts approved entries; reps/students cannot; reverted leaves approved reads", async () => {
  const { service, repo } = harness();
  assert.equal(errKind(await service.revertTimetableEntry(rep200(), IDS.entryApprovedMon200)), "forbidden");
  assert.equal(errKind(await service.revertTimetableEntry(admin(), IDS.entryDraft200)), "conflict");
  const reverted = okValue(await service.revertTimetableEntry(admin(), IDS.entryApprovedMon200));
  assert.equal(reverted.status, "reverted");
  assert.equal(reverted.revertedBy, IDS.admin);
  assert.ok(reverted.revertedAt);
  assert.ok(repo.revisions.some((r) => r.action === "reverted"));
  assert.ok(repo.audit.some((e) => e.action === "portal.timetable_reverted"));
  const listed = okValue(await service.listTimetable(student200()));
  assert.ok(!listed.items.some((t) => t.id === IDS.entryApprovedMon200));
});

test("draft queues: rep sees own level only, admin sees all, students see none", async () => {
  const { service } = harness();
  const repQueue = okValue(await service.listTimetableDrafts(rep200()));
  assert.ok(repQueue.items.length > 0 && repQueue.items.every((t) => t.level === "200L"));
  assert.equal(errKind(await service.listTimetableDrafts(rep200(), { level: "300L" })), "forbidden");
  assert.equal(errKind(await service.listTimetableDrafts(student200())), "forbidden");
  const adminQueue = okValue(await service.listTimetableDrafts(admin()));
  assert.ok(adminQueue.items.some((t) => t.level === "300L"));
  const rep300Queue = okValue(await service.listTimetableDrafts(rep300()));
  assert.ok(rep300Queue.items.every((t) => t.level === "300L"));
});

/* ------------------------------------------------------------------ */
/* Resources                                                           */
/* ------------------------------------------------------------------ */

const resourceInput = {
  courseId: IDS.course200, type: "handout" as const, title: "Fixture Handout",
  description: "data fixture", bucket: "fixture-bucket",
  objectKey: "resources/new-fixture/key.pdf", contentType: "application/pdf", sizeBytes: 5000,
};

test("students and dues officers cannot create resources; staff/rep/admin create pending only", async () => {
  const { service, repo } = harness();
  assert.equal(errKind(await service.createResource(student200(), resourceInput)), "forbidden");
  assert.equal(errKind(await service.createResource(principal(IDS.dues, "dues_officer", "200L"), resourceInput)), "forbidden");

  const created = okValue(await service.createResource(rep200(), { ...resourceInput, level: undefined }));
  assert.equal(created.approvalStatus, "pending");
  assert.equal(created.level, "200L", "level defaults from the linked course");
  assert.ok(repo.audit.some((e) => e.action === "portal.resource_created"));
  assert.ok(!JSON.stringify(created).includes("objectKey"), "client DTO carries no storage key");
  assert.ok(!JSON.stringify(created).includes("fixture-bucket"));

  // Pending rows are invisible in lists and downloads.
  const listed = okValue(await service.listResources(rep200()));
  assert.ok(!listed.items.some((r) => r.id === created.id));
  assert.equal(errKind(await service.getResourceDownloadLink(rep200(), created.id)), "not_found");

  // Rep cannot file for another level; lecturer can.
  assert.equal(
    errKind(await service.createResource(rep200(), { ...resourceInput, objectKey: "resources/new-fixture/other.pdf", courseId: null, level: "300L" })),
    "forbidden",
  );
  const lectured = await service.createResource(lecturer(), { ...resourceInput, objectKey: "resources/new-fixture/lec.pdf", courseId: null, level: "300L" });
  assert.equal(lectured.ok, true);
});

test("resource creation validates keys and rejects duplicates without partial state", async () => {
  const { service, repo } = harness();
  for (const objectKey of ["../escape.pdf", "/abs.pdf", "has space.pdf", "user@example.com.pdf", "resources/a%2e%2e/b.pdf"]) {
    assert.equal(
      errKind(await service.createResource(lecturer(), { ...resourceInput, objectKey })),
      "validation",
      objectKey,
    );
  }
  const before = repo.resources.length;
  assert.equal(
    errKind(await service.createResource(lecturer(), { ...resourceInput, objectKey: "resources/aaa/handout.pdf" })),
    "conflict",
  );
  assert.equal(repo.resources.length, before);
  // Smuggled approval fields are rejected by validation.
  assert.equal(
    errKind(await service.createResource(lecturer(), { ...resourceInput, objectKey: "resources/new-fixture/self.pdf", approvalStatus: "approved" } as never)),
    "validation",
  );
});

test("resource decisions are admin-only, never self-decided, and publish/hide correctly", async () => {
  const { service, repo } = harness();
  const created = okValue(await service.createResource(lecturer(), resourceInput));

  assert.equal(errKind(await service.approveResource(rep200(), created.id)), "forbidden");
  assert.equal(errKind(await service.approveResource(student200(), created.id)), "forbidden");
  const approved = okValue(await service.approveResource(admin(), created.id));
  assert.equal(approved.approvalStatus, "approved");
  assert.ok(repo.audit.some((e) => e.action === "portal.resource_approved"));
  assert.equal(errKind(await service.approveResource(admin2(), created.id)), "conflict");

  // Admin uploads cannot be self-approved (another admin can).
  const adminUpload = okValue(await service.createResource(admin(), { ...resourceInput, objectKey: "resources/new-fixture/admin.pdf" }));
  assert.equal(errKind(await service.approveResource(admin(), adminUpload.id)), "forbidden");
  assert.equal(okValue(await service.approveResource(admin2(), adminUpload.id)).approvalStatus, "approved");

  // Reject needs a reason and hides the resource.
  const rejectMe = okValue(await service.createResource(lecturer(), { ...resourceInput, objectKey: "resources/new-fixture/reject.pdf" }));
  assert.equal(errKind(await service.rejectResource(admin(), rejectMe.id, "  ")), "validation");
  const rejected = okValue(await service.rejectResource(admin(), rejectMe.id, "fixture reason"));
  assert.equal(rejected.approvalStatus, "rejected");
  assert.ok(repo.audit.some((e) => e.action === "portal.resource_rejected"));
  assert.equal(errKind(await service.getResource(student200(), rejectMe.id)), "not_found");
});

test("resource lists are approved-only with level/course/type filters and pagination", async () => {
  const { service } = harness();
  const own = okValue(await service.listResources(student200()));
  const ids = own.items.map((r) => r.id);
  assert.ok(ids.includes(IDS.resourceApproved200));
  assert.ok(ids.includes(IDS.resourceApprovedAll));
  assert.ok(!ids.some((id) => [IDS.resourcePending, IDS.resourceRejected, IDS.resourceDeleted, IDS.resourceApproved300].includes(id)));

  const other = okValue(await service.listResources(student200(), { level: "300L" }));
  assert.ok(other.items.some((r) => r.id === IDS.resourceApproved300));
  const byCourse = okValue(await service.listResources(student200(), { courseId: IDS.course200 }));
  assert.ok(byCourse.items.every((r) => r.courseId === IDS.course200));
  const page = okValue(await service.listResources(student200(), { page: 1, pageSize: 1 }));
  assert.equal(page.items.length, 1);
  assert.equal(page.totalPages, page.total);
  const allJson = JSON.stringify(own.items);
  assert.ok(!allJson.includes("fixture-bucket") && !allJson.includes("objectKey"));
});

/* ------------------------------------------------------------------ */
/* Signed links                                                        */
/* ------------------------------------------------------------------ */

test("download links fail closed without storage, and never leak keys or URLs into audit", async () => {
  const closed = harness();
  assert.equal(errKind(await closed.service.getResourceDownloadLink(student200(), IDS.resourceApproved200)), "storage_unavailable");
  assert.equal(errKind(await closed.service.getResourceDownloadLink(student200(), IDS.resourcePending)), "not_found");

  const seen: { bucket: string; objectKey: string; ttl?: number }[] = [];
  const fakeSigner: SignedLinkSigner = {
    async createSignedUrl(req) {
      seen.push({ bucket: req.bucket, objectKey: req.objectKey, ttl: req.expiresInSeconds });
      return { url: "https://storage.invalid/fixture-signed?sig=fixture", expiresAt: new Date(Date.now() + 240_000) };
    },
  };
  const open = harness({ signer: validatingSigner(fakeSigner) });
  const link = okValue(await open.service.getResourceDownloadLink(student200(), IDS.resourceApproved200));
  assert.match(link.url, /^https:/);
  assert.ok(seen[0].objectKey.endsWith("handout.pdf"));
  assert.ok((seen[0].ttl ?? 0) <= 300);
  assert.ok(!JSON.stringify(open.repo.audit).includes("fixture-signed"), "signed URL never audited");
  assert.ok(!JSON.stringify(open.repo.audit).includes("handout.pdf"), "storage key never audited");
});

test("signed-link validation, TTL cap, and fail-closed selection", async () => {
  assert.equal(isValidObjectKey("resources/a/b.pdf"), true);
  for (const bad of ["", "/abs", "../x", "a/../b", "a//b", "a b", "a@b", "a%2Eb", "a\\b", "a?x=1"]) {
    assert.equal(isValidObjectKey(bad), false, bad);
  }
  assert.equal(isValidBucket("fixture-bucket"), true);
  assert.equal(isValidBucket("Bad_Bucket"), false);

  await assert.rejects(() => unavailableSignedLinkSigner.createSignedUrl({ bucket: "bkt", objectKey: "a/b" }), /not available/i);

  const innerCalls: number[] = [];
  const wrapped = validatingSigner({
    async createSignedUrl(req) {
      innerCalls.push(req.expiresInSeconds ?? -1);
      return { url: "https://storage.invalid/x", expiresAt: new Date(Date.now() + 240_000) };
    },
  });
  await wrapped.createSignedUrl({ bucket: "fixture-bucket", objectKey: "a/b.pdf", expiresInSeconds: 9999 });
  assert.deepEqual(innerCalls, [300], "TTL is capped before delegation");
  await assert.rejects(
    () => wrapped.createSignedUrl({ bucket: "fixture-bucket", objectKey: "a/b.pdf", expiresInSeconds: 0 }),
    /lifetime/i,
  );
  const httpOnly = validatingSigner({
    async createSignedUrl() {
      return { url: "http://storage.invalid/x", expiresAt: new Date(Date.now() + 60_000) };
    },
  });
  await assert.rejects(() => httpOnly.createSignedUrl({ bucket: "fixture-bucket", objectKey: "a/b.pdf" }), /not available/i);

  assert.equal(signedLinkStatus({}).available, false);
  assert.ok(signedLinkStatus({}).missing.includes("R2_BUCKET"));
  assert.equal(selectSignedLinkSigner({}).createSignedUrl, unavailableSignedLinkSigner.createSignedUrl);
  const configuredUnwired = selectSignedLinkSigner({
    R2_ENDPOINT: "https://storage.invalid", R2_BUCKET: "fixture-bucket",
    R2_ACCESS_KEY_ID: "fixture", R2_SECRET_ACCESS_KEY: "fixture",
  });
  await assert.rejects(
    () => configuredUnwired.createSignedUrl({ bucket: "fixture-bucket", objectKey: "a/b.pdf" }),
    /not available/i,
  );
});

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

test("search is approved-only, own-level by default, and matches course codes", async () => {
  const { service } = harness();
  const own = okValue(await service.search(student200(), { q: "data" }));
  const kinds = own.items.map((i) => i.kind);
  assert.ok(kinds.includes("course"));
  assert.ok(kinds.includes("notice"));
  assert.ok(kinds.includes("resource"));
  assert.ok(!own.items.some((i) => i.id === IDS.resourcePending || i.id === IDS.resourceRejected || i.id === IDS.resourceDeleted));
  assert.ok(!own.items.some((i) => i.courseCode === "SEN299"), "pending course excluded");
  assert.ok(!own.items.some((i) => i.id === IDS.course300), "other-level course excluded by default");

  const byCode = okValue(await service.search(student200(), { q: "SEN201" }));
  assert.ok(byCode.items.some((i) => i.courseCode === "SEN201"));

  const explicit = okValue(await service.search(student200(), { q: "database", level: "300L" }));
  assert.ok(explicit.items.some((i) => i.id === IDS.course300));

  // Lecturer with no record level searches unrestricted approved content.
  const staff = okValue(await service.search(lecturer(), { q: "database" }));
  assert.ok(staff.items.some((i) => i.id === IDS.course300));

  assert.equal(errKind(await service.search(student200(), { q: "   " })), "validation");
  assert.equal(errKind(await service.search(student200(), { q: "x".repeat(101) })), "validation");
  assert.equal(errKind(await service.search(student200(), { q: "data", level: "900L" as never })), "validation");
});

/* ------------------------------------------------------------------ */
/* Factory + Postgres predicate checks                                 */
/* ------------------------------------------------------------------ */

test("portal factory has no demo fallback: unconfigured and unwired are both unavailable", () => {
  const unconfigured = selectPortalData({});
  assert.equal(unconfigured.kind, "unavailable");
  assert.equal(unconfigured.isDemo, false);
  assert.equal(unconfigured.demoLabel, null);
  assert.equal(unconfigured.service, null);
  assert.match(unconfigured.reason, /DATABASE_URL/);

  const unwired = selectPortalData({ DATABASE_URL: "postgres://fixture.invalid/db" });
  assert.equal(unwired.kind, "unavailable");
  assert.equal(unwired.service, null);

  assert.equal(getPortalService({}), null);
  assert.equal(portalServiceStatus({}).available, false);
  assert.ok(portalServiceStatus({}).missing.includes("DATABASE_URL"));
});

interface SqlCall { text: string; params: unknown[] }
class FakeExecutor implements SqlExecutor {
  calls: SqlCall[] = [];
  rows: Record<string, unknown>[] = [];
  async query<T extends Record<string, unknown>>(text: string, params: unknown[]): Promise<T[]> {
    this.calls.push({ text, params });
    if (text.includes("COUNT(*)")) return [{ total: 0 }] as unknown as T[];
    return this.rows as unknown as T[];
  }
  async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> { return fn(this); }
}

test("postgres reads carry approved-only predicates in SQL with bound parameters", async () => {
  const executor = new FakeExecutor();
  const repo = createPostgresPortalRepository(executor);
  await repo.listNotices({ levels: ["200L"] }, IDS.student200, { page: 1, pageSize: 20, offset: 0 });
  await repo.listApprovedTimetable({ levels: ["200L"] }, { dayOfWeek: 1 }, { page: 1, pageSize: 20, offset: 0 });
  await repo.listApprovedResources({ levels: ["200L"] }, { type: "handout", page: 1, pageSize: 20, offset: 0 });
  await repo.getApprovedResource(IDS.resourceApproved200);
  await repo.search({ levels: ["200L"] }, "data fixtures", { page: 1, pageSize: 20, offset: 0 });

  assert.ok(executor.calls.length >= 8);
  for (const call of executor.calls) {
    assert.match(call.text, /deleted_at IS NULL/, call.text);
    assert.match(call.text, /approval_status = 'approved'|status = 'approved'/, call.text);
    assert.ok(!call.text.includes("200L"), `level interpolated: ${call.text}`);
    assert.ok(!call.text.includes("data fixtures"), `query interpolated: ${call.text}`);
  }
  const searchCalls = executor.calls.filter((c) => c.text.includes("websearch_to_tsquery"));
  assert.ok(searchCalls.length >= 2);
  for (const call of searchCalls) {
    assert.equal(call.params[0], "data fixtures", "search text travels as a bound parameter");
  }
  assert.ok(executor.calls.some((c) => c.text.includes("similarity(c.code")));
});

test("postgres factory wires a service only with config and executor together", () => {
  const executor = new FakeExecutor();
  const selection = selectPortalData({ DATABASE_URL: "postgres://fixture.invalid/db" }, { executor });
  assert.equal(selection.kind, "database");
  assert.ok(selection.service);
});
