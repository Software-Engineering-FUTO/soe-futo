/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Shared pagination + filter validation for both repositories, so the
 * demo fallback and the database behave identically (same clamping,
 * same rejection of unknown levels/days instead of silently returning
 * everything). Ordering is each query's job and must end in a unique
 * tie-breaker (id or code) so pages never overlap or skip rows when
 * sort keys tie.
 */

import {
  DEMO_LABEL,
  LEVELS,
  PublicDataValidationError,
  WEEKDAYS,
  type Level,
  type PageRequest,
  type Paged,
  type PublicDataSource,
  type Single,
  type Weekday,
} from "./types.ts";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

export interface NormalizedPage {
  page: number;
  pageSize: number;
  offset: number;
}

export function normalizePage(request: PageRequest = {}): NormalizedPage {
  const rawPage = request.page ?? 1;
  const rawSize = request.pageSize ?? DEFAULT_PAGE_SIZE;
  if (!Number.isFinite(rawPage) || !Number.isFinite(rawSize)) {
    throw new PublicDataValidationError("page and pageSize must be numbers");
  }
  const page = Math.max(1, Math.floor(rawPage));
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(rawSize)));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function paged<T>(
  source: PublicDataSource,
  items: T[],
  total: number,
  { page, pageSize }: NormalizedPage,
): Paged<T> {
  const isDemo = source === "demo-sample";
  return {
    source,
    isDemo,
    demoLabel: isDemo ? DEMO_LABEL : null,
    items,
    total,
    page,
    pageSize,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}

export function single<T>(source: PublicDataSource, item: T | null): Single<T> {
  const isDemo = source === "demo-sample";
  return { source, isDemo, demoLabel: isDemo ? DEMO_LABEL : null, item };
}

/** Slice an already-filtered, already-ordered in-memory list. */
export function pageSlice<T>(rows: T[], normalized: NormalizedPage): T[] {
  return rows.slice(normalized.offset, normalized.offset + normalized.pageSize);
}

export function assertLevel(level: Level | undefined): Level | undefined {
  if (level === undefined) return undefined;
  if (!(LEVELS as readonly string[]).includes(level)) {
    throw new PublicDataValidationError(`unknown level: ${String(level)}`);
  }
  return level;
}

export function assertWeekday(day: Weekday | undefined): Weekday | undefined {
  if (day === undefined) return undefined;
  if (!(WEEKDAYS as readonly string[]).includes(day)) {
    throw new PublicDataValidationError(`unknown day: ${String(day)}`);
  }
  return day;
}

/** 1 = Monday .. 5 = Friday, matching timetable_entries.day_of_week. */
export function weekdayNumber(day: Weekday): number {
  return WEEKDAYS.indexOf(day) + 1;
}

export function weekdayName(dayOfWeek: number): Weekday {
  const day = WEEKDAYS[dayOfWeek - 1];
  if (!day) {
    throw new PublicDataValidationError(`day_of_week out of range: ${dayOfWeek}`);
  }
  return day;
}

const COURSE_CODE = /^[A-Z]{2,4}[0-9]{3}$/;

/** Normalized course code, or null when the input cannot be one. */
export function normalizeCourseCode(code: string): string | null {
  const normalized = code.trim().toUpperCase().replace(/\s+/g, "");
  return COURSE_CODE.test(normalized) ? normalized : null;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
