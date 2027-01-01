"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SampleNote } from "@/components/site-blocks";
import { cn } from "@/lib/utils";
import {
  addDraftProposal,
  approveProposal,
  describeProposal,
  normalizeCourseCode,
  rejectProposal,
  revertProposal,
  submitProposalForApproval,
  timetableProposalStatusLabel,
  type TimetableProposal,
  type TimetableProposalStatus,
  type TimetableTransitionResult,
  type TimetableWorkflowState,
} from "@/lib/portal-phase4";
import type { Level, TimetableEntry } from "@/lib/sample-data";

export type TimetablePreviewRole = "student" | "rep" | "admin";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;

const PREVIEW_ACTORS: Record<TimetablePreviewRole, string> = {
  student: "Sample student (preview)",
  rep: "Sample class rep (preview)",
  admin: "Sample admin (preview)",
};

function chipClassName(status: TimetableProposalStatus): string {
  switch (status) {
    case "approved":
      return "border-[#14532d] bg-[#e9f4ec] text-[#14532d]";
    case "rejected":
      return "border-[#7a1610] bg-[#fdecec] text-[#7a1610]";
    case "pending":
      return "border-gold bg-[#faf3e3] text-foreground";
    case "draft":
      return "border-transparent bg-gold text-gold-foreground";
    case "reverted":
      return "border-border bg-secondary text-secondary-foreground";
  }
}

function nowStamp(): string {
  return new Date().toISOString().slice(0, 16).replace("T", " ");
}

export function PortalTimetable({
  level,
  signedInRole,
  workflow,
  onWorkflowChange,
  previewRole,
  onPreviewRoleChange,
}: {
  level: Level;
  signedInRole: string;
  workflow: TimetableWorkflowState;
  onWorkflowChange: (next: TimetableWorkflowState) => void;
  previewRole: TimetablePreviewRole;
  onPreviewRoleChange: (role: TimetablePreviewRole) => void;
}) {
  const actor = PREVIEW_ACTORS[previewRole];
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editVenue, setEditVenue] = useState("");
  const [editStart, setEditStart] = useState("09:00");
  const [editEnd, setEditEnd] = useState("11:00");
  const [editNote, setEditNote] = useState("");
  const [editError, setEditError] = useState("");

  const [addDay, setAddDay] = useState<string>("Monday");
  const [addCode, setAddCode] = useState("");
  const [addTitle, setAddTitle] = useState("");
  const [addVenue, setAddVenue] = useState("");
  const [addStart, setAddStart] = useState("09:00");
  const [addEnd, setAddEnd] = useState("11:00");
  const [addNote, setAddNote] = useState("");
  const [addError, setAddError] = useState("");

  const published = workflow.published;
  const hasPending = workflow.proposals.some((p) => p.status === "pending");
  const editingRow = editingId
    ? published.find((row) => row.id === editingId)
    : undefined;

  function apply(result: TimetableTransitionResult, successMessage: string) {
    if (!result.ok) {
      setActionError(result.error ?? "Sample timetable change was not applied.");
      setFeedback("");
      return;
    }
    onWorkflowChange(result.state);
    setActionError("");
    setFeedback(successMessage);
  }

  function startEdit(row: TimetableEntry) {
    setEditingId(row.id);
    setEditVenue(row.venue);
    setEditStart(row.start);
    setEditEnd(row.end);
    setEditNote("");
    setEditError("");
    setFeedback("");
    setActionError("");
  }

  function saveEditDraft() {
    if (!editingRow) return;
    if (!editVenue.trim()) {
      setEditError("Enter a sample venue for this draft.");
      return;
    }
    if (editStart >= editEnd) {
      setEditError("Sample start time must be before the end time.");
      return;
    }
    const result = addDraftProposal(
      workflow,
      {
        id: `sample-prop-${Date.now().toString(36)}`,
        kind: "edit",
        targetId: editingRow.id,
        after: {
          ...editingRow,
          venue: editVenue.trim(),
          start: editStart,
          end: editEnd,
        },
        note: editNote,
      },
      actor,
      nowStamp(),
    );
    if (!result.ok) {
      setEditError(result.error ?? "Sample draft was not created.");
      return;
    }
    apply(result, "Sample draft created. The published timetable below is unchanged until it is submitted and approved.");
    setEditingId(null);
  }

  function saveAddDraft(event: React.FormEvent) {
    event.preventDefault();
    const code = normalizeCourseCode(addCode);
    if (!code) {
      setAddError("Enter a sample course code like SEN201 (letters then 3 numbers).");
      return;
    }
    if (!addTitle.trim() || !addVenue.trim()) {
      setAddError("Enter a sample course title and venue for this draft entry.");
      return;
    }
    if (addStart >= addEnd) {
      setAddError("Sample start time must be before the end time.");
      return;
    }
    const title = addTitle.trim().toLowerCase().startsWith("sample")
      ? addTitle.trim()
      : `Sample: ${addTitle.trim()}`;
    const after: TimetableEntry = {
      id: `sample-new-${code}-${Date.now().toString(36)}`,
      level,
      day: addDay as TimetableEntry["day"],
      start: addStart,
      end: addEnd,
      courseCode: code,
      courseTitle: title,
      venue: addVenue.trim(),
    };
    const result = addDraftProposal(
      workflow,
      {
        id: `sample-prop-${Date.now().toString(36)}`,
        kind: "add",
        targetId: null,
        after,
        note: addNote,
      },
      actor,
      nowStamp(),
    );
    if (!result.ok) {
      setAddError(result.error ?? "Sample draft entry was not created.");
      return;
    }
    apply(result, "Sample draft entry created. The published timetable below is unchanged until it is submitted and approved.");
    setAddCode("");
    setAddTitle("");
    setAddVenue("");
    setAddNote("");
  }

  function proposalButtons(proposal: TimetableProposal) {
    if (proposal.status === "draft" && previewRole === "rep") {
      return (
        <Button
          type="button"
          className="min-h-11"
          onClick={() =>
            apply(
              submitProposalForApproval(workflow, proposal.id, actor, nowStamp()),
              "Sample draft submitted. It is now Pending approval — the published timetable is unchanged.",
            )
          }
        >
          Submit for approval (demo)
        </Button>
      );
    }
    if (proposal.status === "draft") {
      return (
        <p className="text-sm text-muted-foreground">
          Draft (sample) — the class rep must submit it before an admin can
          approve or reject it.
        </p>
      );
    }
    if (proposal.status === "pending" && previewRole === "admin") {
      return (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="min-h-11"
            onClick={() =>
              apply(
                approveProposal(workflow, proposal.id, actor, nowStamp()),
                "Sample change approved locally. The published timetable on this page now shows it.",
              )
            }
          >
            Approve (demo)
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() =>
              apply(
                rejectProposal(workflow, proposal.id, actor, nowStamp()),
                "Sample change rejected locally. The published timetable is unchanged.",
              )
            }
          >
            Reject (demo)
          </Button>
        </div>
      );
    }
    if (proposal.status === "pending") {
      return (
        <p className="text-sm text-muted-foreground">
          Pending admin approval (sample) — the published timetable is
          unchanged.
        </p>
      );
    }
    if (proposal.status === "approved" && previewRole === "admin") {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() =>
              apply(
                revertProposal(workflow, proposal.id, actor, nowStamp()),
                "Sample change reverted locally. The previous published timetable is restored on this page.",
              )
            }
          >
            Revert to previous published (demo)
          </Button>
          <span className="text-sm text-muted-foreground">
            Approved locally (sample).
          </span>
        </div>
      );
    }
    return (
      <p className="text-sm text-muted-foreground">
        {proposal.status === "approved"
          ? "Approved locally (sample) — now part of the published timetable above."
          : proposal.status === "rejected"
            ? "Rejected (sample) — the published timetable was not changed."
            : "Reverted (sample) — the previous published timetable is restored above."}
        </p>
    );
  }

  return (
    <section id="timetable" className="flex scroll-mt-20 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-xl font-medium">
          Sample timetable for {level}
        </h2>
        <span className="inline-flex w-fit items-center rounded-md border border-[#14532d] bg-[#e9f4ec] px-2 py-1 text-xs font-medium text-[#14532d]">
          Published (sample)
        </span>
      </div>
      <SampleNote>
        Demo — sample published timetable. Drafts, approvals and reverts below
        are local page state only; nothing is sent to a server.
      </SampleNote>

      <div className="flex flex-col gap-2">
        <Label id="timetable-preview-label">
          Preview role (demo only — does not change your access; your
          signed-in role is {signedInRole.replaceAll("_", " ")})
        </Label>
        <Select
          value={previewRole}
          onValueChange={(value) =>
            onPreviewRoleChange(value as TimetablePreviewRole)
          }
          items={{
            student: "Student (preview)",
            rep: "Class rep (preview)",
            admin: "Admin (preview)",
          }}
        >
          <SelectTrigger
            aria-labelledby="timetable-preview-label"
            className="min-h-11 w-[260px] max-w-full"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem className="min-h-11" value="student">Student (preview)</SelectItem>
            <SelectItem className="min-h-11" value="rep">Class rep (preview)</SelectItem>
            <SelectItem className="min-h-11" value="admin">Admin (preview)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {previewRole === "student" ? (
        <p className="text-sm text-muted-foreground">
          Student preview (demo): you see the published sample timetable only.
          In the real workflow, class reps draft changes for their level and
          admins approve or reject them before anything is published.
        </p>
      ) : null}

      {hasPending ? (
        <p
          role="status"
          className="rounded-md border border-gold bg-[#faf3e3] px-3 py-2 text-sm font-medium text-foreground"
        >
          Sample: a change is Pending approval. The published timetable below
          is unchanged until an admin approves it (demo preview only).
        </p>
      ) : null}

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {actionError}
      </p>
      {feedback ? (
        <p className="text-sm font-medium" role="status">
          {feedback}
        </p>
      ) : null}

      {/* Published timetable: desktop table, mobile day-grouped cards. */}
      {published.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Sample: no published timetable rows for {level} yet.
        </p>
      ) : (
        <>
          <div className="hidden md:block">
            <Card>
              <CardContent className="pt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Day</TableHead>
                      <TableHead scope="col">Time</TableHead>
                      <TableHead scope="col">Course</TableHead>
                      <TableHead scope="col">Venue</TableHead>
                      {previewRole === "rep" ? (
                        <TableHead scope="col">Sample action</TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {published.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell>{row.day}</TableCell>
                        <TableCell className="font-mono text-sm">
                          {row.start}–{row.end}
                        </TableCell>
                        <TableCell className="whitespace-normal">
                          <span className="font-mono text-sm">
                            {row.courseCode}
                          </span>{" "}
                          {row.courseTitle}
                        </TableCell>
                        <TableCell>{row.venue}</TableCell>
                        {previewRole === "rep" ? (
                          <TableCell>
                            <Button
                              type="button"
                              variant="outline"
                              className="min-h-11"
                              onClick={() => startEdit(row)}
                            >
                              Edit venue/time (draft)
                            </Button>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col gap-4 md:hidden">
            {WEEKDAYS.map((day) => {
              const dayRows = published.filter((row) => row.day === day);
              if (dayRows.length === 0) return null;
              return (
                <div key={day} className="flex flex-col gap-2">
                  <h3 className="text-base font-medium">{day} (sample)</h3>
                  {dayRows.map((row) => (
                    <Card key={row.id}>
                      <CardContent className="flex flex-col gap-1 pt-4">
                        <p className="text-sm font-medium break-words">
                          <span className="font-mono">{row.courseCode}</span>{" "}
                          {row.courseTitle}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {row.start}–{row.end} · {row.venue} (sample)
                        </p>
                        {previewRole === "rep" ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="mt-2 min-h-11 w-fit"
                            onClick={() => startEdit(row)}
                          >
                            Edit venue/time (draft)
                          </Button>
                        ) : null}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}

      {previewRole === "rep" && editingRow ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              Edit draft (sample):{" "}
              <span className="font-mono">{editingRow.courseCode}</span>{" "}
              {editingRow.courseTitle}
            </CardTitle>
            <CardDescription>
              Saving creates a Draft only (demo). The published timetable
              stays unchanged until submission and admin approval.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {editError ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {editError}
              </p>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="tt-edit-venue">Venue (sample draft)</Label>
                <Input
                  id="tt-edit-venue"
                  value={editVenue}
                  onChange={(e) => setEditVenue(e.target.value)}
                  autoFocus
                  className="min-h-11"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="tt-edit-start">Start time (sample draft)</Label>
                <Input
                  id="tt-edit-start"
                  type="time"
                  value={editStart}
                  onChange={(e) => setEditStart(e.target.value)}
                  className="min-h-11"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="tt-edit-end">End time (sample draft)</Label>
                <Input
                  id="tt-edit-end"
                  type="time"
                  value={editEnd}
                  onChange={(e) => setEditEnd(e.target.value)}
                  className="min-h-11"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="tt-edit-note">Note for admin (sample)</Label>
              <Input
                id="tt-edit-note"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Why is this changing? (sample)"
                className="min-h-11"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="min-h-11" onClick={saveEditDraft}>
                Save as draft (demo)
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  setEditingId(null);
                  setEditError("");
                }}
              >
                Cancel edit (demo)
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {previewRole === "rep" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              Add a draft entry (sample, class rep preview)
            </CardTitle>
            <CardDescription>
              Demo only — this creates a Draft on this page. It is not
              published until submitted and approved by an admin preview.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={saveAddDraft} noValidate>
              {addError ? (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {addError}
                </p>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="tt-add-day">Day (sample draft)</Label>
                  <Select
                    value={addDay}
                    onValueChange={(value) => setAddDay(value ?? "Monday")}
                    items={WEEKDAYS.map((day) => ({ value: day, label: day }))}
                  >
                    <SelectTrigger id="tt-add-day" className="min-h-11 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEEKDAYS.map((day) => (
                        <SelectItem className="min-h-11" key={day} value={day}>
                          {day}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="tt-add-code">Course code (sample draft)</Label>
                  <Input
                    id="tt-add-code"
                    value={addCode}
                    onChange={(e) => setAddCode(e.target.value)}
                    placeholder="SEN203"
                    className="min-h-11"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="tt-add-title">Course title (sample draft)</Label>
                  <Input
                    id="tt-add-title"
                    value={addTitle}
                    onChange={(e) => setAddTitle(e.target.value)}
                    placeholder="Sample: Web Development Basics"
                    className="min-h-11"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="tt-add-venue">Venue (sample draft)</Label>
                  <Input
                    id="tt-add-venue"
                    value={addVenue}
                    onChange={(e) => setAddVenue(e.target.value)}
                    placeholder="Sample Lab 1"
                    className="min-h-11"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="tt-add-start">Start time (sample draft)</Label>
                  <Input
                    id="tt-add-start"
                    type="time"
                    value={addStart}
                    onChange={(e) => setAddStart(e.target.value)}
                    className="min-h-11"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="tt-add-end">End time (sample draft)</Label>
                  <Input
                    id="tt-add-end"
                    type="time"
                    value={addEnd}
                    onChange={(e) => setAddEnd(e.target.value)}
                    className="min-h-11"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="tt-add-note">Note for admin (sample)</Label>
                <Input
                  id="tt-add-note"
                  value={addNote}
                  onChange={(e) => setAddNote(e.target.value)}
                  placeholder="Why is this being added? (sample)"
                  className="min-h-11"
                />
              </div>
              <Button type="submit" variant="outline" className="min-h-11 w-fit">
                Add draft entry (demo)
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {previewRole !== "student" ? (
        <>
          <div className="flex flex-col gap-3">
            <h3 className="text-base font-medium">
              Sample proposals for {level} (local only)
            </h3>
            {workflow.proposals.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Sample: no draft changes yet in this demo preview.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {workflow.proposals.map((proposal) => (
                  <li key={proposal.id}>
                    <Card>
                      <CardContent className="flex flex-col gap-2 pt-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "inline-flex w-fit items-center rounded-md border px-2 py-1 text-xs font-medium",
                              chipClassName(proposal.status),
                            )}
                          >
                            {timetableProposalStatusLabel(proposal.status)}
                          </span>
                          <Badge variant="outline" className="h-auto rounded-md px-2 py-1">
                            {proposal.kind === "edit" ? "Edit (sample)" : "New entry (sample)"}
                          </Badge>
                        </div>
                        <p className="text-sm font-medium break-words">
                          {describeProposal(proposal)}
                        </p>
                        {proposal.before ? (
                          <p className="text-sm text-muted-foreground break-words">
                            Published before (sample): {proposal.before.day}{" "}
                            {proposal.before.start}–{proposal.before.end},{" "}
                            {proposal.before.courseTitle}, {proposal.before.venue}
                          </p>
                        ) : null}
                        {proposal.note ? (
                          <p className="text-sm break-words">
                            Rep note (sample): {proposal.note}
                          </p>
                        ) : null}
                        {proposalButtons(proposal)}
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-base font-medium">
              Sample change log (local only)
            </h3>
            <ol className="flex flex-col gap-1" aria-label="Sample timetable change log">
              {[...workflow.log].reverse().map((entry) => (
                <li key={entry.id} className="text-sm break-words">
                  <span className="text-muted-foreground">
                    {entry.at} · {entry.actor} —
                  </span>{" "}
                  <span className="font-medium">{entry.action}:</span>{" "}
                  {entry.detail}
                </li>
              ))}
            </ol>
          </div>
        </>
      ) : null}
    </section>
  );
}
