// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

export interface Pagination<T> {
  /** Items on the effective (clamped) page. */
  pageItems: T[];
  /** Effective page, clamped into [1, totalPages]. */
  page: number;
  /** At least 1, even for an empty list, so "Page 1 of 1" always reads sanely. */
  totalPages: number;
  totalItems: number;
  pageSize: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  /** [1, 2, …, totalPages] — every page number, for numbered controls. */
  pageNumbers: number[];
}

/**
 * Slice `items` for a 1-based `page` of `pageSize`, clamping the page into
 * range: page < 1 becomes 1, a page beyond the end becomes the last page,
 * and an empty list yields page 1 of 1 with no items. A non-positive or
 * non-finite page size falls back to 1.
 */
export function paginate<T>(
  items: readonly T[],
  page: number,
  pageSize: number,
): Pagination<T> {
  const safePageSize =
    Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 1;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const requestedPage = Number.isFinite(page) ? Math.floor(page) : 1;
  const currentPage = Math.min(Math.max(requestedPage, 1), totalPages);
  const start = (currentPage - 1) * safePageSize;

  return {
    pageItems: items.slice(start, start + safePageSize),
    page: currentPage,
    totalPages,
    totalItems,
    pageSize: safePageSize,
    hasPreviousPage: currentPage > 1,
    hasNextPage: currentPage < totalPages,
    pageNumbers: Array.from({ length: totalPages }, (_, i) => i + 1),
  };
}
