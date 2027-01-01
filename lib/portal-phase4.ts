// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
//
// Pure demo logic for portal Phase 4 slice B: sample past questions,
// course-code normalisation, notice scope/read helpers, timetable draft
// state machine, profile/upload validation and grouped portal search.
// Everything here is local/sample only — no storage, no API calls.

import type { Announcement, Course, Level, TimetableEntry } from "./sample-data.ts";
import type { Material } from "./demo-portal-data.ts";

// ---------------------------------------------------------------------------
// Course codes
// ---------------------------------------------------------------------------

/** "sen 201", "SEN-201" and " sen.201 " all become "SEN201"; no code -> null. */
export function normalizeCourseCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{2,4}\d{3}$/.test(cleaned)) return null;
  return cleaned;
}

export function levelFromCourseCode(code: string): Level | null {
  const normalized = normalizeCourseCode(code);
  if (!normalized) return null;
  const digit = normalized.replace(/^[A-Z]+/, "").charAt(0);
  const byDigit: Record<string, Level> = {
    "1": "100L",
    "2": "200L",
    "3": "300L",
    "4": "400L",
    "5": "500L",
  };
  return byDigit[digit] ?? null;
}

// ---------------------------------------------------------------------------
// Notices: scope + read state (local only)
// ---------------------------------------------------------------------------

export type NoticeScopeFilter = "all" | "department" | "my-level";

export function noticesForLevel(
  notices: Announcement[],
  level: Level,
): Announcement[] {
  return notices.filter((n) => n.level === "All levels" || n.level === level);
}

export function filterNoticesByScope(
  notices: Announcement[],
  scope: NoticeScopeFilter,
  level: Level,
): Announcement[] {
  const visible = noticesForLevel(notices, level);
  if (scope === "department") {
    return visible.filter((n) => n.level === "All levels");
  }
  if (scope === "my-level") {
    return visible.filter((n) => n.level === level);
  }
  return visible;
}

export function countUnreadNotices(
  notices: Announcement[],
  readIds: readonly string[],
): number {
  const read = new Set(readIds);
  return notices.filter((n) => !read.has(n.id)).length;
}

export function toggleNoticeRead(
  readIds: readonly string[],
  id: string,
): string[] {
  return readIds.includes(id)
    ? readIds.filter((readId) => readId !== id)
    : [...readIds, id];
}

export function markNoticesRead(
  readIds: readonly string[],
  idsToMark: readonly string[],
): string[] {
  return [...new Set([...readIds, ...idsToMark])];
}

// ---------------------------------------------------------------------------
// Past questions (sample library)
// ---------------------------------------------------------------------------

export type PastQuestionStatus = "Approved sample" | "Pending approval";
export type PastQuestionSemester = "Harmattan" | "Rain";

export interface PastQuestion {
  id: string;
  courseCode: string;
  courseTitle: string;
  level: Level;
  session: string;
  semester: PastQuestionSemester;
  examType: string;
  uploader: string;
  status: PastQuestionStatus;
  fileFormat: string;
  fileSize: string;
  filePages: string;
  uploadedDate: string;
  fileName: string;
}

const SAMPLE_UPLOADER = "Sample uploader";

export const samplePastQuestions: PastQuestion[] = [
  { id: "pq1", courseCode: "SEN201", courseTitle: "Sample: Data Structures", level: "200L", session: "2025/2026", semester: "Harmattan", examType: "Exam", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 1.2 MB", filePages: "Sample: 4 pages", uploadedDate: "2026-11-15", fileName: "sample-sen201-2025-exam.pdf" },
  { id: "pq2", courseCode: "SEN201", courseTitle: "Sample: Data Structures", level: "200L", session: "2024/2025", semester: "Rain", examType: "Test", uploader: SAMPLE_UPLOADER, status: "Pending approval", fileFormat: "PDF", fileSize: "Sample: 0.8 MB", filePages: "Sample: 2 pages", uploadedDate: "2026-11-18", fileName: "sample-sen201-2024-test.pdf" },
  { id: "pq3", courseCode: "SEN101", courseTitle: "Sample: Introduction to Software Engineering", level: "100L", session: "2025/2026", semester: "Harmattan", examType: "Exam", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 1.0 MB", filePages: "Sample: 3 pages", uploadedDate: "2026-11-14", fileName: "sample-sen101-2025-exam.pdf" },
  { id: "pq4", courseCode: "SEN301", courseTitle: "Sample: Database Systems", level: "300L", session: "2025/2026", semester: "Harmattan", examType: "Exam", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 1.5 MB", filePages: "Sample: 5 pages", uploadedDate: "2026-11-16", fileName: "sample-sen301-2025-exam.pdf" },
  { id: "pq5", courseCode: "SEN202", courseTitle: "Sample: Object-Oriented Programming", level: "200L", session: "2024/2025", semester: "Harmattan", examType: "Quiz", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 0.4 MB", filePages: "Sample: 1 page", uploadedDate: "2026-11-10", fileName: "sample-sen202-2024-quiz.pdf" },
  { id: "pq6", courseCode: "SEN302", courseTitle: "Sample: Operating Systems", level: "300L", session: "2025/2026", semester: "Rain", examType: "Exam", uploader: SAMPLE_UPLOADER, status: "Pending approval", fileFormat: "PDF", fileSize: "Sample: 1.1 MB", filePages: "Sample: 4 pages", uploadedDate: "2026-11-19", fileName: "sample-sen302-2025-exam.pdf" },
  { id: "pq7", courseCode: "SEN401", courseTitle: "Sample: Software Architecture", level: "400L", session: "2025/2026", semester: "Harmattan", examType: "Exam", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 1.3 MB", filePages: "Sample: 6 pages", uploadedDate: "2026-11-12", fileName: "sample-sen401-2025-exam.pdf" },
  { id: "pq8", courseCode: "SEN501", courseTitle: "Sample: Final-Year Project Studio", level: "500L", session: "2025/2026", semester: "Rain", examType: "Test", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 0.9 MB", filePages: "Sample: 3 pages", uploadedDate: "2026-11-11", fileName: "sample-sen501-2025-test.pdf" },
  { id: "pq9", courseCode: "MTH101", courseTitle: "Sample: General Mathematics", level: "100L", session: "2024/2025", semester: "Harmattan", examType: "Exam", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 1.4 MB", filePages: "Sample: 4 pages", uploadedDate: "2026-11-09", fileName: "sample-mth101-2024-exam.pdf" },
  { id: "pq10", courseCode: "SEN203", courseTitle: "Sample: Web Development Basics", level: "200L", session: "2025/2026", semester: "Rain", examType: "Exam", uploader: SAMPLE_UPLOADER, status: "Approved sample", fileFormat: "PDF", fileSize: "Sample: 1.6 MB", filePages: "Sample: 5 pages", uploadedDate: "2026-11-17", fileName: "sample-sen203-2025-exam.pdf" },
];

/** Pending sample items stay visible as "awaiting approval" but are never downloadable. */
export function isPastQuestionDownloadable(item: PastQuestion): boolean {
  return item.status === "Approved sample";
}

export function filterPastQuestions(
  items: PastQuestion[],
  options: { query: string; level?: Level | "all" | "my-level"; currentLevel?: Level },
): PastQuestion[] {
  const { query, currentLevel } = options;
  const levelFilter = options.level ?? "all";
  const effectiveLevel: Level | null =
    levelFilter === "my-level" ? (currentLevel ?? null) : levelFilter === "all" ? null : levelFilter;
  const q = query.trim().toLowerCase();
  const normalizedQuery = normalizeCourseCode(query);
  return items.filter((item) => {
    if (effectiveLevel && item.level !== effectiveLevel) return false;
    if (!q) return true;
    if (normalizedQuery && item.courseCode === normalizedQuery) return true;
    return [item.courseCode, item.courseTitle, item.session, item.semester, item.examType, item.uploader, item.status]
      .some((field) => field.toLowerCase().includes(q));
  });
}

export interface PastQuestionUploadInput {
  courseCode: string;
  session: string;
  semester: string;
  examType?: string;
  fileName: string;
}

export type PastQuestionUploadErrors = Partial<
  Record<"courseCode" | "session" | "semester" | "fileName", string>
>;

export function validatePastQuestionUpload(
  input: PastQuestionUploadInput,
): PastQuestionUploadErrors {
  const errors: PastQuestionUploadErrors = {};
  if (!normalizeCourseCode(input.courseCode)) {
    errors.courseCode = "Enter a course code like SEN201 (letters then 3 numbers).";
  }
  const session = input.session.trim();
  const sessionMatch = /^(\d{4})\/(\d{4})$/.exec(session);
  if (!sessionMatch || Number(sessionMatch[2]) !== Number(sessionMatch[1]) + 1) {
    errors.session = "Enter a session like 2025/2026.";
  }
  if (input.semester !== "Harmattan" && input.semester !== "Rain") {
    errors.semester = "Choose Harmattan or Rain.";
  }
  const fileName = input.fileName.trim();
  if (!fileName) {
    errors.fileName = "Choose a sample PDF file to attach (demo only — nothing is uploaded).";
  } else if (!/\.pdf$/i.test(fileName)) {
    errors.fileName = "Use a PDF file (sample file name must end in .pdf).";
  }
  return errors;
}

export function createPastQuestionFromUpload(
  input: PastQuestionUploadInput,
  options: { id: string; uploadedDate: string; courseTitle?: string; fallbackLevel: Level },
): PastQuestion {
  const courseCode = normalizeCourseCode(input.courseCode) ?? input.courseCode.trim().toUpperCase();
  return {
    id: options.id,
    courseCode,
    courseTitle: options.courseTitle ?? `Sample: ${courseCode}`,
    level: levelFromCourseCode(courseCode) ?? options.fallbackLevel,
    session: input.session.trim(),
    semester: input.semester === "Rain" ? "Rain" : "Harmattan",
    examType: input.examType?.trim() ? input.examType.trim() : "Exam",
    uploader: "Sample uploader (you — demo)",
    status: "Pending approval",
    fileFormat: "PDF",
    fileSize: "Not stored (demo)",
    filePages: "Not stored (demo)",
    uploadedDate: options.uploadedDate,
    fileName: input.fileName.trim() || "sample-upload.pdf (not stored)",
  };
}

// ---------------------------------------------------------------------------
// Profile validation (local only)
// ---------------------------------------------------------------------------

export interface ProfileFormValues {
  email: string;
  phone: string;
  skills: string;
  github: string;
  portfolio: string;
}

export type ProfileField = keyof ProfileFormValues;
export type ProfileErrors = Partial<Record<ProfileField, string>>;

function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function validateProfile(values: ProfileFormValues): ProfileErrors {
  const errors: ProfileErrors = {};
  const email = values.email.trim();
  if (!email) {
    errors.email = "Enter a contact email (kept on this page only in this demo).";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.email = "Enter a valid email like you@example.com.";
  }
  const phone = values.phone.trim();
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    if (!/^\+?[0-9\s\-()]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
      errors.phone = "Enter a phone number with 7 to 15 digits, or leave it blank.";
    }
  }
  if (values.skills.trim().length > 120) {
    errors.skills = "Keep skills under 120 characters (demo only).";
  }
  const github = values.github.trim();
  if (github) {
    const url = parseHttpUrl(github);
    if (!url || !/(^|\.)github\.com$/i.test(url.hostname)) {
      errors.github = "Enter a github.com link starting with https://, or leave it blank.";
    }
  }
  const portfolio = values.portfolio.trim();
  if (portfolio && !parseHttpUrl(portfolio)) {
    errors.portfolio = "Enter a portfolio link starting with https://, or leave it blank.";
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Timetable workflow: draft -> pending -> approved/rejected, revert
// ---------------------------------------------------------------------------

export type TimetableProposalStatus =
  | "draft"
  | "pending"
  | "approved"
  | "rejected"
  | "reverted";

export interface TimetableProposal {
  id: string;
  kind: "edit" | "add";
  targetId: string | null;
  before: TimetableEntry | null;
  after: TimetableEntry;
  status: TimetableProposalStatus;
  /** Snapshot of published rows taken at approval, for revert. */
  publishedBefore: TimetableEntry[] | null;
  note: string;
}

export interface TimetableLogEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
}

export interface TimetableWorkflowState {
  published: TimetableEntry[];
  proposals: TimetableProposal[];
  log: TimetableLogEntry[];
}

export interface TimetableTransitionResult {
  ok: boolean;
  state: TimetableWorkflowState;
  error?: string;
}

export function timetableProposalStatusLabel(status: TimetableProposalStatus): string {
  switch (status) {
    case "draft": return "Draft";
    case "pending": return "Pending approval";
    case "approved": return "Approved";
    case "rejected": return "Rejected";
    case "reverted": return "Reverted";
  }
}

function cloneRows(rows: TimetableEntry[]): TimetableEntry[] {
  return rows.map((row) => ({ ...row }));
}

function nextLogId(state: TimetableWorkflowState): string {
  return `tt-log-${state.log.length + 1}`;
}

export function createTimetableWorkflow(
  published: TimetableEntry[],
  actor: string,
  at: string,
): TimetableWorkflowState {
  return {
    published: cloneRows(published),
    proposals: [],
    log: [
      {
        id: "tt-log-1",
        at,
        actor,
        action: "Published timetable shown (sample)",
        detail: "Sample published rows for this level. Changes below stay local to this page.",
      },
    ],
  };
}

export function describeProposal(proposal: TimetableProposal): string {
  const { after } = proposal;
  const what = proposal.kind === "edit" ? `Edit ${after.courseCode}` : `Add ${after.courseCode}`;
  return `${what} — ${after.day} ${after.start}–${after.end}, ${after.courseTitle}, ${after.venue}`;
}

export function addDraftProposal(
  state: TimetableWorkflowState,
  input: { id: string; kind: "edit" | "add"; targetId: string | null; after: TimetableEntry; note?: string },
  actor: string,
  at: string,
): TimetableTransitionResult {
  if (state.proposals.some((p) => p.id === input.id)) {
    return { ok: false, state, error: "A proposal with this id already exists (sample)." };
  }
  let before: TimetableEntry | null = null;
  if (input.kind === "edit") {
    const found = state.published.find((row) => row.id === input.targetId);
    if (!found) {
      return { ok: false, state, error: "Choose a published row to edit (sample)." };
    }
    before = { ...found };
  }
  const proposal: TimetableProposal = {
    id: input.id,
    kind: input.kind,
    targetId: input.kind === "edit" ? input.targetId : null,
    before,
    after: { ...input.after },
    status: "draft",
    publishedBefore: null,
    note: input.note?.trim() ?? "",
  };
  const next: TimetableWorkflowState = {
    ...state,
    proposals: [...state.proposals, proposal],
    log: [
      ...state.log,
      { id: nextLogId(state), at, actor, action: "Draft created (sample)", detail: describeProposal(proposal) },
    ],
  };
  return { ok: true, state: next };
}

function transitionProposal(
  state: TimetableWorkflowState,
  proposalId: string,
  action: "submit" | "approve" | "reject" | "revert",
  actor: string,
  at: string,
): TimetableTransitionResult {
  const proposal = state.proposals.find((p) => p.id === proposalId);
  if (!proposal) {
    return { ok: false, state, error: "Sample proposal not found on this page." };
  }
  const required: Record<typeof action, TimetableProposalStatus> = {
    submit: "draft",
    approve: "pending",
    reject: "pending",
    revert: "approved",
  };
  if (proposal.status !== required[action]) {
    const verb = { submit: "submit", approve: "approve", reject: "reject", revert: "revert" }[action];
    return {
      ok: false,
      state,
      error: `Cannot ${verb} a proposal in “${timetableProposalStatusLabel(proposal.status)}” state (sample).`,
    };
  }

  let published = state.published;
  let publishedBefore = proposal.publishedBefore;
  let status: TimetableProposalStatus = proposal.status;
  let logAction = "";
  let logDetail = describeProposal(proposal);

  if (action === "submit") {
    status = "pending";
    logAction = "Submitted for approval (sample)";
    logDetail = `${describeProposal(proposal)}. Published table unchanged until an admin approves.`;
  } else if (action === "approve") {
    publishedBefore = cloneRows(state.published);
    if (proposal.kind === "edit") {
      published = state.published.map((row) =>
        row.id === proposal.targetId ? { ...proposal.after } : row,
      );
    } else {
      published = state.published.some((row) => row.id === proposal.after.id)
        ? state.published
        : [...state.published, { ...proposal.after }];
    }
    status = "approved";
    logAction = "Approved and published locally (sample)";
  } else if (action === "reject") {
    status = "rejected";
    logAction = "Rejected (sample)";
    logDetail = `${describeProposal(proposal)}. Published table unchanged.`;
  } else {
    if (!proposal.publishedBefore) {
      return { ok: false, state, error: "No previous published version to revert to (sample)." };
    }
    published = cloneRows(proposal.publishedBefore);
    status = "reverted";
    logAction = "Reverted to previous published version (sample)";
    logDetail = `${describeProposal(proposal)}. Published table restored locally.`;
  }

  const updated: TimetableProposal = { ...proposal, status, publishedBefore };
  const next: TimetableWorkflowState = {
    published: cloneRows(published),
    proposals: state.proposals.map((p) => (p.id === proposalId ? updated : p)),
    log: [...state.log, { id: nextLogId(state), at, actor, action: logAction, detail: logDetail }],
  };
  return { ok: true, state: next };
}

export function submitProposalForApproval(
  state: TimetableWorkflowState,
  proposalId: string,
  actor: string,
  at: string,
): TimetableTransitionResult {
  return transitionProposal(state, proposalId, "submit", actor, at);
}

export function approveProposal(
  state: TimetableWorkflowState,
  proposalId: string,
  actor: string,
  at: string,
): TimetableTransitionResult {
  return transitionProposal(state, proposalId, "approve", actor, at);
}

export function rejectProposal(
  state: TimetableWorkflowState,
  proposalId: string,
  actor: string,
  at: string,
): TimetableTransitionResult {
  return transitionProposal(state, proposalId, "reject", actor, at);
}

export function revertProposal(
  state: TimetableWorkflowState,
  proposalId: string,
  actor: string,
  at: string,
): TimetableTransitionResult {
  return transitionProposal(state, proposalId, "revert", actor, at);
}

// ---------------------------------------------------------------------------
// Grouped portal search (sample data supplied by the caller)
// ---------------------------------------------------------------------------

export type PortalSearchLevelFilter = "my-level" | "all-levels" | Level;

export interface PortalSearchResults {
  notices: Announcement[];
  courses: Course[];
  materials: Material[];
  pastQuestions: PastQuestion[];
  timetable: TimetableEntry[];
  total: number;
}

function textMatches(queryLower: string, fields: string[]): boolean {
  return fields.some((field) => field.toLowerCase().includes(queryLower));
}

function courseMatches(query: string, code: string): boolean {
  const normalized = normalizeCourseCode(query);
  return normalized !== null && code.toUpperCase() === normalized;
}

export function searchPortal(input: {
  query: string;
  levelFilter: PortalSearchLevelFilter;
  currentLevel: Level;
  notices: Announcement[];
  courses: Course[];
  materials: Material[];
  pastQuestions: PastQuestion[];
  timetable: TimetableEntry[];
}): PortalSearchResults {
  const q = input.query.trim();
  const empty: PortalSearchResults = {
    notices: [], courses: [], materials: [], pastQuestions: [], timetable: [], total: 0,
  };
  if (!q) return empty;
  const qLower = q.toLowerCase();
  const effectiveLevel: Level | null =
    input.levelFilter === "all-levels"
      ? null
      : input.levelFilter === "my-level"
        ? input.currentLevel
        : input.levelFilter;

  const notices = input.notices.filter((n) => {
    if (effectiveLevel && n.level !== "All levels" && n.level !== effectiveLevel) return false;
    return textMatches(qLower, [n.title, n.body, n.date, n.level, n.channel]);
  });
  const courses = input.courses.filter((c) => {
    if (effectiveLevel && c.level !== effectiveLevel) return false;
    return courseMatches(q, c.code) || textMatches(qLower, [c.code, c.title, c.lecturer, ...c.outline, ...c.resources]);
  });
  const materials = input.materials.filter((m) => {
    if (effectiveLevel && m.level !== effectiveLevel) return false;
    return courseMatches(q, m.courseCode) || textMatches(qLower, [m.title, m.courseCode, m.kind, m.updated]);
  });
  const pastQuestions = filterPastQuestions(input.pastQuestions, {
    query: q,
    level: effectiveLevel ?? "all",
  });
  const timetable = input.timetable.filter((t) => {
    if (effectiveLevel && t.level !== effectiveLevel) return false;
    return courseMatches(q, t.courseCode)
      || textMatches(qLower, [t.courseCode, t.courseTitle, t.day, t.venue, t.start, t.end]);
  });

  return {
    notices,
    courses,
    materials,
    pastQuestions,
    timetable,
    total: notices.length + courses.length + materials.length + pastQuestions.length + timetable.length,
  };
}
