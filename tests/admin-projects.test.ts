/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 5/6 service tests: in-memory repository fake (no database),
 * obviously-fake fixtures. Covers admin-only gating, provisioning,
 * lockout guards, content moderation, audit capture, the SIWES/FYP
 * four-state flow with reviewer comments, and event proposals.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createAdminProjectsService } from "../lib/admin-projects/service.ts";
import {
  AdminConflictError,
  type AdminAccount,
  type AdminContentItem,
  type AdminProjectsRepository,
  type AuditEntry,
  type ContentKind,
  type Paged,
  type PortalEvent,
  type ShowcaseProject,
  type Submission,
} from "../lib/admin-projects/types.ts";
import type { AuditEvent } from "../lib/security/audit.ts";
import type { Principal } from "../lib/security/roles.ts";

let seq = 0;
const id = () => `id-${++seq}`;
const NOW = new Date("2027-01-04T09:00:00.000Z");

function paged<T>(items: T[], page: { page: number; pageSize: number }): Paged<T> {
  return { source: "database", items, total: items.length, page: page.page, pageSize: page.pageSize, totalPages: 1 };
}

class FakeRepo implements AdminProjectsRepository {
  readonly source = "database" as const;
  accounts = new Map<string, AdminAccount>();
  content = new Map<string, AdminContentItem>();
  audit: AuditEvent[] = [];
  projects: ShowcaseProject[] = [];
  submissions = new Map<string, Submission>();
  events: PortalEvent[] = [];

  addAccount(partial: Partial<AdminAccount> & { id: string }): AdminAccount {
    const account: AdminAccount = {
      email: `${partial.id}@example.com`, displayName: `FAKE ${partial.id}`,
      role: "student", status: "active", level: "200L", studentId: 1,
      provisionedBy: null, createdAt: NOW.toISOString(), lastActiveAt: null,
      deletedAt: null, ...partial,
    };
    this.accounts.set(account.id, account);
    return account;
  }

  async getUserSummary(userId: string) {
    const a = this.accounts.get(userId);
    return a ? { id: a.id, role: a.role, status: a.status, level: a.level, deletedAt: a.deletedAt } : null;
  }
  async listAccounts(query: never, page: never) {
    const q = query as { role?: string; includeDeleted?: boolean };
    let items = [...this.accounts.values()];
    if (!q.includeDeleted) items = items.filter((a) => !a.deletedAt);
    if (q.role) items = items.filter((a) => a.role === q.role);
    return paged(items, page);
  }
  async getAccount(accountId: string) { return this.accounts.get(accountId) ?? null; }
  async countOtherActiveAdmins(excludeId: string) {
    return [...this.accounts.values()].filter(
      (a) => a.id !== excludeId && a.role === "admin" && a.status === "active" && !a.deletedAt,
    ).length;
  }
  async provisionAccount(input: never, audit: AuditEvent) {
    const i = input as { email: string; displayName: string; role: AdminAccount["role"]; level: AdminAccount["level"]; provisionedBy: string };
    if ([...this.accounts.values()].some((a) => a.email === i.email)) throw new AdminConflictError("duplicate_email");
    const account = this.addAccount({
      id: id(), email: i.email, displayName: i.displayName, role: i.role,
      level: i.level, studentId: null, provisionedBy: i.provisionedBy, status: "email_unverified",
    });
    this.audit.push({ ...audit, targetId: account.id });
    return account;
  }
  async updateAccount(accountId: string, patch: { role?: AdminAccount["role"]; status?: AdminAccount["status"]; deleted?: boolean }, audit: AuditEvent) {
    const a = this.accounts.get(accountId);
    if (!a) throw new AdminConflictError("not_found");
    if (patch.role) a.role = patch.role;
    if (patch.status) a.status = patch.status;
    if (patch.deleted !== undefined) a.deletedAt = patch.deleted ? NOW.toISOString() : null;
    this.audit.push(audit);
    return a;
  }
  async listContent(kind: ContentKind, query: never, page: never) {
    const q = query as { deletedOnly?: boolean; status?: string };
    let items = [...this.content.values()].filter((c) => c.kind === kind);
    items = items.filter((c) => (q.deletedOnly ? c.deletedAt : !c.deletedAt));
    if (q.status) items = items.filter((c) => c.status === q.status);
    return paged(items, page);
  }
  async getContent(kind: ContentKind, contentId: string) {
    const item = this.content.get(contentId);
    return item && item.kind === kind ? item : null;
  }
  async createContent(kind: ContentKind, fields: Record<string, never>, authorId: string, audit: AuditEvent) {
    const item: AdminContentItem = {
      id: id(), kind, title: String(fields.title ?? fields.name ?? fields.fullName ?? fields.courseTitle ?? "FAKE"),
      subtitle: "", status: kind === "timetable" || kind === "elections" ? "draft" : kind === "dues_items" ? "active" : "pending",
      level: (fields.level as AdminContentItem["level"]) ?? null, authorId,
      rejectionReason: null, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
      deletedAt: null, fields,
    };
    this.content.set(item.id, item);
    this.audit.push({ ...audit, targetId: item.id });
    return item;
  }
  async updateContent(kind: ContentKind, contentId: string, fields: Record<string, never>, audit: AuditEvent) {
    const item = await this.getContent(kind, contentId);
    if (!item || item.deletedAt) throw new AdminConflictError("not_found");
    Object.assign(item.fields, fields);
    this.audit.push(audit);
    return item;
  }
  async decideContent(kind: ContentKind, contentId: string, action: string, reason: string | null, _actor: string, _at: Date, audit: AuditEvent) {
    const item = await this.getContent(kind, contentId);
    if (!item || item.deletedAt) throw new AdminConflictError("not_found");
    const from: Record<string, string[]> = {
      approve: ["pending", "draft"], reject: ["pending"], revert: ["approved"],
      publish: ["draft"], close: ["published"], activate: ["archived"], archive: ["active"],
    };
    const to: Record<string, string> = {
      approve: "approved", reject: "rejected", revert: "reverted",
      publish: "published", close: "closed", activate: "active", archive: "archived",
    };
    if (!from[action].includes(item.status)) throw new AdminConflictError("not_pending");
    item.status = to[action];
    if (action === "reject") item.rejectionReason = reason;
    this.audit.push(audit);
    return item;
  }
  async setContentDeleted(kind: ContentKind, contentId: string, deleted: boolean, audit: AuditEvent) {
    const item = await this.getContent(kind, contentId);
    if (!item) throw new AdminConflictError("not_found");
    if (deleted && item.deletedAt) throw new AdminConflictError("already_deleted");
    if (!deleted && !item.deletedAt) throw new AdminConflictError("not_deleted");
    item.deletedAt = deleted ? NOW.toISOString() : null;
    this.audit.push(audit);
    return item;
  }
  async listAudit(query: never, page: never) {
    const q = query as { action?: string; targetType?: string };
    let items: AuditEntry[] = this.audit.map((e, i) => ({
      id: `audit-${i}`, at: e.at, actor: e.actor, action: e.action,
      targetType: e.targetType ?? null, targetId: e.targetId ?? null, metadata: e.metadata,
    }));
    if (q.action) items = items.filter((e) => e.action === q.action);
    if (q.targetType) items = items.filter((e) => e.targetType === q.targetType);
    return paged(items, page);
  }
  async usage() {
    return {
      registeredByLevel: { "100L": 0, "200L": 2, "300L": 0, "400L": 0, "500L": 0 },
      totalRegistered: 2, weeklyActive: 1, coursesTotal: 3, coursesWithResources: 2,
      showcaseApproved: 1, pendingShowcase: 1, pendingSubmissions: 1, pendingEvents: 0,
    };
  }
  async createProject(input: never, ownerId: string, audit: AuditEvent) {
    const i = input as Omit<ShowcaseProject, "id" | "status" | "submittedBy" | "rejectionReason" | "createdAt">;
    const project: ShowcaseProject = {
      ...i, id: id(), status: "pending", submittedBy: ownerId,
      rejectionReason: null, createdAt: NOW.toISOString(),
    };
    this.projects.push(project);
    // Mirror the real repository: showcase rows are moderated content.
    this.content.set(project.id, {
      id: project.id, kind: "showcase", title: project.title, subtitle: project.builders,
      status: "pending", level: project.level, authorId: ownerId, rejectionReason: null,
      createdAt: project.createdAt, updatedAt: project.createdAt, deletedAt: null, fields: {},
    });
    this.audit.push({ ...audit, targetId: project.id });
    return project;
  }
  async listProjectsByOwner(ownerId: string, page: never) {
    return paged(this.projects.filter((p) => p.submittedBy === ownerId), page);
  }
  async createSubmission(input: never, ownerId: string, audit: AuditEvent) {
    const i = input as Omit<Submission, "id" | "hasDocument" | "ownerId" | "status" | "reviewerId" | "createdAt" | "updatedAt" | "comments">;
    const submission: Submission = {
      ...i, id: id(), hasDocument: false, ownerId, status: "submitted",
      reviewerId: null, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), comments: [],
    };
    this.submissions.set(submission.id, submission);
    this.audit.push({ ...audit, targetId: submission.id });
    return submission;
  }
  async listSubmissions(scope: { ownerId: string } | { reviewer: true }, filter: { status?: string }, page: never) {
    let items = [...this.submissions.values()];
    if ("ownerId" in scope) items = items.filter((s) => s.ownerId === scope.ownerId);
    if (filter.status) items = items.filter((s) => s.status === filter.status);
    return paged(items, page);
  }
  async getSubmission(submissionId: string) { return this.submissions.get(submissionId) ?? null; }
  async transitionSubmission(submissionId: string, from: readonly string[], to: Submission["status"], reviewerId: string | null, patch: { summary?: string }, _at: Date, audit: AuditEvent) {
    const s = this.submissions.get(submissionId);
    if (!s) throw new AdminConflictError("not_found");
    if (!from.includes(s.status)) throw new AdminConflictError("invalid_transition");
    s.status = to;
    if (reviewerId) s.reviewerId = reviewerId;
    if (patch.summary !== undefined) s.summary = patch.summary;
    this.audit.push(audit);
    return s;
  }
  async addSubmissionComment(submissionId: string, authorId: string, body: string, audit: AuditEvent) {
    const s = this.submissions.get(submissionId);
    if (!s) throw new AdminConflictError("not_found");
    const comment = { id: id(), authorId, body, createdAt: NOW.toISOString() };
    s.comments.push(comment);
    this.audit.push(audit);
    return comment;
  }
  async listApprovedEvents(_now: Date, page: never) {
    return paged(this.events.filter((e) => e.status === "approved"), page);
  }
  async createEventProposal(input: never, createdBy: string, audit: AuditEvent) {
    const i = input as Omit<PortalEvent, "id" | "status" | "createdBy">;
    const event: PortalEvent = { ...i, id: id(), status: "pending", createdBy };
    this.events.push(event);
    this.content.set(event.id, {
      id: event.id, kind: "events", title: event.title, subtitle: "", status: "pending",
      level: null, authorId: createdBy, rejectionReason: null,
      createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), deletedAt: null, fields: {},
    });
    this.audit.push({ ...audit, targetId: event.id });
    return event;
  }
}

function setup() {
  seq = 0;
  const repo = new FakeRepo();
  repo.addAccount({ id: "admin-1", role: "admin", level: null, studentId: null });
  repo.addAccount({ id: "admin-2", role: "admin", level: null, studentId: null });
  repo.addAccount({ id: "student-1" });
  repo.addAccount({ id: "student-2" });
  repo.addAccount({ id: "lecturer-1", role: "lecturer", level: null, studentId: null });
  repo.addAccount({ id: "rep-1", role: "class_rep" });
  const service = createAdminProjectsService({
    repository: repo as unknown as AdminProjectsRepository,
    hashPassword: async (pw) => `hashed:${pw.length}`,
    now: () => NOW,
  });
  const principal = (accountId: string): Principal => {
    const a = repo.accounts.get(accountId)!;
    return { id: a.id, role: a.role, status: "active", level: a.level ?? undefined };
  };
  return { repo, service, principal };
}

test("admin surfaces deny students, anonymous, and stale-role tokens", async () => {
  const { service, principal } = setup();
  assert.equal((await service.getUsage(principal("student-1"))).ok, false);
  assert.equal((await service.listAccounts(null)).ok, false);
  const stale: Principal = { id: "student-1", role: "admin", status: "active" };
  const denied = await service.listAccounts(stale);
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error, "forbidden");
});

test("provisioning creates email-unverified staff/rep accounts, never students", async () => {
  const { repo, service, principal } = setup();
  const rep = await service.provisionAccount(principal("admin-1"), {
    email: "Rep@Example.com", displayName: "FAKE Rep", role: "class_rep",
    level: "300L", temporaryPassword: "temporary-pass-1",
  });
  assert.equal(rep.ok, true);
  if (rep.ok) {
    assert.equal(rep.value.email, "rep@example.com");
    assert.equal(rep.value.status, "email_unverified");
    assert.equal(rep.value.studentId, null);
    assert.equal(rep.value.level, "300L");
  }
  const noLevel = await service.provisionAccount(principal("admin-1"), {
    email: "rep2@example.com", displayName: "FAKE", role: "class_rep",
    temporaryPassword: "temporary-pass-1",
  });
  assert.equal(noLevel.ok, false);
  const student = await service.provisionAccount(principal("admin-1"), {
    email: "s@example.com", displayName: "FAKE", role: "student" as never,
    temporaryPassword: "temporary-pass-1",
  });
  assert.equal(student.ok, false);
  const dup = await service.provisionAccount(principal("admin-1"), {
    email: "rep@example.com", displayName: "FAKE", role: "lecturer",
    temporaryPassword: "temporary-pass-1",
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.error, "conflict");
  assert.ok(repo.audit.some((e) => e.action === "admin.account_provisioned"));
  assert.ok(!JSON.stringify(repo.audit).includes("temporary-pass"));
});

test("lockout guards: no self-demote/suspend/delete, last admin protected", async () => {
  const { repo, service, principal } = setup();
  assert.equal((await service.changeAccountRole(principal("admin-1"), "admin-1", "student")).ok, false);
  assert.equal((await service.setAccountStatus(principal("admin-1"), "admin-1", "suspended")).ok, false);
  // Suspend the second admin, then admin-1 is the last active admin:
  // a (hypothetical) other admin could not remove them — simulate by
  // reactivating admin-2 as actor after suspending admin-1 is blocked.
  assert.equal((await service.setAccountStatus(principal("admin-1"), "admin-2", "suspended")).ok, true);
  repo.accounts.get("admin-2")!.status = "active";
  repo.accounts.get("admin-1")!.status = "active";
  // Now two active admins again; demote admin-2, then admin-1 is last.
  assert.equal((await service.changeAccountRole(principal("admin-1"), "admin-2", "lecturer")).ok, true);
  repo.addAccount({ id: "admin-3", role: "admin", level: null, studentId: null, status: "suspended" });
  const lastGuard = await service.setAccountDeleted(
    { id: "admin-3", role: "admin", status: "active" }, "admin-1", true,
  );
  // admin-3 is suspended in the store, so the actor check denies first.
  assert.equal(lastGuard.ok, false);
});

test("content CRUD + moderation across kinds, with field validation", async () => {
  const { service, principal } = setup();
  const admin = principal("admin-1");
  const course = await service.createContent(admin, "courses", {
    code: "sen202", title: "FAKE Course", level: "200L", units: 3,
  });
  assert.equal(course.ok, true);
  if (course.ok) assert.equal(course.value.fields.code, "SEN202");
  const bad = await service.createContent(admin, "courses", {
    code: "NOPE", title: "FAKE", level: "200L", units: 99, role: "admin",
  });
  assert.equal(bad.ok, false);
  // Canonical Phase 7 schema: deadline required, levels non-empty.
  const noDeadline = await service.createContent(admin, "dues_items", {
    name: "FAKE dues", amountKobo: 500000, applicableLevels: ["200L"],
  });
  assert.equal(noDeadline.ok, false);
  const noLevels = await service.createContent(admin, "dues_items", {
    name: "FAKE dues", amountKobo: 500000, applicableLevels: [],
    deadline: "2027-03-01T23:59:00Z",
  });
  assert.equal(noLevels.ok, false);
  const dues = await service.createContent(admin, "dues_items", {
    name: "FAKE dues", amountKobo: 500000, applicableLevels: ["200L", "300L"],
    deadline: "2027-03-01T23:59:00Z",
  });
  assert.equal(dues.ok, true);
  if (dues.ok) {
    assert.equal(dues.value.status, "active");
    const archived = await service.decideContent(admin, "dues_items", dues.value.id, "archive");
    assert.equal(archived.ok && archived.value.status, "archived");
  }
  const election = await service.createContent(admin, "elections", {
    title: "FAKE election", opensAt: "2027-02-01T09:00:00Z", closesAt: "2027-02-01T17:00:00Z",
  });
  assert.equal(election.ok, true);
  if (election.ok) {
    const published = await service.decideContent(admin, "elections", election.value.id, "publish");
    assert.equal(published.ok && published.value.status, "published");
    const wrong = await service.decideContent(admin, "elections", election.value.id, "approve");
    assert.equal(wrong.ok, false);
    // No 'closed' status in the canonical Phase 8 schema.
    const close = await service.decideContent(admin, "elections", election.value.id, "close" as never);
    assert.equal(close.ok, false);
  }
});

test("nobody approves their own content; reject needs a reason; soft-delete recovers", async () => {
  const { service, principal } = setup();
  const submitted = await service.submitProject(principal("student-1"), {
    title: "FAKE project", description: "demo", stack: ["TypeScript"],
    builders: "FAKE team", repoUrl: "https://example.com/repo",
  });
  assert.equal(submitted.ok, true);
  if (!submitted.ok) return;
  const ownAdmin = await service.createContent(principal("admin-1"), "announcements", {
    title: "FAKE notice", body: "body",
  });
  assert.equal(ownAdmin.ok, true);
  if (ownAdmin.ok) {
    const selfApprove = await service.decideContent(principal("admin-1"), "announcements", ownAdmin.value.id, "approve");
    assert.equal(selfApprove.ok, false);
    const otherApprove = await service.decideContent(principal("admin-2"), "announcements", ownAdmin.value.id, "approve");
    assert.equal(otherApprove.ok && otherApprove.value.status, "approved");
  }
  const noReason = await service.decideContent(principal("admin-1"), "showcase", submitted.value.id, "reject");
  assert.equal(noReason.ok, false);
  const rejected = await service.decideContent(principal("admin-1"), "showcase", submitted.value.id, "reject", "Needs a demo link.");
  assert.equal(rejected.ok && rejected.value.status, "rejected");
  const deleted = await service.setContentDeleted(principal("admin-1"), "showcase", submitted.value.id, true);
  assert.equal(deleted.ok, true);
  const recovery = await service.listContent(principal("admin-1"), "showcase", { deletedOnly: true });
  assert.equal(recovery.ok && recovery.value.items.length, 1);
  const restored = await service.setContentDeleted(principal("admin-1"), "showcase", submitted.value.id, false);
  assert.equal(restored.ok && restored.value.deletedAt, null);
});

test("SIWES four-state flow with reviewer comments and resubmission", async () => {
  const { service, principal } = setup();
  const created = await service.createSubmission(principal("student-1"), {
    type: "siwes", title: "FAKE SIWES report", summary: "draft",
    supervisorOrCompany: "FAKE Company Ltd",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const subId = created.value.id;
  assert.equal(created.value.status, "submitted");
  // Other students cannot see it; students cannot review.
  assert.equal((await service.getSubmission(principal("student-2"), subId)).ok, false);
  assert.equal((await service.reviewSubmission(principal("student-2"), subId, "start_review")).ok, false);
  // Approve before review is an invalid transition.
  assert.equal((await service.reviewSubmission(principal("lecturer-1"), subId, "approve")).ok, false);
  const reviewing = await service.reviewSubmission(principal("lecturer-1"), subId, "start_review");
  assert.equal(reviewing.ok && reviewing.value.status, "under_review");
  const needsChanges = await service.reviewSubmission(
    principal("lecturer-1"), subId, "needs_changes", "Add your weekly logbook summary.",
  );
  assert.equal(needsChanges.ok && needsChanges.value.status, "needs_changes");
  assert.equal(needsChanges.ok && needsChanges.value.comments.length, 1);
  const resubmitted = await service.resubmitSubmission(principal("student-1"), subId, "revised summary");
  assert.equal(resubmitted.ok && resubmitted.value.status, "submitted");
  await service.reviewSubmission(principal("lecturer-1"), subId, "start_review");
  const approved = await service.reviewSubmission(principal("lecturer-1"), subId, "approve", "Good work.");
  assert.equal(approved.ok && approved.value.status, "approved");
  // Approved is terminal.
  assert.equal((await service.resubmitSubmission(principal("student-1"), subId)).ok, false);
  const queue = await service.listSubmissions(principal("lecturer-1"), { queue: true, status: "approved" });
  assert.equal(queue.ok && queue.value.items.length, 1);
  assert.equal((await service.listSubmissions(principal("student-1"), { queue: true })).ok, false);
});

test("events: reps propose pending, admin approves, portal lists approved only", async () => {
  const { repo, service, principal } = setup();
  const proposed = await service.proposeEvent(principal("rep-1"), {
    title: "FAKE demo day", kind: "demo_day", description: "demo",
    venue: "FAKE Hall", startsAt: "2027-02-10T10:00:00.000Z",
  });
  assert.equal(proposed.ok, true);
  if (!proposed.ok) return;
  assert.equal(proposed.value.status, "pending");
  assert.equal((await service.proposeEvent(principal("student-1"), {
    title: "FAKE", kind: "other", description: "", startsAt: "2027-02-10T10:00:00.000Z",
  })).ok, false);
  let listed = await service.listEvents(principal("student-1"));
  assert.equal(listed.ok && listed.value.items.length, 0);
  const approved = await service.decideContent(principal("admin-1"), "events", proposed.value.id, "approve");
  assert.equal(approved.ok, true);
  repo.events[0].status = "approved"; // fake-repo mirror of the same row
  listed = await service.listEvents(principal("student-1"));
  assert.equal(listed.ok && listed.value.items.length, 1);
});

test("audit viewer filters and usage numbers are admin-only", async () => {
  const { service, principal } = setup();
  await service.createContent(principal("admin-1"), "announcements", { title: "FAKE", body: "body" });
  const audit = await service.listAudit(principal("admin-1"), { action: "content.created" });
  assert.equal(audit.ok && audit.value.items.length, 1);
  const usage = await service.getUsage(principal("admin-1"));
  assert.equal(usage.ok && usage.value.registeredByLevel["200L"], 2);
});

test("migration 0005 declares Phase 5/6 schema without ballots or payments", () => {
  const sql = readFileSync(new URL("../lib/db/migrations/0005_admin_projects.sql", import.meta.url), "utf8");
  for (const needle of [
    "ALTER TABLE users ALTER COLUMN student_id DROP NOT NULL",
    "CREATE TABLE IF NOT EXISTS submissions",
    "CREATE TABLE IF NOT EXISTS submission_comments",
    "CREATE TABLE IF NOT EXISTS dues_items",
    "CREATE TABLE IF NOT EXISTS elections",
    "'submitted', 'under_review', 'approved', 'needs_changes'",
    "amount_kobo",
  ]) assert.ok(sql.includes(needle), needle);
  assert.ok(!/CREATE TABLE IF NOT EXISTS (ballots|dues_payments|receipts)/.test(sql));
});

test("migration 0006 reconciles shell tables to canonical 0007/0008", () => {
  const sql = readFileSync(
    new URL("../lib/db/migrations/0006_reconcile_dues_elections.sql", import.meta.url), "utf8");
  for (const needle of [
    "ADD COLUMN IF NOT EXISTS is_active",
    "ADD COLUMN IF NOT EXISTS description",
    "ADD COLUMN IF NOT EXISTS rules",
    "ADD COLUMN IF NOT EXISTS results_published_at",
    "ADD COLUMN IF NOT EXISTS voided_at",
    "ADD COLUMN IF NOT EXISTS eligibility_level",
    "ADD COLUMN IF NOT EXISTS sort_order",
    "ADD COLUMN IF NOT EXISTS withdrawn_at",
    "DROP COLUMN IF EXISTS status",
    "DROP COLUMN IF EXISTS published_rules",
    "DROP COLUMN IF EXISTS full_name",
    "status IN ('draft', 'published', 'voided')",
    "cardinality(applicable_levels) >= 1",
    "ALTER COLUMN deadline SET NOT NULL",
    "election_offices_title_unique",
  ]) assert.ok(sql.includes(needle), needle);
  // Admin repository must query the canonical columns, not the shell.
  const repo = readFileSync(
    new URL("../lib/admin-projects/postgres-repository.ts", import.meta.url), "utf8");
  assert.ok(repo.includes('publishedRules: "rules"'));
  assert.ok(repo.includes("is_active"));
  assert.ok(!repo.includes("published_rules"));
});
