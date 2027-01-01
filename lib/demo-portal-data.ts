// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
//
// Demo-only sample data for the portal/admin/auth slice. Nothing here is
// real: no real class list, accounts, audit trail or usage numbers. The
// real system (spec/auth.md, spec/overview.md) replaces every export in
// this file with API data; the UI labels it as sample wherever it shows.

import type { Level } from "./sample-data";

/** One row of the sample class list used by the demo signup check. */
export interface ClassListEntry {
  level: Level;
  regNumber: string;
  fullName: string;
}

/**
 * Sample class list. In the real system only levels with complete class
 * data can sign up (spec/auth.md section 6), so the demo list covers
 * 200L and 300L only, and the signup form offers only those levels.
 */
export const SAMPLE_CLASS_LIST: ClassListEntry[] = [
  { level: "200L", regNumber: "2024/200001", fullName: "Sample Student One" },
  { level: "200L", regNumber: "2024/200002", fullName: "Sample Student Two" },
  { level: "200L", regNumber: "2024/200003", fullName: "Sample Student Three" },
  { level: "300L", regNumber: "2023/300001", fullName: "Sample Student Four" },
  { level: "300L", regNumber: "2023/300002", fullName: "Sample Student Five" },
];

export const SIGNUP_LEVELS: Level[] = ["200L", "300L"];

/** Demo verification code. Shown on screen because no email is sent. */
export const DEMO_SIGNUP_CODE = "123456";

export function findClassListEntry(
  level: Level,
  regNumber: string,
): ClassListEntry | null {
  const wanted = regNumber.trim().toUpperCase();
  return (
    SAMPLE_CLASS_LIST.find(
      (entry) =>
        entry.level === level && entry.regNumber.toUpperCase() === wanted,
    ) ?? null
  );
}

export interface Material {
  id: string;
  level: Level;
  courseCode: string;
  title: string;
  kind: "Handout" | "Slides" | "Past questions" | "Reading list" | "Lab guide";
  updated: string;
}

/** Sample course materials shown in the portal. Files are not real. */
export const materials: Material[] = [
  { id: "m1", level: "100L", courseCode: "SEN101", title: "Sample: SEN101 course handout", kind: "Handout", updated: "2026-11-20" },
  { id: "m2", level: "100L", courseCode: "SEN101", title: "Sample: SEN101 reading list", kind: "Reading list", updated: "2026-11-18" },
  { id: "m3", level: "200L", courseCode: "SEN201", title: "Sample: Data structures problem set 1", kind: "Handout", updated: "2026-11-21" },
  { id: "m4", level: "200L", courseCode: "SEN201", title: "Sample: SEN201 past questions (2025)", kind: "Past questions", updated: "2026-11-15" },
  { id: "m5", level: "200L", courseCode: "SEN202", title: "Sample: OOP lab guide", kind: "Lab guide", updated: "2026-11-19" },
  { id: "m6", level: "300L", courseCode: "SEN301", title: "Sample: SQL exercises", kind: "Lab guide", updated: "2026-11-20" },
  { id: "m7", level: "300L", courseCode: "SEN301", title: "Sample: Normalization slides", kind: "Slides", updated: "2026-11-17" },
  { id: "m8", level: "400L", courseCode: "SEN401", title: "Sample: Architecture case study", kind: "Reading list", updated: "2026-11-16" },
  { id: "m9", level: "500L", courseCode: "SEN501", title: "Sample: Project proposal template", kind: "Handout", updated: "2026-11-14" },
];

export type Role = "Visitor" | "Student" | "Class rep" | "Lecturer" | "Admin";

export const ROLES: Role[] = [
  "Visitor",
  "Student",
  "Class rep",
  "Lecturer",
  "Admin",
];

/** Role permissions from spec/overview.md section 8. */
export const ROLE_MATRIX: { role: Role; canDo: string }[] = [
  { role: "Visitor", canDo: "Read public pages" },
  {
    role: "Student",
    canDo:
      "Visitor access plus their level's timetable, materials, notifications and submissions",
  },
  {
    role: "Class rep",
    canDo: "Student access plus post notices and timetable changes for their level",
  },
  {
    role: "Lecturer",
    canDo: "Post notices and materials for their courses, view assigned supervisees",
  },
  {
    role: "Admin",
    canDo: "Manage accounts, roles, courses and all content; approve showcase entries",
  },
];

export interface SampleAccount {
  id: string;
  name: string;
  detail: string;
  role: Role;
  status: "Active sample" | "Pending sample";
}

export const sampleAccounts: SampleAccount[] = [
  { id: "u1", name: "Sample Student One", detail: "200L · 2024/200001", role: "Student", status: "Active sample" },
  { id: "u2", name: "Sample Student Four", detail: "300L · 2023/300001", role: "Class rep", status: "Active sample" },
  { id: "u3", name: "Sample Lecturer", detail: "SEN301 · Database Systems", role: "Lecturer", status: "Active sample" },
  { id: "u4", name: "Sample Admin", detail: "HOD delegate (sample)", role: "Admin", status: "Active sample" },
  { id: "u5", name: "Sample Student Two", detail: "200L · 2024/200002", role: "Student", status: "Pending sample" },
];

export interface AuditEntry {
  id: string;
  time: string;
  actor: string;
  action: string;
  target: string;
}

/** Sample audit entries. A real log is written by the API (spec/auth.md). */
export const sampleAudit: AuditEntry[] = [
  { id: "au1", time: "2026-11-23 09:12", actor: "Sample Admin", action: "Approved showcase entry", target: "Sample: Past questions archive" },
  { id: "au2", time: "2026-11-22 16:40", actor: "Sample Class Rep (300L)", action: "Posted notice", target: "Sample: 300L SIWES briefing slides ready" },
  { id: "au3", time: "2026-11-22 11:05", actor: "Sample Lecturer", action: "Edited timetable row", target: "SEN301 · Wednesday 10:00" },
  { id: "au4", time: "2026-11-21 08:30", actor: "Sample Admin", action: "Changed role", target: "Sample Student Four → Class rep" },
  { id: "au5", time: "2026-11-20 14:18", actor: "System (sample)", action: "Signup verified", target: "Sample Student One · 200L" },
];

export interface UsageRow {
  label: string;
  sampleValue: string;
  /** 0–100, for the sample bar only. */
  samplePercent: number;
  proposedTarget: string;
}

/**
 * Sample usage numbers against the proposed pilot targets in
 * spec/overview.md section 3. These are illustrations, not measurements.
 */
export const sampleUsage: UsageRow[] = [
  { label: "Registered students (100L–300L)", sampleValue: "Sample: 412 of 600", samplePercent: 69, proposedTarget: "Proposed target: 70%" },
  { label: "Weekly active students", sampleValue: "Sample: 268 of 600", samplePercent: 45, proposedTarget: "Proposed target: 50%" },
  { label: "Courses with outline + resource", sampleValue: "Sample: 24 of 31", samplePercent: 77, proposedTarget: "Proposed target: 80%" },
  { label: "Notices posted here first", sampleValue: "Sample: 18 of 20", samplePercent: 90, proposedTarget: "Proposed target: 100%" },
  { label: "Showcase projects", sampleValue: "Sample: 14", samplePercent: 70, proposedTarget: "Proposed target: 20" },
];
