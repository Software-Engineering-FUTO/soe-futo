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
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SampleNote } from "@/components/site-blocks";
import { usePortal } from "@/components/portal-shell";
import {
  elections,
  isEligibleForElection,
  type Election,
} from "@/lib/modules-data";

type BallotStep = "ballot" | "review" | "demo-done";

function electionStatusLabel(election: Election): string {
  if (election.status === "open") return "Open (sample window)";
  if (election.status === "closed") return "Closed (sample)";
  return "Scheduled (sample)";
}

function eligibilityText(election: Election): string {
  return election.eligibility === "all-students"
    ? "Eligible: all sample students"
    : `Eligible: sample students in ${election.eligibility} only`;
}

export default function VotingPage() {
  const { level } = usePortal();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [step, setStep] = useState<BallotStep>("ballot");
  const [error, setError] = useState("");

  const openElection = elections[0];
  const levelElection = elections[1];
  const closedElection = elections[2];

  const missingOffices = openElection.offices.filter(
    (office) => !choices[office.id],
  );

  function candidateName(officeId: string, candidateId: string): string {
    const office = openElection.offices.find((o) => o.id === officeId);
    return (
      office?.candidates.find((c) => c.id === candidateId)?.name ??
      "No choice made"
    );
  }

  function handleReview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missingOffices.length > 0) {
      setError(
        `Choose a candidate for: ${missingOffices.map((o) => o.title).join(", ")}. One choice per office is required in this demo ballot.`,
      );
      return;
    }
    setError("");
    setStep("review");
  }

  function handleConfirmDemo() {
    // Demo double-submit guard: this only moves local UI state. Nothing is
    // sent, stored or counted, and the confirm control is replaced below.
    setStep("demo-done");
  }

  function handleStartOver() {
    setChoices({});
    setError("");
    setStep("ballot");
  }

  const eligibleForOpen = isEligibleForElection(level, openElection);
  const eligibleForLevelBallot = isEligibleForElection(level, levelElection);

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-12">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">Voting</h1>
          <Badge variant="secondary" className="rounded-md">
            Demo only — no vote recorded
          </Badge>
        </div>
        <p className="text-base text-muted-foreground">
          Sample elections, a sample ballot and sample tallies for a closed
          election. Choosing or confirming here sends and saves nothing.
        </p>
        <SampleNote>
          Demo content shown with sample data. No vote is recorded, stored or
          counted on this page.
        </SampleNote>
      </div>

      <section aria-labelledby="elections-heading" className="flex flex-col gap-4">
        <h2 id="elections-heading" className="font-display text-xl font-medium">
          Elections
        </h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {elections.map((election) => {
            const eligible = isEligibleForElection(level, election);
            return (
              <Card key={election.id}>
                <CardHeader>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="secondary" className="w-fit rounded-md">
                      {electionStatusLabel(election)}
                    </Badge>
                    <Badge variant="outline" className="w-fit rounded-md">
                      {eligible
                        ? `Eligible for your sample level (${level})`
                        : `Not eligible for your sample level (${level})`}
                    </Badge>
                  </div>
                  <CardTitle className="text-lg">{election.title}</CardTitle>
                  <CardDescription>{election.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-1 text-sm">
                  <p>
                    Window (sample): {election.opensAt} to {election.closesAt}
                  </p>
                  <p>{eligibilityText(election)}</p>
                  <p>
                    Sample turnout: {election.sampleTurnoutCast} of{" "}
                    {election.sampleTurnoutEligible} eligible sample students
                    have voted.
                  </p>
                  {election.status === "open" && (
                    <p className="text-muted-foreground">
                      Tallies are not shown while this sample election is open
                      (FR-6.5).
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="ballot-heading" className="flex flex-col gap-4">
        <h2 id="ballot-heading" className="font-display text-xl font-medium">
          Ballot — {openElection.title}
        </h2>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Rules summary (sample)</CardTitle>
            <CardDescription>
              Published sample rules for this sample ballot (FR-6).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="list-disc flex flex-col gap-1 pl-5 text-sm">
              {openElection.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-muted-foreground">
              Sample turnout so far: {openElection.sampleTurnoutCast} of{" "}
              {openElection.sampleTurnoutEligible} eligible sample students.
              Turnout counts only — no per-candidate tallies are shown for an
              open election.
            </p>
          </CardContent>
        </Card>

        {step === "demo-done" ? (
          <Card>
            <CardHeader>
              <Badge variant="secondary" className="w-fit rounded-md">
                Demo only — no vote recorded
              </Badge>
              <CardTitle className="text-lg">
                This demo ballot was not submitted
              </CardTitle>
              <CardDescription>
                Your choices below were shown for review only. They were not
                sent, saved or counted, and confirming again is not possible
                from this state.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div role="status" className="flex flex-col gap-1 text-sm">
                <p className="font-medium">
                  Demo only — no vote recorded.
                </p>
                <p className="text-muted-foreground">
                  In the real system (FR-6), one secret ballot per voter per
                  office would be stored without linking it to your identity.
                  Nothing here does that.
                </p>
              </div>
              <ul className="flex flex-col gap-1 text-sm">
                {openElection.offices.map((office) => (
                  <li key={office.id}>
                    {office.title}: {candidateName(office.id, choices[office.id] ?? "")}
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                variant="outline"
                className="h-10 w-fit"
                onClick={handleStartOver}
              >
                Start over (demo)
              </Button>
            </CardContent>
          </Card>
        ) : (
          <form onSubmit={handleReview} noValidate>
            <div className="flex flex-col gap-4">
              {!eligibleForOpen && (
                <p className="rounded-lg border border-border p-4 text-sm">
                  Not eligible for this sample ballot. Your sample level is{" "}
                  {level}.
                </p>
              )}
              {eligibleForOpen && (
                <p className="text-sm text-muted-foreground">
                  Sample eligibility check passed for level {level}: this
                  ballot is open to all sample students.
                </p>
              )}

              {openElection.offices.map((office) => (
                <fieldset
                  key={office.id}
                  className="rounded-xl border border-border bg-card p-4"
                >
                  <legend className="px-1 font-display text-base font-medium">
                    {office.title}
                  </legend>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Choose one candidate. One vote per voter per office.
                  </p>
                  <div className="mt-3 flex flex-col gap-2">
                    {office.candidates.map((candidate) => {
                      const inputId = `${office.id}-${candidate.id}`;
                      return (
                        <label
                          key={candidate.id}
                          htmlFor={inputId}
                          className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-secondary has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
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
                              setError("");
                            }}
                            className="mt-0.5 size-4 shrink-0 accent-primary"
                          />
                          <span className="flex flex-col gap-0.5">
                            <span className="text-sm font-medium">
                              {candidate.name}
                            </span>
                            <span className="text-sm text-muted-foreground">
                              {candidate.manifesto}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ))}

              {error && (
                <p id="ballot-error" role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}

              {step === "ballot" && (
                <Button type="submit" className="h-10 w-fit">
                  Review demo choices
                </Button>
              )}
            </div>
          </form>
        )}

        {step === "review" && (
          <Card aria-labelledby="review-heading">
            <CardHeader>
              <CardTitle id="review-heading" className="text-lg">
                Review your demo choices
              </CardTitle>
              <CardDescription>
                Confirming here still records nothing. This step only shows
                what a real confirmation would check before a secret ballot
                was stored (FR-6).
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ul className="flex flex-col gap-1 text-sm">
                {openElection.offices.map((office) => (
                  <li key={office.id}>
                    {office.title}: {candidateName(office.id, choices[office.id] ?? "")}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  onClick={() => setStep("ballot")}
                >
                  Back to ballot
                </Button>
                <Button type="button" className="h-10" onClick={handleConfirmDemo}>
                  Confirm demo choices (records nothing)
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </section>

      <section
        aria-labelledby="level-ballot-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="level-ballot-heading" className="font-display text-xl font-medium">
          Example: a level-restricted ballot
        </h2>
        <Card>
          <CardHeader>
            <Badge variant="secondary" className="w-fit rounded-md">
              {electionStatusLabel(levelElection)}
            </Badge>
            <CardTitle className="text-lg">{levelElection.title}</CardTitle>
            <CardDescription>
              {levelElection.description} Window (sample):{" "}
              {levelElection.opensAt} to {levelElection.closesAt}. Sample
              turnout: {levelElection.sampleTurnoutCast} of{" "}
              {levelElection.sampleTurnoutEligible} eligible sample students.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {eligibleForLevelBallot ? (
              <>
                <p className="font-medium">
                  Eligible in this sample: your sample level is{" "}
                  {levelElection.eligibility}.
                </p>
                <p className="text-muted-foreground">
                  In the real system this check runs when the ballot opens
                  against an active account linked to a class-list row (FR-6).
                  Change the level in the portal header to see the ineligible
                  wording instead. No ballot is offered in this example
                  section, and nothing is recorded here.
                </p>
              </>
            ) : (
              <>
                <p className="font-medium">
                  Not eligible for this sample ballot.
                </p>
                <p>
                  This sample ballot is for sample students in{" "}
                  {levelElection.eligibility} only. Your sample level is{" "}
                  {level}. No choices are offered to ineligible voters.
                </p>
                <p className="text-muted-foreground">
                  This plain notice is the ineligible-voter pattern required
                  by FR-6. Change the level in the portal header to{" "}
                  {levelElection.eligibility} to see the eligible wording.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="closed-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="closed-heading" className="font-display text-xl font-medium">
            Closed sample election — tallies (sample)
          </h2>
          <p className="text-sm text-muted-foreground">
            {closedElection.title}. Tallies are shown here only because this
            sample election is closed (FR-6.5). Sample turnout:{" "}
            {closedElection.sampleTurnoutCast} of{" "}
            {closedElection.sampleTurnoutEligible} eligible sample students.
          </p>
        </div>
        <Card>
          <CardContent className="pt-4">
            <Table>
              <TableCaption>
                Sample tallies for the closed sample election only — not a
                real result.
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Office (sample)</TableHead>
                  <TableHead>Candidate (sample)</TableHead>
                  <TableHead>Sample votes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {closedElection.offices.flatMap((office) =>
                  office.candidates.map((candidate) => (
                    <TableRow key={candidate.id}>
                      <TableCell>{office.title}</TableCell>
                      <TableCell>{candidate.name}</TableCell>
                      <TableCell>{candidate.sampleVotes ?? 0}</TableCell>
                    </TableRow>
                  )),
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
