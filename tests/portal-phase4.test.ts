/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

/** Portal Phase 4 pure-logic tests. Run with `bun run test` (node --test). */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDraftProposal,
  approveProposal,
  countUnreadNotices,
  createPastQuestionFromUpload,
  createTimetableWorkflow,
  filterNoticesByScope,
  filterPastQuestions,
  isPastQuestionDownloadable,
  levelFromCourseCode,
  markNoticesRead,
  normalizeCourseCode,
  rejectProposal,
  revertProposal,
  samplePastQuestions,
  searchPortal,
  submitProposalForApproval,
  toggleNoticeRead,
  validatePastQuestionUpload,
  validateProfile,
} from "../lib/portal-phase4.ts";
import { announcements, courses, timetable } from "../lib/sample-data.ts";
import { materials } from "../lib/demo-portal-data.ts";
import type { TimetableEntry } from "../lib/sample-data.ts";

const row = (overrides: Partial<TimetableEntry> = {}): TimetableEntry => ({
  id: "t-x",
  level: "200L",
  day: "Monday",
  start: "10:00",
  end: "12:00",
  courseCode: "SEN201",
  courseTitle: "Sample: Data Structures",
  venue: "Sample Hall A",
  ...overrides,
});

// --- Course-code normalisation -------------------------------------------

test("normalizeCourseCode accepts harmless variants", () => {
  assert.equal(normalizeCourseCode("sen 201"), "SEN201");
  assert.equal(normalizeCourseCode("SEN-201"), "SEN201");
  assert.equal(normalizeCourseCode(" sen.201 "), "SEN201");
  assert.equal(normalizeCourseCode("SEN201"), "SEN201");
  assert.equal(normalizeCourseCode("mth101"), "MTH101");
});

test("normalizeCourseCode rejects invalid codes", () => {
  for (const bad of ["", "   ", "201", "SEN", "SEN2011", "S201", "SEN201X", "123456", "SEN 20"]) {
    assert.equal(normalizeCourseCode(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test("levelFromCourseCode derives the sample level from the code number", () => {
  assert.equal(levelFromCourseCode("SEN-201"), "200L");
  assert.equal(levelFromCourseCode("mth101"), "100L");
  assert.equal(levelFromCourseCode("SEN601"), null);
  assert.equal(levelFromCourseCode("nope"), null);
});

// --- Past questions: search, level filter, pending rule -------------------

test("filterPastQuestions searches by normalised course code", () => {
  const hits = filterPastQuestions(samplePastQuestions, { query: "sen 201", level: "all" });
  assert.ok(hits.length >= 2);
  assert.ok(hits.every((item) => item.courseCode === "SEN201"));
});

test("filterPastQuestions applies the level filter", () => {
  const mine = filterPastQuestions(samplePastQuestions, { query: "", level: "my-level", currentLevel: "200L" });
  assert.ok(mine.length > 0);
  assert.ok(mine.every((item) => item.level === "200L"));
  const other = filterPastQuestions(samplePastQuestions, { query: "SEN201", level: "300L" });
  assert.equal(other.length, 0);
});

test("pending past questions are visible but never downloadable", () => {
  const pending = samplePastQuestions.filter((item) => item.status === "Pending approval");
  assert.ok(pending.length > 0);
  for (const item of pending) {
    assert.equal(isPastQuestionDownloadable(item), false);
  }
  const approved = samplePastQuestions.filter((item) => item.status === "Approved sample");
  assert.ok(approved.length > 0);
  for (const item of approved) {
    assert.equal(isPastQuestionDownloadable(item), true);
  }
  // Pending items still show up in a code search (labelled, not hidden).
  const hits = filterPastQuestions(samplePastQuestions, { query: "SEN302", level: "all" });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].status, "Pending approval");
});

test("validatePastQuestionUpload flags bad code, session, semester and file", () => {
  const errors = validatePastQuestionUpload({
    courseCode: "not a code",
    session: "2025/2027",
    semester: "",
    fileName: "notes.docx",
  });
  assert.match(errors.courseCode ?? "", /course code/i);
  assert.match(errors.session ?? "", /2025\/2026/);
  assert.match(errors.semester ?? "", /Harmattan/);
  assert.match(errors.fileName ?? "", /PDF/);
});

test("createPastQuestionFromUpload adds a pending, non-downloadable sample at the top", () => {
  const item = createPastQuestionFromUpload(
    { courseCode: "sen-301", session: "2025/2026", semester: "Rain", fileName: "my-scan.pdf" },
    { id: "pq-new", uploadedDate: "2026-12-01", fallbackLevel: "100L" },
  );
  assert.equal(item.courseCode, "SEN301");
  assert.equal(item.level, "300L");
  assert.equal(item.status, "Pending approval");
  assert.equal(isPastQuestionDownloadable(item), false);
  assert.match(item.fileSize, /Not stored/);
});

// --- Notices: scope + read state ------------------------------------------

test("filterNoticesByScope separates department and my-level notices", () => {
  const dept = filterNoticesByScope(announcements, "department", "200L");
  assert.ok(dept.length > 0);
  assert.ok(dept.every((n) => n.level === "All levels"));

  const mine = filterNoticesByScope(announcements, "my-level", "200L");
  assert.ok(mine.length > 0);
  assert.ok(mine.every((n) => n.level === "200L"));

  const all = filterNoticesByScope(announcements, "all", "200L");
  assert.equal(all.length, dept.length + mine.length);
  assert.ok(all.every((n) => n.level === "All levels" || n.level === "200L"));
});

test("notice read helpers toggle, mark-all and count unread", () => {
  const visible = filterNoticesByScope(announcements, "all", "100L");
  assert.equal(countUnreadNotices(visible, []), visible.length);

  const oneRead = toggleNoticeRead([], visible[0].id);
  assert.equal(countUnreadNotices(visible, oneRead), visible.length - 1);
  assert.equal(countUnreadNotices(visible, toggleNoticeRead(oneRead, visible[0].id)), visible.length);

  const allRead = markNoticesRead(oneRead, visible.map((n) => n.id));
  assert.equal(countUnreadNotices(visible, allRead), 0);
});

// --- Timetable state machine ----------------------------------------------

test("timetable rep draft -> pending -> approved publishes the draft locally", () => {
  const published = [row()];
  let state = createTimetableWorkflow(published, "Sample rep", "2026-12-01 09:00");
  const drafted = addDraftProposal(
    state,
    { id: "prop-1", kind: "edit", targetId: "t-x", after: row({ venue: "Sample Hall C", start: "11:00" }) },
    "Sample rep",
    "2026-12-01 09:05",
  );
  assert.equal(drafted.ok, true);
  state = drafted.state;
  assert.equal(state.proposals[0].status, "draft");
  // Draft must not change the published table.
  assert.deepEqual(state.published, published);

  const submitted = submitProposalForApproval(state, "prop-1", "Sample rep", "2026-12-01 09:10");
  assert.equal(submitted.ok, true);
  state = submitted.state;
  assert.equal(state.proposals[0].status, "pending");
  assert.deepEqual(state.published, published);

  const approved = approveProposal(state, "prop-1", "Sample Admin", "2026-12-01 09:20");
  assert.equal(approved.ok, true);
  state = approved.state;
  assert.equal(state.proposals[0].status, "approved");
  assert.equal(state.published[0].venue, "Sample Hall C");
  assert.equal(state.published[0].start, "11:00");
});

test("timetable invalid transitions are rejected and leave published unchanged", () => {
  const published = [row()];
  let state = createTimetableWorkflow(published, "Sample rep", "2026-12-01 09:00");
  state = addDraftProposal(
    state,
    { id: "prop-1", kind: "edit", targetId: "t-x", after: row({ venue: "Sample Hall C" }) },
    "Sample rep",
    "2026-12-01 09:05",
  ).state;

  // Approve straight from draft: must be rejected.
  const earlyApprove = approveProposal(state, "prop-1", "Sample Admin", "2026-12-01 09:06");
  assert.equal(earlyApprove.ok, false);
  assert.match(earlyApprove.error ?? "", /Cannot approve/);
  assert.deepEqual(earlyApprove.state.published, published);
  assert.equal(earlyApprove.state.proposals[0].status, "draft");

  // Revert before approval, and unknown ids, are also rejected.
  assert.equal(revertProposal(state, "prop-1", "Sample Admin", "2026-12-01 09:06").ok, false);
  assert.equal(submitProposalForApproval(state, "missing", "Sample rep", "2026-12-01 09:06").ok, false);

  // Reject from pending keeps published intact; approve after reject fails.
  state = submitProposalForApproval(state, "prop-1", "Sample rep", "2026-12-01 09:10").state;
  const rejected = rejectProposal(state, "prop-1", "Sample Admin", "2026-12-01 09:15");
  assert.equal(rejected.ok, true);
  assert.deepEqual(rejected.state.published, published);
  assert.equal(approveProposal(rejected.state, "prop-1", "Sample Admin", "2026-12-01 09:16").ok, false);
});

test("timetable revert restores the previous published version", () => {
  const published = [row()];
  let state = createTimetableWorkflow(published, "Sample rep", "2026-12-01 09:00");
  state = addDraftProposal(
    state,
    { id: "prop-add", kind: "add", targetId: null, after: row({ id: "t-new", day: "Wednesday", courseCode: "SEN203" }) },
    "Sample rep",
    "2026-12-01 09:05",
  ).state;
  state = submitProposalForApproval(state, "prop-add", "Sample rep", "2026-12-01 09:10").state;
  state = approveProposal(state, "prop-add", "Sample Admin", "2026-12-01 09:20").state;
  assert.equal(state.published.length, 2);

  const reverted = revertProposal(state, "prop-add", "Sample Admin", "2026-12-01 09:30");
  assert.equal(reverted.ok, true);
  assert.deepEqual(reverted.state.published, published);
  assert.equal(reverted.state.proposals[0].status, "reverted");
  // A second revert is an invalid transition.
  assert.equal(revertProposal(reverted.state, "prop-add", "Sample Admin", "2026-12-01 09:31").ok, false);
});

test("timetable editing a missing row cannot become a draft", () => {
  const state = createTimetableWorkflow([row()], "Sample rep", "2026-12-01 09:00");
  const result = addDraftProposal(
    state,
    { id: "prop-bad", kind: "edit", targetId: "missing", after: row({ id: "missing" }) },
    "Sample rep",
    "2026-12-01 09:05",
  );
  assert.equal(result.ok, false);
  assert.equal(result.state.proposals.length, 0);
});

// --- Profile validation ----------------------------------------------------

test("validateProfile accepts a complete sample profile", () => {
  assert.deepEqual(
    validateProfile({
      email: "you@example.com",
      phone: "+234 800 000 0000",
      skills: "TypeScript, Python",
      github: "https://github.com/you",
      portfolio: "https://you.example.com",
    }),
    {},
  );
});

test("validateProfile reports linked field errors for bad values", () => {
  const errors = validateProfile({
    email: "not-an-email",
    phone: "12",
    skills: "x".repeat(121),
    github: "https://example.com/you",
    portfolio: "notaurl",
  });
  assert.match(errors.email ?? "", /valid email/i);
  assert.match(errors.phone ?? "", /7 to 15 digits/);
  assert.match(errors.skills ?? "", /120/);
  assert.match(errors.github ?? "", /github\.com/);
  assert.match(errors.portfolio ?? "", /https:\/\//);

  const empty = validateProfile({ email: "  ", phone: "", skills: "", github: "", portfolio: "" });
  assert.match(empty.email ?? "", /Enter a contact email/);
  assert.equal(empty.phone, undefined);
  assert.equal(empty.github, undefined);
});

// --- Grouped search --------------------------------------------------------

test("searchPortal groups results and honours the level filter", () => {
  const hits = searchPortal({
    query: "sen 201",
    levelFilter: "my-level",
    currentLevel: "200L",
    notices: announcements,
    courses,
    materials,
    pastQuestions: samplePastQuestions,
    timetable,
  });
  assert.ok(hits.pastQuestions.length >= 2);
  assert.ok(hits.courses.some((c) => c.code === "SEN201"));
  assert.ok(hits.timetable.every((t) => t.level === "200L"));
  assert.equal(
    hits.total,
    hits.notices.length + hits.courses.length + hits.materials.length + hits.pastQuestions.length + hits.timetable.length,
  );

  const wrongLevel = searchPortal({
    query: "SEN201",
    levelFilter: "300L",
    currentLevel: "200L",
    notices: announcements,
    courses,
    materials,
    pastQuestions: samplePastQuestions,
    timetable,
  });
  assert.equal(wrongLevel.pastQuestions.length, 0);
  assert.equal(wrongLevel.courses.length, 0);

  const blank = searchPortal({
    query: "   ",
    levelFilter: "all-levels",
    currentLevel: "200L",
    notices: announcements,
    courses,
    materials,
    pastQuestions: samplePastQuestions,
    timetable,
  });
  assert.equal(blank.total, 0);
});
