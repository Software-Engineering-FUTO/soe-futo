"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// Student portal demo content behind the Phase 0 gate: today, notices,
// timetable, materials, past questions, search and profile, scoped to the
// sample-selected level and built on labelled sample data. The viewer is
// the server-verified principal (components/portal-shell.tsx); all state
// here (notice read states, timetable drafts, uploads, profile edits) is
// local component state only — nothing is stored on a server.

import { useMemo, useState, useSyncExternalStore } from "react";
import { SampleNote } from "@/components/site-blocks";
import { PortalMaterials } from "@/components/portal-materials";
import { PortalNotices } from "@/components/portal-notices";
import { PortalPastQuestions } from "@/components/portal-past-questions";
import { PortalProfile } from "@/components/portal-profile";
import { PortalSearch } from "@/components/portal-search";
import { PortalTimetable, type TimetablePreviewRole } from "@/components/portal-timetable";
import { PortalToday } from "@/components/portal-today";
import { usePortal } from "@/components/portal-shell";
import { materials } from "@/lib/demo-portal-data";
import {
  countUnreadNotices,
  createTimetableWorkflow,
  markNoticesRead,
  noticesForLevel,
  samplePastQuestions,
  toggleNoticeRead,
  type PastQuestion,
  type TimetableWorkflowState,
} from "@/lib/portal-phase4";
import { announcements, courses, timetable } from "@/lib/sample-data";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

function subscribe() {
  return () => {};
}

function getClientWeekday(): string {
  // Sunday/Saturday roll to Monday so the demo always shows a lecture day.
  const day = new Date().getDay();
  return WEEKDAYS[day === 0 || day === 6 ? 0 : day - 1];
}

function getServerWeekday(): string {
  return "Monday";
}

export default function PortalPage() {
  const { viewer, level } = usePortal();
  const today = useSyncExternalStore(
    subscribe,
    getClientWeekday,
    getServerWeekday,
  );

  const [readIds, setReadIds] = useState<string[]>([]);
  const [pastQuestions, setPastQuestions] =
    useState<PastQuestion[]>(samplePastQuestions);
  const [previewRole, setPreviewRole] =
    useState<TimetablePreviewRole>("student");

  const [trackedLevel, setTrackedLevel] = useState(level);
  const [workflow, setWorkflow] = useState<TimetableWorkflowState>(() =>
    createTimetableWorkflow(
      timetable.filter((t) => t.level === level),
      "Sample system (demo)",
      "2026-11-23 09:00",
    ),
  );
  // React "adjust state during render" pattern: a sample-level switch starts
  // a fresh demo timetable workflow for the newly selected level.
  if (trackedLevel !== level) {
    setTrackedLevel(level);
    setWorkflow(
      createTimetableWorkflow(
        timetable.filter((t) => t.level === level),
        "Sample system (demo)",
        "2026-11-23 09:00",
      ),
    );
  }

  const visibleNotices = useMemo(
    () => noticesForLevel(announcements, level),
    [level],
  );
  const todaysRows = workflow.published.filter((t) => t.day === today);
  const unreadCount = countUnreadNotices(visibleNotices, readIds);
  const levelCourses = courses.filter((c) => c.level === level);
  const levelMaterials = materials.filter((m) => m.level === level);
  const searchTimetable = useMemo(
    () => [
      ...timetable.filter((t) => t.level !== level),
      ...workflow.published,
    ],
    [level, workflow.published],
  );
  // Search scopes courses/materials by the search level filter itself, so it
  // receives the full sample lists; the timetable merges the other levels'
  // sample rows with this level's locally-published rows.
  const searchCourses = courses;
  const searchMaterials = materials;

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-12">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">
          {`Hello, ${viewer.name}`}
        </h1>
        <p className="text-base text-muted-foreground">
          Level {level} notices, timetable and materials from sample data.
        </p>
        <SampleNote>
          Demo portal behind the Phase 0 gate: sample content, nothing
          stored on a server. Edits, uploads and read states stay on this
          page only.
        </SampleNote>
      </div>

      <PortalToday
        level={level}
        today={today}
        todaysRows={todaysRows}
        latestNotices={visibleNotices.slice(0, 3)}
        readIds={readIds}
        unreadCount={unreadCount}
      />

      <PortalNotices
        level={level}
        notices={visibleNotices}
        readIds={readIds}
        onToggleRead={(id) =>
          setReadIds((prev) => toggleNoticeRead(prev, id))
        }
        onMarkAllRead={(ids) =>
          setReadIds((prev) => markNoticesRead(prev, ids))
        }
      />

      <PortalTimetable
        level={level}
        signedInRole={viewer.role}
        workflow={workflow}
        onWorkflowChange={setWorkflow}
        previewRole={previewRole}
        onPreviewRoleChange={setPreviewRole}
      />

      <PortalMaterials
        level={level}
        courses={levelCourses}
        materials={levelMaterials}
      />

      <PortalPastQuestions
        level={level}
        items={pastQuestions}
        courses={courses}
        onAdd={(item) =>
          setPastQuestions((prev) => [item, ...prev])
        }
      />

      <PortalSearch
        level={level}
        notices={announcements}
        courses={searchCourses}
        materials={searchMaterials}
        pastQuestions={pastQuestions}
        timetable={searchTimetable}
      />

      <PortalProfile viewer={viewer} level={level} />
    </div>
  );
}
