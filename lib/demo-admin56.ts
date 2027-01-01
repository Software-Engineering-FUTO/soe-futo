/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Sample data for the Phase 5/6 demo shells ONLY. The real data layer
 * is lib/admin-projects (fail-closed until a database executor is
 * wired; its API answers 503). Nothing here is a real account, count,
 * or department record — every screen using this file is labelled
 * demo/sample, and actions change local page state only.
 */

export type DemoRole = "student" | "class_rep" | "lecturer" | "dues_officer" | "admin";

export const DEMO_ROLE_LABELS: Record<DemoRole, string> = {
  student: "Student",
  class_rep: "Class rep",
  lecturer: "Lecturer",
  dues_officer: "Dues officer",
  admin: "Admin",
};

export interface DemoAccount {
  id: string;
  name: string;
  detail: string;
  role: DemoRole;
  status: "active" | "email_unverified" | "suspended";
  level: string | null;
}

export const demoAccounts: DemoAccount[] = [
  { id: "acc-1", name: "Sample Admin", detail: "admin@sample.invalid", role: "admin", status: "active", level: null },
  { id: "acc-2", name: "Sample Lecturer", detail: "lecturer@sample.invalid", role: "lecturer", status: "active", level: null },
  { id: "acc-3", name: "Sample Class Rep", detail: "rep200@sample.invalid", role: "class_rep", status: "active", level: "200L" },
  { id: "acc-4", name: "Sample Dues Officer", detail: "dues@sample.invalid", role: "dues_officer", status: "email_unverified", level: null },
  { id: "acc-5", name: "Sample Student A", detail: "200L · class-list linked (sample)", role: "student", status: "active", level: "200L" },
  { id: "acc-6", name: "Sample Student B", detail: "300L · class-list linked (sample)", role: "student", status: "suspended", level: "300L" },
];

export type DemoContentKind =
  | "courses" | "announcements" | "timetable" | "showcase"
  | "events" | "elections" | "dues_items" | "staff";

export const DEMO_CONTENT_KIND_LABELS: Record<DemoContentKind, string> = {
  courses: "Courses",
  announcements: "Announcements",
  timetable: "Timetable",
  showcase: "Showcase",
  events: "Events",
  elections: "Elections",
  dues_items: "Dues items",
  staff: "Staff",
};

export interface DemoContentItem {
  id: string;
  kind: DemoContentKind;
  title: string;
  subtitle: string;
  status: string;
  deleted?: boolean;
}

export const demoContent: DemoContentItem[] = [
  { id: "c-1", kind: "courses", title: "Sample Course Title", subtitle: "SEN202 · 200L", status: "pending" },
  { id: "c-2", kind: "courses", title: "Approved Sample Course", subtitle: "SEN301 · 300L", status: "approved" },
  { id: "n-1", kind: "announcements", title: "Sample department notice", subtitle: "All levels", status: "pending" },
  { id: "n-2", kind: "announcements", title: "Published sample notice", subtitle: "200L", status: "approved" },
  { id: "t-1", kind: "timetable", title: "Sample Lecture", subtitle: "SEN202 · 200L · Sample Hall", status: "draft" },
  { id: "t-2", kind: "timetable", title: "Approved Sample Lecture", subtitle: "SEN301 · 300L · Sample Lab", status: "approved" },
  { id: "p-1", kind: "showcase", title: "Sample Showcase Project", subtitle: "Sample builders", status: "pending" },
  { id: "p-2", kind: "showcase", title: "Approved Sample Project", subtitle: "Sample team", status: "approved" },
  { id: "e-1", kind: "events", title: "Sample Demo Day", subtitle: "demo_day · Sample Hall", status: "pending" },
  { id: "e-2", kind: "events", title: "Sample Seminar", subtitle: "seminar · Sample Hall", status: "approved" },
  { id: "el-1", kind: "elections", title: "Sample ASES Election", subtitle: "Offices/candidates shell — voting is Phase 8", status: "draft" },
  { id: "d-1", kind: "dues_items", title: "Sample departmental dues", subtitle: "₦5,000 · 200L, 300L — payments are Phase 7", status: "active" },
  { id: "d-2", kind: "dues_items", title: "Archived sample dues", subtitle: "₦2,000 · 100L", status: "archived" },
  { id: "s-1", kind: "staff", title: "Sample Staff Member", subtitle: "Sample role title", status: "pending" },
  { id: "x-1", kind: "announcements", title: "Deleted sample notice", subtitle: "All levels", status: "approved", deleted: true },
  { id: "x-2", kind: "showcase", title: "Deleted sample project", subtitle: "Sample builders", status: "pending", deleted: true },
  { id: "x-3", kind: "courses", title: "Deleted sample course", subtitle: "SEN101 · 100L", status: "approved", deleted: true },
];

export interface DemoAuditEntry {
  id: string;
  time: string;
  actor: string;
  action: string;
  target: string;
}

export const demoAudit: DemoAuditEntry[] = [
  { id: "au-1", time: "Sample · 09:12", actor: "Sample Admin", action: "content.approved", target: "showcase · Approved Sample Project" },
  { id: "au-2", time: "Sample · 08:40", actor: "Sample Class Rep", action: "event.proposed", target: "events · Sample Demo Day" },
  { id: "au-3", time: "Sample · yesterday", actor: "Sample Admin", action: "admin.account_provisioned", target: "user · Sample Dues Officer" },
  { id: "au-4", time: "Sample · yesterday", actor: "Sample Lecturer", action: "submission.needs_changes", target: "submission · Sample SIWES report" },
  { id: "au-5", time: "Sample · Monday", actor: "Sample Admin", action: "content.deleted", target: "announcements · Deleted sample notice" },
];

export const demoUsage = {
  registeredByLevel: [
    { level: "100L", count: 42 }, { level: "200L", count: 68 },
    { level: "300L", count: 55 }, { level: "400L", count: 0 },
    { level: "500L", count: 0 },
  ],
  weeklyActive: 74,
  coursesWithResources: "9 of 14 sample courses",
  showcaseApproved: 6,
  pendingReviews: 5,
};

export type DemoSubmissionStatus = "submitted" | "under_review" | "approved" | "needs_changes";

export const DEMO_SUBMISSION_LABELS: Record<DemoSubmissionStatus, string> = {
  submitted: "Submitted",
  under_review: "Under review",
  approved: "Approved",
  needs_changes: "Needs changes",
};

export interface DemoSubmission {
  id: string;
  type: "SIWES" | "Final-year project";
  title: string;
  supervisorOrCompany: string;
  status: DemoSubmissionStatus;
  comments: { author: string; body: string }[];
}

export const demoSubmissions: DemoSubmission[] = [
  {
    id: "sub-1", type: "SIWES", title: "Sample SIWES report",
    supervisorOrCompany: "Sample Company Ltd (sample)", status: "needs_changes",
    comments: [{ author: "Sample Lecturer (reviewer)", body: "Sample feedback: add your weekly logbook summary, then resubmit." }],
  },
  {
    id: "sub-2", type: "Final-year project", title: "Sample FYP proposal",
    supervisorOrCompany: "Sample Supervisor", status: "under_review",
    comments: [],
  },
  {
    id: "sub-3", type: "SIWES", title: "Approved sample SIWES report",
    supervisorOrCompany: "Sample Organisation", status: "approved",
    comments: [{ author: "Sample Lecturer (reviewer)", body: "Sample approval comment." }],
  },
];
