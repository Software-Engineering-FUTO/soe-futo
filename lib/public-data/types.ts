/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Public data layer contract (build plan Phase 3 / FR-1).
 *
 * Every read returns its provenance. `source: "database"` is the only
 * result a page may present as official department information.
 * `source: "demo-sample"` is the labelled sample fallback used only
 * when no database is configured; pages MUST show `demoLabel` (or the
 * existing DemoBadge/SampleNote) wherever they render it. Sample rows
 * are never silently upgraded to official-looking content, and a
 * configured-but-failing database never falls back to sample data
 * (see factory.ts) — that would mask an outage as fake content.
 *
 * Public means approved and not soft-deleted. That predicate lives in
 * the SQL (postgres-repository.ts) and in the sample filter
 * (sample-repository.ts), never in page components.
 */

import type { Level } from "../sample-data.ts";

export type { Level };

export const LEVELS: readonly Level[] = ["100L", "200L", "300L", "400L", "500L"];

export type PublicDataSource = "database" | "demo-sample";

export const DEMO_LABEL =
  "Demo sample data — not official department information";

export interface Paged<T> {
  source: PublicDataSource;
  isDemo: boolean;
  /** Non-null exactly when isDemo; render it with the data. */
  demoLabel: string | null;
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface Single<T> {
  source: PublicDataSource;
  isDemo: boolean;
  demoLabel: string | null;
  item: T | null;
}

export interface PublicNotice {
  id: string;
  /** "All levels" when the notice targets every level. */
  level: Level | "All levels";
  title: string;
  body: string;
  /** ISO date (yyyy-mm-dd) of publication. */
  date: string;
  channel: string;
}

export type Weekday = "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday";

export const WEEKDAYS: readonly Weekday[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
];

export interface PublicTimetableEntry {
  id: string;
  level: Level;
  day: Weekday;
  /** "HH:MM" 24-hour, Africa/Lagos wall time as stored. */
  start: string;
  end: string;
  courseCode: string;
  courseTitle: string;
  venue: string;
}

export interface PublicCourse {
  code: string;
  title: string;
  level: Level;
  units: number;
  outline: string[];
  /** Primary lecturer name, or "" when none is assigned/published. */
  lecturer: string;
  /** All published course staff names, primary first. */
  staff: string[];
  resources: string[];
}

export interface PublicProject {
  id: string;
  title: string;
  description: string;
  stack: string[];
  builders: string;
  repo: string;
  /** Only approved projects are ever returned; kept for UI badges. */
  status: "Approved" | "Approved sample";
}

export interface PublicStaffContact {
  id: string;
  name: string;
  role: string;
  focus: string;
  email: string;
  office: string;
  hours: string;
}

export interface PublicEvent {
  id: string;
  title: string;
  kind: "hackathon" | "seminar" | "demo_day" | "other";
  /** ISO date (yyyy-mm-dd) the event starts (Africa/Lagos). */
  date: string;
  startsAt: string;
  venue: string;
  description: string;
}

export interface PageRequest {
  /** 1-based; clamped into [1, ...]. */
  page?: number;
  /** Clamped into [1, MAX_PAGE_SIZE]. */
  pageSize?: number;
}

export interface NoticeQuery extends PageRequest {
  /** Omit for all notices; a level also includes all-levels notices. */
  level?: Level;
}

export interface CourseQuery extends PageRequest {
  level?: Level;
}

export interface TimetableQuery extends PageRequest {
  level?: Level;
  day?: Weekday;
}

export interface EventQuery extends PageRequest {
  /** Only events starting at/after this instant. */
  from?: Date;
}

export interface PublicDataRepository {
  readonly source: PublicDataSource;
  listNotices(query?: NoticeQuery): Promise<Paged<PublicNotice>>;
  getNotice(id: string): Promise<Single<PublicNotice>>;
  listCourses(query?: CourseQuery): Promise<Paged<PublicCourse>>;
  getCourseByCode(code: string): Promise<Single<PublicCourse>>;
  listTimetable(query?: TimetableQuery): Promise<Paged<PublicTimetableEntry>>;
  listProjects(query?: PageRequest): Promise<Paged<PublicProject>>;
  listStaff(query?: PageRequest): Promise<Paged<PublicStaffContact>>;
  listEvents(query?: EventQuery): Promise<Paged<PublicEvent>>;
}

export class PublicDataValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublicDataValidationError";
  }
}
