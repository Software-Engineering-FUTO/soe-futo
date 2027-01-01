"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// /portal/timetable — timetable on its own page (was a scroll section).
import { useState } from "react";
import { PortalTimetable, type TimetablePreviewRole } from "@/components/portal-timetable";
import { usePortal } from "@/components/portal-shell";
import {
  createTimetableWorkflow,
  type TimetableWorkflowState,
} from "@/lib/portal-phase4";
import { timetable } from "@/lib/sample-data";

export default function PortalTimetablePage() {
  const { viewer, level } = usePortal();
  const [previewRole, setPreviewRole] = useState<TimetablePreviewRole>("student");
  const [workflow, setWorkflow] = useState<TimetableWorkflowState>(() =>
    createTimetableWorkflow(
      timetable.filter((t) => t.level === level),
      "Sample system (demo)",
      "2026-11-23 09:00",
    ),
  );
  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <h1 className="sr-only">Timetable</h1>
      <PortalTimetable
        level={level}
        signedInRole={viewer.role}
        workflow={workflow}
        onWorkflowChange={setWorkflow}
        previewRole={previewRole}
        onPreviewRoleChange={setPreviewRole}
      />
    </div>
  );
}
