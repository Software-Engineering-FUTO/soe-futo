/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

/**
 * Pagination helpers for public list pages (Phase 3 hardening).
 *
 * Lists must stay light on slow connections: render one page of cards,
 * not the whole collection. These helpers are pure and framework-free so
 * server components, client components and future API routes share the
 * same clamping rules. Pages are 1-indexed; invalid input never throws,
 * it clamps to the nearest real page.
 */

export const DEFAULT_PAGE_SIZE = 9;
export const MAX_PAGE_SIZE = 50;

export interface Page<T> {
  /** Items on the resolved page. */
  items: T[];
  /** Resolved 1-indexed page (clamped into range). */
  page: number;
  /** Total number of pages; always at least 1, even when empty. */
  pageCount: number;
  /** Total items across all pages. */
  total: number;
  /** Resolved page size (clamped to 1..MAX_PAGE_SIZE). */
  pageSize: number;
  hasPrevious: boolean;
  hasNext: boolean;
  /** 1-indexed position of the first item on this page; 0 when empty. */
  start: number;
  /** 1-indexed position of the last item on this page; 0 when empty. */
  end: number;
  /** [1, 2, …, pageCount] — every page number, for numbered controls. */
  pageNumbers: number[];
}

function clampPageSize(pageSize: number | undefined): number {
  if (pageSize === undefined || !Number.isFinite(pageSize)) {
    return DEFAULT_PAGE_SIZE;
  }
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(pageSize)));
}

/** Parse a `?page=` value. Anything unusable becomes page 1. */
export function parsePageParam(
  value: string | string[] | undefined | null,
): number {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === null) return 1;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return parsed;
}

export function paginate<T>(
  items: readonly T[],
  page: number,
  pageSize?: number,
): Page<T> {
  const size = clampPageSize(pageSize);
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const requested =
    Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const resolved = Math.min(requested, pageCount);
  const offset = (resolved - 1) * size;
  const slice = items.slice(offset, offset + size);
  return {
    items: slice,
    page: resolved,
    pageCount,
    total,
    pageSize: size,
    hasPrevious: resolved > 1,
    hasNext: resolved < pageCount,
    start: slice.length === 0 ? 0 : offset + 1,
    end: offset + slice.length,
    pageNumbers: Array.from({ length: pageCount }, (_, i) => i + 1),
  };
}
