/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import { PublicDataUnavailable } from "@/components/site-blocks";
import { loadPublicList } from "@/lib/public-data/load";
import { AnnouncementsClient } from "./announcements-client";

// Runtime env decides demo-sample vs unavailable (see
// lib/public-data/load.ts), so this page must not be prerendered.
export const dynamic = "force-dynamic";

export default async function Page() {
  const result = await loadPublicList((repository, page, pageSize) =>
    repository.listNotices({ page, pageSize }),
  );
  if (result.kind === "unavailable") {
    return <PublicDataUnavailable title="Announcements" reason={result.reason} />;
  }
  return <AnnouncementsClient notices={result.items} demoLabel={result.demoLabel} />;
}
