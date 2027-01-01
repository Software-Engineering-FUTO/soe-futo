"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * E-voting (Phase 8 / FR-6), live against /api/portal/voting/*.
 *
 * One vote per voter per office; ballots are stored without any link
 * to voter identity; the window is enforced on the server; tallies
 * appear only after close (or to admin). Casting sends an
 * idempotency key generated for the reviewed ballot, so a retry
 * after a network failure cannot double-count. When the API is
 * unavailable (503, fail-closed) this renders the clearly-labelled
 * sample preview instead.
 */

import { useCallback, useEffect, useState } from "react";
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
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { DemoVoting } from "@/components/demo-voting";
import { apiGet, apiPost, formatLagos } from "@/components/dues-voting-client";
import { usePortal } from "@/components/portal-shell";
import type { Election } from "@/lib/dues-voting/types";

type LoadState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "live"; elections: Election[] };

interface OfficeDraft {
  title: string;
  eligibilityLevel: string;
  candidates: string;
}

const WINDOW_LABELS: Record<Election["windowState"], string> = {
  scheduled: "Scheduled",
  open: "Voting open",
  closed: "Voting closed",
};

export function PortalVoting() {
  const { viewer } = usePortal();
  const isAdmin = viewer.role === "admin";
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [reviewElectionId, setReviewElectionId] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [casting, setCasting] = useState(false);
  const [castDone, setCastDone] = useState<Record<string, boolean>>({});

  // Admin create-election form
  const [title, setTitle] = useState("");
  const [rules, setRules] = useState(
    "One vote per voter per office. Ballots are secret. Tallies are shown after voting closes.",
  );
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [publishNow, setPublishNow] = useState(true);
  const [officeDrafts, setOfficeDrafts] = useState<OfficeDraft[]>([
    { title: "President", eligibilityLevel: "", candidates: "" },
  ]);

  const load = useCallback(async () => {
    const result = await apiGet(
      "/api/portal/voting/elections",
      (body) => body.elections as Election[],
    );
    if (result.kind === "unavailable") setState({ kind: "unavailable" });
    else if (result.kind === "error") setState({ kind: "error", message: result.message });
    else setState({ kind: "live", elections: result.value });
  }, []);

  useEffect(() => {
    // Fetch on mount; state updates land in the async callback, and
    // the timer keeps the effect body itself free of setState.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading elections…
      </p>
    );
  }
  if (state.kind === "unavailable") {
    return (
      <div className="flex flex-col gap-6">
        <p
          role="note"
          className="rounded-lg border border-border bg-secondary p-4 text-sm"
        >
          <span className="font-medium">Live voting is not available yet.</span>{" "}
          The voting service is fail-closed until the database is wired, so
          no vote can be cast or counted here. This is a labelled sample
          preview of how voting will work.
        </p>
        <DemoVoting />
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <p role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">
        {state.message}
      </p>
    );
  }

  const { elections } = state;

  function startReview(election: Election) {
    const votable = election.offices.filter(
      (office) => office.viewerEligible && !office.viewerHasVoted,
    );
    const chosen = votable.filter((office) => choices[office.id]);
    if (chosen.length === 0) {
      setNotice({
        kind: "error",
        text: "Choose a candidate for at least one office you are eligible for.",
      });
      return;
    }
    setNotice(null);
    setIdempotencyKey(crypto.randomUUID());
    setReviewElectionId(election.id);
  }

  async function cast(election: Election) {
    const votable = election.offices.filter(
      (office) => office.viewerEligible && !office.viewerHasVoted && choices[office.id],
    );
    setCasting(true);
    const result = await apiPost(
      "/api/portal/voting/cast",
      {
        electionId: election.id,
        choices: votable.map((office) => ({
          officeId: office.id,
          candidateId: choices[office.id],
        })),
        idempotencyKey,
      },
      (body) => body.ballot as { officesCast: number; alreadyRecorded: boolean },
    );
    setCasting(false);
    if (result.kind === "ok") {
      setCastDone((prev) => ({ ...prev, [election.id]: true }));
      setReviewElectionId(null);
      setNotice({
        kind: "success",
        text: result.value.alreadyRecorded
          ? "That ballot was already recorded — your retry did not double-count."
          : `Ballot recorded for ${result.value.officesCast} office${result.value.officesCast === 1 ? "" : "s"}. Your choices are stored without any link to your identity.`,
      });
      void load();
    } else if (result.kind === "unavailable") {
      setState({ kind: "unavailable" });
    } else {
      // Keep the same idempotency key so retrying this exact ballot is safe.
      setNotice({
        kind: "error",
        text: `${result.message} You can retry safely — the same submission will not double-count.`,
      });
    }
  }

  async function adminAction(
    path: string,
    payload: Record<string, unknown>,
    successText: string,
  ) {
    const result = await apiPost(path, payload, (body) => body);
    if (result.kind === "ok") {
      setNotice({ kind: "success", text: successText });
      void load();
    } else if (result.kind === "error") {
      setNotice({ kind: "error", text: result.message });
    } else {
      setState({ kind: "unavailable" });
    }
  }

  async function handleCreateElection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const offices = officeDrafts.map((draft) => ({
      title: draft.title.trim(),
      eligibilityLevel: draft.eligibilityLevel || null,
      candidates: draft.candidates
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name, ...rest] = line.split("—");
          return { name: name.trim(), manifesto: rest.join("—").trim() };
        }),
    }));
    if (
      !title.trim() ||
      !opensAt ||
      !closesAt ||
      offices.some((o) => !o.title || o.candidates.length === 0)
    ) {
      setNotice({
        kind: "error",
        text: "Fill in the title, window, and at least one candidate per office (one per line).",
      });
      return;
    }
    await adminAction(
      "/api/portal/voting/elections/create",
      {
        title: title.trim(),
        rules: rules.trim(),
        status: publishNow ? "published" : "draft",
        opensAt: new Date(opensAt).toISOString(),
        closesAt: new Date(closesAt).toISOString(),
        offices,
      },
      `Election “${title.trim()}” created${publishNow ? " and published" : " as a draft"}.`,
    );
    setTitle("");
  }

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-10">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Voting</h1>
        <p className="text-base text-muted-foreground">
          Department elections. One secret ballot per voter per office;
          tallies are shown only after voting closes.
        </p>
      </div>

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className="rounded-lg border border-border bg-secondary p-4 text-sm"
        >
          {notice.text}
        </p>
      )}

      {elections.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No elections are published right now.
        </p>
      )}

      {elections.map((election) => {
        const votableOffices = election.offices.filter(
          (office) => office.viewerEligible && !office.viewerHasVoted,
        );
        const anyEligible = election.offices.some((office) => office.viewerEligible);
        const allVoted =
          anyEligible &&
          election.offices
            .filter((office) => office.viewerEligible)
            .every((office) => office.viewerHasVoted);
        const reviewing = reviewElectionId === election.id;
        return (
          <section
            key={election.id}
            aria-labelledby={`election-${election.id}`}
            className="flex flex-col gap-4"
          >
            <Card>
              <CardHeader>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" className="w-fit rounded-md">
                    {election.status === "voided"
                      ? "Voided"
                      : election.status === "draft"
                        ? "Draft (admin only)"
                        : WINDOW_LABELS[election.windowState]}
                  </Badge>
                  {election.resultsPublishedAt && (
                    <Badge variant="outline" className="w-fit rounded-md">
                      Results published
                    </Badge>
                  )}
                </div>
                <CardTitle id={`election-${election.id}`} className="text-lg">
                  {election.title}
                </CardTitle>
                <CardDescription>
                  {election.description}
                  {election.description ? " " : ""}
                  Window: {formatLagos(election.opensAt)} to{" "}
                  {formatLagos(election.closesAt)} (Africa/Lagos).
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 text-sm">
                {election.rules && <p className="whitespace-pre-wrap">{election.rules}</p>}
                <p>
                  Turnout: {election.turnoutCast} of {election.turnoutEligible}{" "}
                  eligible registered students have voted.
                </p>
                {election.status === "voided" && election.voidReason && (
                  <p>
                    <span className="font-medium">Void reason:</span>{" "}
                    {election.voidReason}
                  </p>
                )}
                {election.windowState === "open" && !election.tallies && (
                  <p className="text-muted-foreground">
                    Tallies are not shown while voting is open.
                  </p>
                )}
                {isAdmin && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {election.status === "draft" && (
                      <Button
                        type="button"
                        className="h-10"
                        onClick={() =>
                          void adminAction(
                            "/api/portal/voting/elections/publish",
                            { electionId: election.id },
                            "Election published.",
                          )
                        }
                      >
                        Publish election
                      </Button>
                    )}
                    {election.status === "published" &&
                      election.windowState === "closed" &&
                      !election.resultsPublishedAt && (
                        <Button
                          type="button"
                          className="h-10"
                          onClick={() =>
                            void adminAction(
                              "/api/portal/voting/elections/publish-results",
                              { electionId: election.id },
                              "Results published.",
                            )
                          }
                        >
                          Publish results
                        </Button>
                      )}
                    {election.status !== "voided" && (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10"
                        onClick={() => {
                          const reason = window.prompt(
                            "Reason for voiding this election (recorded in the audit log):",
                          );
                          if (reason?.trim()) {
                            void adminAction(
                              "/api/portal/voting/elections/void",
                              { electionId: election.id, reason: reason.trim() },
                              "Election voided.",
                            );
                          }
                        }}
                      >
                        Void election
                      </Button>
                    )}
                    <a
                      href={`/api/portal/voting/results/export?id=${election.id}`}
                      className="inline-flex h-10 items-center text-sm font-medium underline underline-offset-4"
                    >
                      Download results CSV (admin)
                    </a>
                  </div>
                )}
              </CardContent>
            </Card>

            {election.status === "published" &&
              election.windowState === "open" &&
              !castDone[election.id] &&
              (allVoted ? (
                <p role="status" className="rounded-lg border border-border p-4 text-sm">
                  You have voted in every office you are eligible for in this
                  election.
                </p>
              ) : !anyEligible ? (
                <p className="rounded-lg border border-border p-4 text-sm">
                  You are not eligible to vote in this election. Eligibility is
                  checked against your class-list level.
                </p>
              ) : reviewing ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Review your ballot</CardTitle>
                    <CardDescription>
                      Confirming casts a secret ballot. It cannot be changed
                      afterwards.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    <ul className="flex flex-col gap-1 text-sm">
                      {votableOffices
                        .filter((office) => choices[office.id])
                        .map((office) => (
                          <li key={office.id}>
                            {office.title}:{" "}
                            {office.candidates.find((c) => c.id === choices[office.id])
                              ?.name ?? "No choice"}
                          </li>
                        ))}
                    </ul>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10"
                        onClick={() => setReviewElectionId(null)}
                      >
                        Back to ballot
                      </Button>
                      <Button
                        type="button"
                        className="h-10"
                        disabled={casting}
                        onClick={() => void cast(election)}
                      >
                        {casting ? "Casting…" : "Confirm and cast ballot"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    startReview(election);
                  }}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  {election.offices.map((office) => (
                    <fieldset
                      key={office.id}
                      className="rounded-xl border border-border bg-card p-4"
                    >
                      <legend className="px-1 font-display text-base font-medium">
                        {office.title}
                      </legend>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {office.eligibilityLevel
                          ? `Eligible: ${office.eligibilityLevel} students only.`
                          : "Eligible: all students."}{" "}
                        Turnout for this office: {office.turnoutCast}.
                      </p>
                      {!office.viewerEligible ? (
                        <p className="mt-2 text-sm">
                          Not eligible for this office.
                        </p>
                      ) : office.viewerHasVoted ? (
                        <p className="mt-2 text-sm font-medium">
                          You have already voted for this office.
                        </p>
                      ) : (
                        <div className="mt-3 flex flex-col gap-2">
                          {office.candidates
                            .filter((candidate) => !candidate.withdrawn)
                            .map((candidate) => {
                              const inputId = `${office.id}-${candidate.id}`;
                              return (
                                <label
                                  key={candidate.id}
                                  htmlFor={inputId}
                                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-secondary has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
                                >
                                  <input
                                    id={inputId}
                                    type="radio"
                                    name={office.id}
                                    value={candidate.id}
                                    checked={choices[office.id] === candidate.id}
                                    onChange={() => {
                                      setChoices((prev) => ({
                                        ...prev,
                                        [office.id]: candidate.id,
                                      }));
                                      setNotice(null);
                                    }}
                                    className="mt-0.5 size-4 shrink-0 accent-primary"
                                  />
                                  <span className="flex flex-col gap-0.5">
                                    <span className="text-sm font-medium">
                                      {candidate.name}
                                    </span>
                                    {candidate.manifesto && (
                                      <span className="text-sm text-muted-foreground">
                                        {candidate.manifesto}
                                      </span>
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                      )}
                    </fieldset>
                  ))}
                  <Button type="submit" className="h-10 w-fit">
                    Review ballot
                  </Button>
                </form>
              ))}

            {castDone[election.id] && (
              <p role="status" className="rounded-lg border border-border bg-secondary p-4 text-sm">
                Ballot recorded. Tallies will be shown after voting closes
                {election.resultsPublishedAt ? " (results are published)" : ""}.
              </p>
            )}

            {election.tallies && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">
                    {election.windowState === "closed" || election.resultsPublishedAt
                      ? "Results"
                      : "Tallies (admin view while voting is open)"}
                  </CardTitle>
                  <CardDescription>
                    Aggregate counts only — no individual choices exist to show.
                  </CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto pt-4">
                  <Table>
                    <TableCaption>Per-office tallies for {election.title}.</TableCaption>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Office</TableHead>
                        <TableHead>Candidate</TableHead>
                        <TableHead>Votes</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {election.tallies.map((tally) => (
                        <TableRow key={tally.candidateId}>
                          <TableCell>{tally.officeTitle}</TableCell>
                          <TableCell>{tally.candidateName}</TableCell>
                          <TableCell>{tally.votes}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </section>
        );
      })}

      {isAdmin && (
        <section aria-labelledby="create-election-heading" className="flex flex-col gap-4">
          <h2 id="create-election-heading" className="font-display text-xl font-medium">
            Create an election (admin)
          </h2>
          <Card className="max-w-[820px]">
            <CardContent className="pt-4">
              <form
                onSubmit={handleCreateElection}
                noValidate
                className="flex flex-col gap-4"
              >
                <div className="flex flex-col gap-2">
                  <Label htmlFor="election-title">Title</Label>
                  <Input
                    id="election-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="ASES executive election 2026/2027"
                    className="h-10"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="election-opens">Voting opens</Label>
                    <Input
                      id="election-opens"
                      type="datetime-local"
                      value={opensAt}
                      onChange={(e) => setOpensAt(e.target.value)}
                      className="h-10"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="election-closes">Voting closes</Label>
                    <Input
                      id="election-closes"
                      type="datetime-local"
                      value={closesAt}
                      onChange={(e) => setClosesAt(e.target.value)}
                      className="h-10"
                    />
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  Times are enforced on the server. Enter them in your local
                  time; students see the window in Africa/Lagos.
                </p>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="election-rules">Published rules</Label>
                  <Textarea
                    id="election-rules"
                    value={rules}
                    onChange={(e) => setRules(e.target.value)}
                  />
                </div>
                {officeDrafts.map((draft, index) => (
                  <fieldset
                    key={index}
                    className="flex flex-col gap-3 rounded-xl border border-border p-4"
                  >
                    <legend className="px-1 text-sm font-medium">
                      Office {index + 1}
                    </legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-2">
                        <Label htmlFor={`office-title-${index}`}>Office title</Label>
                        <Input
                          id={`office-title-${index}`}
                          value={draft.title}
                          onChange={(e) =>
                            setOfficeDrafts((prev) =>
                              prev.map((d, i) =>
                                i === index ? { ...d, title: e.target.value } : d,
                              ),
                            )
                          }
                          className="h-10"
                        />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor={`office-level-${index}`}>
                          Eligible level (blank = all students)
                        </Label>
                        <Input
                          id={`office-level-${index}`}
                          value={draft.eligibilityLevel}
                          onChange={(e) =>
                            setOfficeDrafts((prev) =>
                              prev.map((d, i) =>
                                i === index
                                  ? { ...d, eligibilityLevel: e.target.value }
                                  : d,
                              ),
                            )
                          }
                          placeholder="200L"
                          className="h-10"
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor={`office-candidates-${index}`}>
                        Candidates (one per line: Name — manifesto)
                      </Label>
                      <Textarea
                        id={`office-candidates-${index}`}
                        value={draft.candidates}
                        onChange={(e) =>
                          setOfficeDrafts((prev) =>
                            prev.map((d, i) =>
                              i === index ? { ...d, candidates: e.target.value } : d,
                            ),
                          )
                        }
                        placeholder={"Adaeze Example — clearer notice channels\nChidi Example — more lab access"}
                      />
                    </div>
                  </fieldset>
                ))}
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10"
                    onClick={() =>
                      setOfficeDrafts((prev) => [
                        ...prev,
                        { title: "", eligibilityLevel: "", candidates: "" },
                      ])
                    }
                  >
                    Add another office
                  </Button>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={publishNow}
                      onChange={(e) => setPublishNow(e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    Publish immediately (otherwise draft)
                  </label>
                </div>
                <Button type="submit" className="h-10 w-fit">
                  Create election
                </Button>
              </form>
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  );
}
