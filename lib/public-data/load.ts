/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

/**
 * Page-side loading over selectPublicData() (Phase 3 integration).
 *
 * Public pages are `force-dynamic`: the selection reads runtime env
 * (DATABASE_URL / PUBLIC_DATA_REQUIRE_DB), so a statically prerendered
 * page would bake in the build-time decision and defeat the
 * fail-closed switch. Revisit with ISR once a database driver and a
 * caching policy are wired.
 *
 * List pages filter/search client-side, so they need the whole
 * (department-scale) list: loadPublicList walks the repository's
 * bounded pages (MAX_PAGE_SIZE each) until `total` rows are collected.
 * Provenance travels with the rows: `demoLabel` is non-null exactly
 * for demo-sample data and pages must render it (see types.ts). No
 * executor is wired yet, so today the only reachable kinds are
 * demo-sample and unavailable — never a silent sample fallback when a
 * database is configured or required.
 */

import { selectPublicData, type PublicDataSelection } from "./factory.ts";
import { MAX_PAGE_SIZE } from "./pagination.ts";
import type { Paged, PublicDataRepository } from "./types.ts";

export type PublicListResult<T> =
  | {
      kind: "ok";
      isDemo: boolean;
      demoLabel: string | null;
      items: T[];
      total: number;
    }
  | { kind: "unavailable"; reason: string };

/** Hard stop so a runaway table cannot turn a page load into a dump. */
const MAX_LIST_PAGES = 100;

export async function loadPublicList<T>(
  fetchPage: (
    repository: PublicDataRepository,
    page: number,
    pageSize: number,
  ) => Promise<Paged<T>>,
  selection: PublicDataSelection = selectPublicData(),
): Promise<PublicListResult<T>> {
  if (selection.kind === "unavailable") {
    return { kind: "unavailable", reason: selection.reason };
  }
  const items: T[] = [];
  let total = 0;
  for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
    const result = await fetchPage(selection.repository, page, MAX_PAGE_SIZE);
    total = result.total;
    items.push(...result.items);
    if (items.length >= total || result.items.length === 0) {
      return {
        kind: "ok",
        isDemo: selection.isDemo,
        demoLabel: selection.demoLabel,
        items,
        total,
      };
    }
  }
  throw new Error(
    `public list exceeds ${MAX_LIST_PAGES * MAX_PAGE_SIZE} rows; ` +
      "server-side search/pagination is required before publishing it",
  );
}
