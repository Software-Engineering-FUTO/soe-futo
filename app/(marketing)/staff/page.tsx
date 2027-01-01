/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import { PublicDataUnavailable } from "@/components/site-blocks";
import { loadPublicList } from "@/lib/public-data/load";
import { StaffClient } from "./staff-client";

// Runtime env decides demo-sample vs unavailable (see
// lib/public-data/load.ts), so this page must not be prerendered.
export const dynamic = "force-dynamic";

export default async function Page() {
  const result = await loadPublicList((repository, page, pageSize) =>
    repository.listStaff({ page, pageSize }),
  );
  if (result.kind === "unavailable") {
    return <PublicDataUnavailable title="Staff contacts" reason={result.reason} />;
  }
  return <StaffClient staff={result.items} demoLabel={result.demoLabel} />;
}
