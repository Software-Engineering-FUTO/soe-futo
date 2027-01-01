/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type {
  PublicCourse,
  PublicEvent,
  PublicNotice,
  PublicProject,
  PublicTimetableEntry,
  Weekday,
} from "./public-data/types.ts";

// Landing view of the public-data rows. For demo-sample rows, titles
// are cleaned of their "Sample:" prefixes for readability, which makes
// explicit demo labelling on the page itself mandatory (hero pill,
// SampleNote per section, DemoBadge on cards) — cleaned copy must
// never read as an official notice. Real database rows are NOT
// cleaned: their first sentence is content, not a label. Fields that
// would read as official facts (venues, personal names, emails,
// offices, hours, repo links) are dropped. Copy sources:
// spec/overview.md.

const tag = /^sample:\s*/i;
const dashTag = /^sample\s*[—–-]\s*/i;

function cleanTitle(value: string, isDemo: boolean): string {
  return isDemo ? value.replace(tag, "").replace(dashTag, "") : value;
}

function cleanBody(value: string, isDemo: boolean): string {
  if (!isDemo) return value;
  // Shared sample entries open with one labelling sentence, dropped here.
  const cut = value.indexOf(". ");
  if (cut === -1) return value;
  const head = value.slice(0, cut);
  return /sample/i.test(head) ? value.slice(cut + 2) : value;
}

export interface LandingAnnouncement {
  id: string;
  level: string;
  title: string;
  body: string;
  date: string;
}

export function toLandingAnnouncements(
  rows: PublicNotice[],
  isDemo: boolean,
): LandingAnnouncement[] {
  return rows.map((a) => ({
    id: a.id,
    level: a.level,
    title: cleanTitle(a.title, isDemo),
    body: cleanBody(a.body, isDemo),
    date: a.date,
  }));
}

export interface LandingCourse {
  code: string;
  title: string;
  level: string;
  units: number;
}

export function toLandingCourses(
  rows: PublicCourse[],
  isDemo: boolean,
): LandingCourse[] {
  return rows.map((c) => ({
    code: c.code,
    title: cleanTitle(c.title, isDemo),
    level: c.level,
    units: c.units,
  }));
}

export interface LandingProject {
  id: string;
  title: string;
  description: string;
  stack: string[];
}

export function toLandingProjects(
  rows: PublicProject[],
  isDemo: boolean,
): LandingProject[] {
  return rows.map((p) => ({
    id: p.id,
    title: cleanTitle(p.title, isDemo),
    description: cleanBody(p.description, isDemo),
    stack: p.stack,
  }));
}

export interface LandingStaffRole {
  id: string;
  role: string;
  line: string;
}

// Role-based cards only — no person names. Responsibility lines paraphrase
// the roles table in spec/overview.md §8.
export const landingStaffRoles: LandingStaffRole[] = [
  {
    id: "hod",
    role: "Head of Department",
    line: "Oversees the department and approves what gets published.",
  },
  {
    id: "lecturer",
    role: "Lecturers",
    line: "Teach courses and publish notices and materials for their courses.",
  },
];

export interface LandingEvent {
  id: string;
  title: string;
  date: string;
  description: string;
}

export function toLandingEvents(
  rows: PublicEvent[],
  isDemo: boolean,
): LandingEvent[] {
  return rows.map((e) => ({
    id: e.id,
    title: cleanTitle(e.title, isDemo),
    date: e.date,
    description: cleanBody(e.description, isDemo),
  }));
}

export interface LandingTimetableRow {
  id: string;
  level: string;
  day: Weekday;
  courseCode: string;
  courseTitle: string;
  start: string;
  end: string;
}

export function toLandingTimetableRows(
  rows: PublicTimetableEntry[],
  isDemo: boolean,
): LandingTimetableRow[] {
  return rows.map((t) => ({
    id: t.id,
    level: t.level,
    day: t.day,
    courseCode: t.courseCode,
    courseTitle: cleanTitle(t.courseTitle, isDemo),
    start: t.start,
    end: t.end,
  }));
}

export function landingRowsForDay(
  rows: LandingTimetableRow[],
  day: string,
): LandingTimetableRow[] {
  return rows.filter((t) => t.day === day);
}
