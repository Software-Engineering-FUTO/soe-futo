"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// /portal/notices — notices on their own page (was a scroll section).
import { useMemo, useState } from "react";
import { PortalNotices } from "@/components/portal-notices";
import { usePortal } from "@/components/portal-shell";
import {
  markNoticesRead,
  noticesForLevel,
  toggleNoticeRead,
} from "@/lib/portal-phase4";
import { announcements } from "@/lib/sample-data";

export default function PortalNoticesPage() {
  const { level } = usePortal();
  const [readIds, setReadIds] = useState<string[]>([]);
  const visibleNotices = useMemo(() => noticesForLevel(announcements, level), [level]);
  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <h1 className="sr-only">Notices</h1>
      <PortalNotices
        level={level}
        notices={visibleNotices}
        readIds={readIds}
        onToggleRead={(id) => setReadIds((prev) => toggleNoticeRead(prev, id))}
        onMarkAllRead={(ids) => setReadIds((prev) => markNoticesRead(prev, ids))}
      />
    </div>
  );
}
