// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

/**
 * Phase 6 portal shells (FR-8): project showcase submission, SIWES /
 * final-year submissions with the four-state flow and reviewer
 * comments, and events with proposals. Demo-labelled sample data;
 * the real API (lib/admin-projects) is fail-closed (503) until the
 * database is wired, so actions change local state only.
 */

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SampleNote } from "@/components/site-blocks";
import {
  DEMO_SUBMISSION_LABELS, demoSubmissions,
  type DemoSubmission, type DemoSubmissionStatus,
} from "@/lib/demo-admin56";
import { portalEvents } from "@/lib/modules-data";

const STEPS: { status: DemoSubmissionStatus; label: string }[] = [
  { status: "submitted", label: "Submitted" },
  { status: "under_review", label: "Under review" },
  { status: "approved", label: "Approved / needs changes" },
];

function stepIndex(status: DemoSubmissionStatus): number {
  return status === "submitted" ? 0 : status === "under_review" ? 1 : 2;
}

export function SubmissionsPanel() {
  const [submissions, setSubmissions] = useState<DemoSubmission[]>(demoSubmissions);
  const [form, setForm] = useState({
    type: "SIWES" as DemoSubmission["type"], title: "", supervisorOrCompany: "",
    summary: "", repoUrl: "",
  });
  const [project, setProject] = useState({ title: "", description: "", stack: "", builders: "", repoUrl: "" });
  const [myProjects, setMyProjects] = useState<{ title: string; status: string }[]>([
    { title: "Sample Showcase Project", status: "pending" },
  ]);
  const [comment, setComment] = useState<Record<string, string>>({});

  function submitSubmission(event: React.FormEvent) {
    event.preventDefault();
    if (form.title.trim().length < 4 || form.supervisorOrCompany.trim().length < 2) {
      toast.error("Enter a sample title and supervisor / host company.");
      return;
    }
    setSubmissions((prev) => [
      {
        id: `sub-${Date.now()}`, type: form.type, title: form.title.trim(),
        supervisorOrCompany: form.supervisorOrCompany.trim(),
        status: "submitted", comments: [],
      },
      ...prev,
    ]);
    setForm({ ...form, title: "", supervisorOrCompany: "", summary: "", repoUrl: "" });
    toast.success("Sample submission added as Submitted. Demo only — nothing was saved on a server.");
  }

  function submitProject(event: React.FormEvent) {
    event.preventDefault();
    if (project.title.trim().length < 4 || project.builders.trim().length < 2) {
      toast.error("Enter a sample project title and builders.");
      return;
    }
    setMyProjects((prev) => [{ title: project.title.trim(), status: "pending" }, ...prev]);
    setProject({ title: "", description: "", stack: "", builders: "", repoUrl: "" });
    toast.success("Sample project submitted for admin approval. Demo only — it is not public and nothing was saved.");
  }

  return (
    <div className="flex flex-col gap-8">
      <SampleNote>
        Demo shell with sample data. Submissions, reviewer comments, and
        showcase approval run through the Phase 6 API once the database is
        wired; until then it answers 503 and this page saves nothing.
      </SampleNote>

      <section aria-labelledby="my-submissions" className="flex flex-col gap-4">
        <h2 id="my-submissions" className="font-display text-xl font-medium">My submissions (sample)</h2>
        {submissions.map((submission) => (
          <Card key={submission.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="rounded-md">{submission.type} (sample)</Badge>
                <Badge variant="outline" className="rounded-md">{DEMO_SUBMISSION_LABELS[submission.status]}</Badge>
              </div>
              <CardTitle className="text-lg">{submission.title}</CardTitle>
              <CardDescription>
                {submission.type === "SIWES" ? "Host company/organisation" : "Supervisor"}: {submission.supervisorOrCompany}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ol className="flex flex-wrap gap-2" aria-label="Submission progress">
                {STEPS.map((step, i) => (
                  <li
                    key={step.status}
                    aria-current={i === stepIndex(submission.status) ? "step" : undefined}
                    className={`rounded-md border px-3 py-1 text-sm ${i <= stepIndex(submission.status) ? "border-accent font-medium" : "text-muted-foreground"}`}
                  >
                    {i < stepIndex(submission.status) ? "Completed — " : i === stepIndex(submission.status) ? "Current — " : ""}
                    {step.status === "approved" && submission.status === "needs_changes" ? "Needs changes" : step.label}
                  </li>
                ))}
              </ol>
              {submission.comments.map((c, i) => (
                <p key={i} className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                  <span className="font-medium">{c.author}:</span> {c.body}
                </p>
              ))}
              <div className="flex flex-col gap-2">
                <Label htmlFor={`comment-${submission.id}`}>Add a comment (sample)</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id={`comment-${submission.id}`}
                    value={comment[submission.id] ?? ""}
                    onChange={(e) => setComment({ ...comment, [submission.id]: e.target.value })}
                    placeholder="Reply to your reviewer (demo)"
                  />
                  <Button
                    type="button" variant="outline" className="h-10 shrink-0"
                    onClick={() => {
                      const body = (comment[submission.id] ?? "").trim();
                      if (!body) { toast.error("Write a sample comment first."); return; }
                      setSubmissions((prev) => prev.map((s) => s.id === submission.id
                        ? { ...s, comments: [...s.comments, { author: "You (sample)", body }] } : s));
                      setComment({ ...comment, [submission.id]: "" });
                      toast.success("Sample comment added. Demo only.");
                    }}
                  >
                    Comment
                  </Button>
                  {submission.status === "needs_changes" && (
                    <Button
                      type="button" className="h-10 shrink-0"
                      onClick={() => {
                        setSubmissions((prev) => prev.map((s) => s.id === submission.id ? { ...s, status: "submitted" } : s));
                        toast.success("Sample submission resubmitted. Demo only.");
                      }}
                    >
                      Resubmit
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">New SIWES / FYP submission (sample)</CardTitle>
            <CardDescription>Four-state flow: submitted → under review → approved or needs changes, with reviewer comments.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitSubmission} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="sub-type">Type</Label>
                <Select value={form.type} onValueChange={(v) => v && setForm({ ...form, type: v as DemoSubmission["type"] })} items={[{ value: "SIWES", label: "SIWES" }, { value: "Final-year project", label: "Final-year project" }]}>
                  <SelectTrigger id="sub-type" className="h-10 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SIWES">SIWES</SelectItem>
                    <SelectItem value="Final-year project">Final-year project</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sub-title">Title (sample)</Label>
                <Input id="sub-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Sample submission title" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sub-supervisor">{form.type === "SIWES" ? "Host company/organisation (sample)" : "Supervisor (sample)"}</Label>
                <Input id="sub-supervisor" value={form.supervisorOrCompany} onChange={(e) => setForm({ ...form, supervisorOrCompany: e.target.value })} placeholder="Sample name" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sub-summary">Summary (sample)</Label>
                <Textarea id="sub-summary" rows={3} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} placeholder="What you built or did (demo typing only)" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sub-repo">Repo link, optional (sample)</Label>
                <Input id="sub-repo" type="url" value={form.repoUrl} onChange={(e) => setForm({ ...form, repoUrl: e.target.value })} placeholder="https://example.com/repo" />
              </div>
              <Button type="submit" className="h-10 w-fit">Submit (demo)</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Submit a showcase project (sample)</CardTitle>
            <CardDescription>Admin approval before public display. Yours stay pending until a different admin approves.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <form onSubmit={submitProject} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="proj-title">Title (sample)</Label>
                <Input id="proj-title" value={project.title} onChange={(e) => setProject({ ...project, title: e.target.value })} placeholder="Sample project" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="proj-desc">Description (sample)</Label>
                <Textarea id="proj-desc" rows={3} value={project.description} onChange={(e) => setProject({ ...project, description: e.target.value })} placeholder="What it does (demo typing only)" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="proj-stack">Stack (sample)</Label>
                  <Input id="proj-stack" value={project.stack} onChange={(e) => setProject({ ...project, stack: e.target.value })} placeholder="TypeScript, Postgres" />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="proj-builders">Builders (sample)</Label>
                  <Input id="proj-builders" value={project.builders} onChange={(e) => setProject({ ...project, builders: e.target.value })} placeholder="Sample team" />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="proj-repo">Repo link, optional (sample)</Label>
                <Input id="proj-repo" type="url" value={project.repoUrl} onChange={(e) => setProject({ ...project, repoUrl: e.target.value })} placeholder="https://example.com/repo" />
              </div>
              <Button type="submit" className="h-10 w-fit">Submit for approval (demo)</Button>
            </form>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">My showcase submissions (sample)</h3>
              {myProjects.map((p, i) => (
                <p key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  {p.title}
                  <Badge variant="outline" className="rounded-md">{p.status} (sample)</Badge>
                </p>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function EventsPanel() {
  const [proposal, setProposal] = useState({ title: "", kind: "seminar", venue: "", startsAt: "" });
  const [proposed, setProposed] = useState<string[]>([]);

  return (
    <div className="flex flex-col gap-8">
      <SampleNote>
        Demo shell with sample events. Approved events list here and on the
        public site; proposals from reps/lecturers/admins wait for admin
        approval. No RSVP (FR-8).
      </SampleNote>
      <section aria-labelledby="upcoming-events" className="flex flex-col gap-4">
        <h2 id="upcoming-events" className="font-display text-xl font-medium">Upcoming sample events</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {portalEvents.map((event) => (
            <Card key={event.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="rounded-md">{event.category} (sample)</Badge>
                  <span className="text-sm text-muted-foreground">{event.date} · {event.venue}</span>
                </div>
                <CardTitle className="text-lg">{event.title}</CardTitle>
                <CardDescription>{event.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">Listing only — no RSVP, no attendance taken here.</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Propose an event (sample)</CardTitle>
          <CardDescription>Class reps, lecturers, and admins propose; an admin approves before it lists. Hackathons, seminars, demo days.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (proposal.title.trim().length < 4 || !proposal.startsAt) {
                toast.error("Enter a sample title and start date/time.");
                return;
              }
              setProposed((prev) => [proposal.title.trim(), ...prev]);
              setProposal({ title: "", kind: "seminar", venue: "", startsAt: "" });
              toast.success("Sample event proposed for admin approval. Demo only — nothing was saved.");
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="event-title">Title (sample)</Label>
              <Input id="event-title" value={proposal.title} onChange={(e) => setProposal({ ...proposal, title: e.target.value })} placeholder="Sample seminar" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="event-kind">Kind</Label>
              <Select value={proposal.kind} onValueChange={(v) => v && setProposal({ ...proposal, kind: v })} items={[
                { value: "hackathon", label: "Hackathon" }, { value: "seminar", label: "Seminar" },
                { value: "demo_day", label: "Demo day" }, { value: "other", label: "Other" },
              ]}>
                <SelectTrigger id="event-kind" className="h-10 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="hackathon">Hackathon</SelectItem>
                  <SelectItem value="seminar">Seminar</SelectItem>
                  <SelectItem value="demo_day">Demo day</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="event-venue">Venue (sample)</Label>
              <Input id="event-venue" value={proposal.venue} onChange={(e) => setProposal({ ...proposal, venue: e.target.value })} placeholder="Sample Hall" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="event-starts">Starts (sample)</Label>
              <Input id="event-starts" type="datetime-local" value={proposal.startsAt} onChange={(e) => setProposal({ ...proposal, startsAt: e.target.value })} />
            </div>
            <Button type="submit" className="h-10 w-fit">Propose (demo)</Button>
          </form>
          {proposed.map((title, i) => (
            <p key={i} className="flex flex-wrap items-center gap-2 text-sm">
              {title} <Badge variant="outline" className="rounded-md">pending approval (sample)</Badge>
            </p>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
