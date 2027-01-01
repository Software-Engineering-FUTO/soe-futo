/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

"use client";

import { Button } from "@/components/ui/button";
import type { Page } from "@/lib/pagination";

/**
 * Accessible pager for public lists: real buttons with 44px targets,
 * a text position summary (never colour or icons alone), and disabled
 * ends instead of disappearing controls. Renders nothing for one page.
 */
export function PaginationNav<T>({
  page,
  label,
  onPageChange,
}: {
  page: Page<T>;
  /** What is being paged, e.g. "announcements". */
  label: string;
  onPageChange: (page: number) => void;
}) {
  if (page.pageCount <= 1) return null;
  return (
    <nav
      aria-label={`${label} pages`}
      className="flex flex-wrap items-center gap-3"
    >
      <Button
        type="button"
        variant="outline"
        className="h-11 px-4"
        disabled={!page.hasPrevious}
        onClick={() => onPageChange(page.page - 1)}
      >
        Previous
      </Button>
      {page.pageNumbers.map((n) => (
        <Button
          key={n}
          type="button"
          variant={n === page.page ? "default" : "outline"}
          className="h-11 min-w-11 px-3"
          aria-label={`Go to page ${n}`}
          aria-current={n === page.page ? "page" : undefined}
          onClick={() => onPageChange(n)}
        >
          {n}
        </Button>
      ))}
      <p aria-live="polite" className="text-sm text-muted-foreground">
        Page {page.page} of {page.pageCount} · showing {page.start}–
        {page.end} of {page.total}
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-11 px-4"
        disabled={!page.hasNext}
        onClick={() => onPageChange(page.page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
