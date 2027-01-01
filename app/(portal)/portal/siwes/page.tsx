"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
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
import { Textarea } from "@/components/ui/textarea";
import { SampleNote } from "@/components/site-blocks";
import {
  SUBMISSION_STATUS_LABELS,
  submissions,
  type ModuleSubmission,
  type SubmissionType,
} from "@/lib/modules-data";

function supervisorLabel(submission: ModuleSubmission): string {
  if (submission.type === "SIWES") return "Host company/organisation (sample)";
  if (submission.type === "Final-year project") return "Supervisor (sample)";
  return "Builders (sample)";
}

function stepperSteps(submission: ModuleSubmission) {
  const stage =
    submission.status === "submitted"
      ? 0
      : submission.status === "under-review"
        ? 1
        : 2;
  const outcomeLabel =
    submission.status === "approved"
      ? SUBMISSION_STATUS_LABELS.approved
      : submission.status === "needs-changes"
        ? SUBMISSION_STATUS_LABELS["needs-changes"]
        : "Decision pending";

  return [
    { label: "Submitted", hint: submission.submittedDate },
    { label: "Under review", hint: "Reviewer checks the submission" },
    { label: outcomeLabel, hint: "Approved, or sent back with feedback" },
  ].map((step, index) => ({
    ...step,
    state:
      index < stage
        ? ("completed" as const)
        : index === stage
          ? ("current" as const)
          : ("upcoming" as const),
  }));
}

function stepPrefix(state: "completed" | "current" | "upcoming"): string {
  if (state === "completed") return "Completed —";
  if (state === "current") return "Current step —";
  return "Not yet —";
}

export default function SiwesPage() {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<SubmissionType>("SIWES");
  const [supervisorOrCompany, setSupervisorOrCompany] = useState("");
  const [summary, setSummary] = useState("");
  const [repoLink, setRepoLink] = useState("");
  const [titleError, setTitleError] = useState("");
  const [supervisorError, setSupervisorError] = useState("");
  const [demoNotice, setDemoNotice] = useState<{
    title: string;
    type: SubmissionType;
  } | null>(null);

  function handleCheckForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let hasError = false;
    if (title.trim().length < 4) {
      setTitleError("Enter a submission title (demo typing only).");
      hasError = true;
    } else {
      setTitleError("");
    }
    if (supervisorOrCompany.trim().length < 2) {
      setSupervisorError(
        "Enter the supervisor or host company/organisation (demo typing only).",
      );
      hasError = true;
    } else {
      setSupervisorError("");
    }
    if (hasError) {
      setDemoNotice(null);
      return;
    }
    setDemoNotice({ title: title.trim(), type });
  }

  const supervisorHint =
    type === "SIWES"
      ? "For SIWES, this is the host company or organisation (sample). Try typing a sample name — it is not saved."
      : type === "Final-year project"
        ? "For a final-year project, this is the supervisor (sample)."
        : "For a project showcase, this is the builder or team (sample). Showcase entries are approved by an admin before public display (FR-8).";

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-12">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">
            SIWES &amp; projects
          </h1>
          <Badge variant="secondary" className="rounded-md">
            Demo only — nothing submitted
          </Badge>
        </div>
        <p className="text-base text-muted-foreground">
          Sample SIWES, final-year project and showcase submissions with their
          review status. The tracker below is sample data; the form records
          nothing.
        </p>
        <SampleNote>
          Demo content shown with sample data. No submission is sent, saved or
          reviewed here.
        </SampleNote>
      </div>

      <section
        aria-labelledby="tracker-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="tracker-heading" className="font-display text-xl font-medium">
            Submission tracker (sample)
          </h2>
          <p className="text-sm text-muted-foreground">
            Status flow (FR-8): submitted → under review → approved, or sent
            back as{" "}
            <strong>needs changes</strong> with reviewer feedback. Showcase
            submissions also need admin approval before public display.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {submissions.map((submission) => {
            const steps = stepperSteps(submission);
            return (
              <Card key={submission.id}>
                <CardHeader>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline" className="w-fit rounded-md">
                      {submission.type} (sample)
                    </Badge>
                    <Badge variant="secondary" className="w-fit rounded-md">
                      Status: {SUBMISSION_STATUS_LABELS[submission.status]} (sample)
                    </Badge>
                  </div>
                  <CardTitle className="text-lg">{submission.title}</CardTitle>
                  <CardDescription>
                    {supervisorLabel(submission)}: {submission.supervisorOrCompany}
                    <span className="block">
                      Submitted (sample): {submission.submittedDate}
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <ol className="flex flex-col gap-2" aria-label={`Review steps for ${submission.title}`}>
                    {steps.map((step) => (
                      <li
                        key={step.label}
                        aria-current={step.state === "current" ? "step" : undefined}
                        className="flex flex-col gap-0.5 rounded-lg border border-border p-3 text-sm"
                      >
                        <span className="font-medium">
                          {stepPrefix(step.state)} {step.label}
                          {step.state === "current" && (
                            <span className="sr-only"> (current step)</span>
                          )}
                        </span>
                        <span className="text-muted-foreground">{step.hint}</span>
                      </li>
                    ))}
                  </ol>

                  {submission.feedback && (
                    <p className="rounded-lg bg-secondary p-3 text-sm">
                      <span className="font-medium">Feedback (sample): </span>
                      {submission.feedback}
                    </p>
                  )}

                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium">Sample history</p>
                    <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                      {submission.history.map((entry) => (
                        <li key={`${entry.date}-${entry.status}`}>
                          {entry.date} · {SUBMISSION_STATUS_LABELS[entry.status]}:{" "}
                          {entry.note}
                        </li>
                      ))}
                    </ul>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="new-submission-heading"
        className="flex flex-col gap-4"
      >
        <h2
          id="new-submission-heading"
          className="font-display text-xl font-medium"
        >
          New submission (demo form)
        </h2>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Submission form shell</CardTitle>
              <CardDescription>
                Checking this form records nothing. It does not add a
                submission to the tracker above and no reviewer sees it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleCheckForm}
                noValidate
                className="flex flex-col gap-4"
              >
                <div className="flex flex-col gap-2">
                  <Label htmlFor="submission-title">Title</Label>
                  <Input
                    id="submission-title"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      setTitleError("");
                      setDemoNotice(null);
                    }}
                    placeholder="Sample: my SIWES report draft"
                    autoComplete="off"
                    className="h-10"
                    aria-invalid={titleError ? true : undefined}
                    aria-describedby={titleError ? "submission-title-error" : undefined}
                  />
                  {titleError && (
                    <p id="submission-title-error" className="text-sm text-destructive">
                      {titleError}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <Label id="submission-type-label">Submission type</Label>
                  <Select
                    value={type}
                    onValueChange={(value) => {
                      if (!value) return;
                      setType(value as SubmissionType);
                      setDemoNotice(null);
                    }}
                    items={[
                      { value: "SIWES", label: "SIWES" },
                      {
                        value: "Final-year project",
                        label: "Final-year project",
                      },
                      { value: "Project showcase", label: "Project showcase" },
                    ]}
                  >
                    <SelectTrigger
                      aria-labelledby="submission-type-label"
                      className="h-10 w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SIWES">SIWES</SelectItem>
                      <SelectItem value="Final-year project">
                        Final-year project
                      </SelectItem>
                      <SelectItem value="Project showcase">
                        Project showcase
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="submission-supervisor">
                    Supervisor / host company
                  </Label>
                  <Input
                    id="submission-supervisor"
                    value={supervisorOrCompany}
                    onChange={(e) => {
                      setSupervisorOrCompany(e.target.value);
                      setSupervisorError("");
                      setDemoNotice(null);
                    }}
                    placeholder="Sample supervisor or sample company"
                    autoComplete="off"
                    className="h-10"
                    aria-invalid={supervisorError ? true : undefined}
                    aria-describedby={
                      supervisorError
                        ? "submission-supervisor-error submission-supervisor-hint"
                        : "submission-supervisor-hint"
                    }
                  />
                  <p
                    id="submission-supervisor-hint"
                    className="text-sm text-muted-foreground"
                  >
                    {supervisorHint}
                  </p>
                  {supervisorError && (
                    <p
                      id="submission-supervisor-error"
                      className="text-sm text-destructive"
                    >
                      {supervisorError}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="submission-summary">
                    Summary (optional)
                  </Label>
                  <Textarea
                    id="submission-summary"
                    value={summary}
                    onChange={(e) => {
                      setSummary(e.target.value);
                      setDemoNotice(null);
                    }}
                    placeholder="Sample summary: what this SIWES placement, project or showcase entry is about."
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="submission-repo">
                    Repository or evidence link (optional)
                  </Label>
                  <Input
                    id="submission-repo"
                    type="url"
                    value={repoLink}
                    onChange={(e) => {
                      setRepoLink(e.target.value);
                      setDemoNotice(null);
                    }}
                    placeholder="https://example.com/sample-project"
                    autoComplete="off"
                    className="h-10"
                    aria-describedby="submission-repo-hint"
                  />
                  <p id="submission-repo-hint" className="text-sm text-muted-foreground">
                    For showcase entries (FR-8): title, description, stack,
                    builders and a repo link. Demo typing only — nothing is
                    fetched or saved.
                  </p>
                </div>

                <Button type="submit" className="h-10 w-fit">
                  Check demo form (records nothing)
                </Button>

                {demoNotice && (
                  <div
                    role="status"
                    className="flex flex-col gap-1 rounded-lg border border-border bg-secondary p-4 text-sm"
                  >
                    <p className="font-medium">Demo only — nothing was submitted.</p>
                    <p>
                      You typed a {demoNotice.type} titled “{demoNotice.title}”.
                      It was not sent to a supervisor, SIWES coordinator or
                      admin, and it does not appear in the tracker. Leaving
                      this page loses it.
                    </p>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">What happens in the real flow (FR-8)</CardTitle>
              <CardDescription>
                Sample explanation of the review this shell previews.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal flex flex-col gap-2 pl-5 text-sm">
                <li>
                  A student submits a SIWES logbook/report or a final-year
                  project proposal with its supervisor, or a showcase entry
                  with stack and repo link.
                </li>
                <li>
                  The submission moves from <strong>submitted</strong> to{" "}
                  <strong>under review</strong> by the relevant supervisor,
                  coordinator or admin.
                </li>
                <li>
                  The reviewer either <strong>approves</strong> it or sends it
                  back as <strong>needs changes</strong> with feedback.
                </li>
                <li>
                  Showcase entries are shown publicly only after admin
                  approval.
                </li>
              </ol>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
