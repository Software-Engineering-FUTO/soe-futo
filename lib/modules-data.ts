/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import { events as sampleEvents, type DeptEvent, type Level } from "./sample-data";

/**
 * Sample data for the MyASES module demo shells (Slice C).
 *
 * Everything here is labelled sample data for a UI demo only. There is no
 * backend behind it: no votes, payments or submissions are recorded, and
 * nothing here is persisted. Amounts are in naira.
 */

export function formatNaira(amountNaira: number): string {
  return `₦${amountNaira.toLocaleString("en-NG")}`;
}

/* ------------------------------------------------------------------ */
/* Elections / e-voting (SRS FR-6)                                     */
/* ------------------------------------------------------------------ */

export type ElectionStatus = "open" | "scheduled" | "closed";

export interface ElectionCandidate {
  id: string;
  /** Sample candidate name — labelled "Sample" wherever it is shown. */
  name: string;
  manifesto: string;
  /** Vote count. Only populated for the closed sample election (FR-6.5). */
  sampleVotes?: number;
}

export interface ElectionOffice {
  id: string;
  title: string;
  candidates: ElectionCandidate[];
}

export interface Election {
  id: string;
  title: string;
  description: string;
  status: ElectionStatus;
  /** ISO dates, shown verbatim in the demo (matches lib/sample-data.ts). */
  opensAt: string;
  closesAt: string;
  /** "all-students", or the single level this ballot is restricted to. */
  eligibility: "all-students" | Level;
  /** Sample turnout. Counts only — never per-candidate tallies while open. */
  sampleTurnoutCast: number;
  sampleTurnoutEligible: number;
  rules: string[];
  offices: ElectionOffice[];
}

export function isEligibleForElection(level: Level, election: Election): boolean {
  return election.eligibility === "all-students" || election.eligibility === level;
}

export const elections: Election[] = [
  {
    id: "sample-ases-executive-2026",
    title: "Sample: ASES executive election 2026/2027",
    description:
      "Sample election. All sample students may vote for President and General Secretary.",
    status: "open",
    opensAt: "2026-12-01",
    closesAt: "2026-12-10",
    eligibility: "all-students",
    sampleTurnoutCast: 142,
    sampleTurnoutEligible: 480,
    rules: [
      "One vote per voter per office (sample rule).",
      "Ballots are secret: stored ballots are not joinable to voter identity (FR-6).",
      "Voting closes at the end of the window above; tallies are shown only after close, or to an admin (FR-6.5).",
      "Demo only: choosing here records no vote.",
    ],
    offices: [
      {
        id: "president",
        title: "President",
        candidates: [
          {
            id: "president-a",
            name: "Sample candidate A",
            manifesto: "Sample manifesto: clearer notice channels and weekly office hours.",
          },
          {
            id: "president-b",
            name: "Sample candidate B",
            manifesto: "Sample manifesto: more lab access and student project showcases.",
          },
        ],
      },
      {
        id: "general-secretary",
        title: "General Secretary",
        candidates: [
          {
            id: "gs-a",
            name: "Sample candidate C",
            manifesto: "Sample manifesto: published minutes after every meeting.",
          },
          {
            id: "gs-b",
            name: "Sample candidate D",
            manifesto: "Sample manifesto: a single notices calendar for every level.",
          },
        ],
      },
    ],
  },
  {
    id: "sample-200l-class-rep-2026",
    title: "Sample: 200L class representative by-election",
    description:
      "Sample: level-restricted ballot. Only sample students currently in 200L are eligible for this one.",
    status: "open",
    opensAt: "2026-12-01",
    closesAt: "2026-12-08",
    eligibility: "200L",
    sampleTurnoutCast: 37,
    sampleTurnoutEligible: 96,
    rules: [
      "Eligibility is checked when the ballot opens: an active account linked to a class-list row for 200L (sample rule).",
      "Ineligible students see a plain notice and no ballot choices (FR-6).",
      "One vote per voter for this office. Demo only: nothing is recorded here.",
    ],
    offices: [
      {
        id: "200l-rep",
        title: "200L class representative",
        candidates: [
          {
            id: "200l-rep-a",
            name: "Sample candidate E",
            manifesto: "Sample manifesto: timetable changes posted the same day they are confirmed.",
          },
          {
            id: "200l-rep-b",
            name: "Sample candidate F",
            manifesto: "Sample manifesto: a weekly question session with staff.",
          },
        ],
      },
    ],
  },
  {
    id: "sample-ases-executive-2025",
    title: "Sample: ASES executive election 2025/2026 (closed)",
    description:
      "Sample closed election. Per-office tallies are shown here only because this sample ballot has closed (FR-6.5).",
    status: "closed",
    opensAt: "2025-12-01",
    closesAt: "2025-12-08",
    eligibility: "all-students",
    sampleTurnoutCast: 391,
    sampleTurnoutEligible: 460,
    rules: [
      "Closed sample election: tallies may be shown (FR-6.5).",
      "Sample turnout: 391 of 460 eligible sample students voted.",
    ],
    offices: [
      {
        id: "2025-president",
        title: "President",
        candidates: [
          { id: "2025-president-a", name: "Sample candidate G", manifesto: "Sample manifesto.", sampleVotes: 228 },
          { id: "2025-president-b", name: "Sample candidate H", manifesto: "Sample manifesto.", sampleVotes: 163 },
        ],
      },
      {
        id: "2025-general-secretary",
        title: "General Secretary",
        candidates: [
          { id: "2025-gs-a", name: "Sample candidate I", manifesto: "Sample manifesto.", sampleVotes: 201 },
          { id: "2025-gs-b", name: "Sample candidate J", manifesto: "Sample manifesto.", sampleVotes: 190 },
        ],
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Departmental dues (SRS FR-7)                                        */
/* ------------------------------------------------------------------ */

export type DuesPaymentStatus = "owed" | "pending" | "confirmed" | "rejected";

export interface SampleDuesPayment {
  status: DuesPaymentStatus;
  /** Sample amount the demo student is recorded as having paid (confirmed/pending/rejected submissions). */
  sampleAmountPaidNaira: number;
  /** Sample reference/teller number — never a real reference. */
  sampleReference: string;
  /** Required for rejected sample payments, shown with a timestamp (FR-7). */
  sampleReason?: string;
  sampleTimestamp?: string;
}

export interface DuesItem {
  id: string;
  name: string;
  /** Departmental / ASES dues only. University and School fees never appear here (FR-7). */
  category: "ASES / departmental dues only";
  amountNaira: number;
  applicableLevels: Level[];
  deadline: string;
  paymentInstructions: string;
  samplePayment: SampleDuesPayment;
}

export const duesItems: DuesItem[] = [
  {
    id: "ases-dues-2026-2027-harmattan",
    name: "ASES dues 2026/2027 Harmattan",
    category: "ASES / departmental dues only",
    amountNaira: 5000,
    applicableLevels: ["100L", "200L", "300L", "400L", "500L"],
    deadline: "2027-01-31",
    paymentInstructions:
      "Sample instructions: pay the amount to the ASES account details your dues officer publishes, then submit the bank reference/teller number here for confirmation. Do not use this demo to pay.",
    samplePayment: {
      status: "owed",
      sampleAmountPaidNaira: 0,
      sampleReference: "",
    },
  },
  {
    id: "departmental-laboratory-levy-harmattan",
    name: "Sample: departmental laboratory levy, Harmattan",
    category: "ASES / departmental dues only",
    amountNaira: 2500,
    applicableLevels: ["100L", "200L", "300L"],
    deadline: "2026-12-20",
    paymentInstructions:
      "Sample instructions: submit the payment reference/teller number after paying the published departmental account. Evidence upload is disabled in this demo.",
    samplePayment: {
      status: "confirmed",
      sampleAmountPaidNaira: 2500,
      sampleReference: "SAMPLE-TELLER-001",
      sampleTimestamp: "2026-12-02",
    },
  },
  {
    id: "200l-class-project-levy",
    name: "Sample: 200L class project levy",
    category: "ASES / departmental dues only",
    amountNaira: 1500,
    applicableLevels: ["200L"],
    deadline: "2026-12-18",
    paymentInstructions:
      "Sample instructions: submit the reference for the class project levy. A dues officer confirms it before it counts as paid.",
    samplePayment: {
      status: "pending",
      sampleAmountPaidNaira: 1500,
      sampleReference: "SAMPLE-TELLER-002",
      sampleTimestamp: "2026-12-05",
    },
  },
  {
    id: "300l-siwes-logistics-levy",
    name: "Sample: 300L SIWES logistics levy",
    category: "ASES / departmental dues only",
    amountNaira: 3000,
    applicableLevels: ["300L"],
    deadline: "2026-12-15",
    paymentInstructions:
      "Sample instructions: submit the reference for the SIWES logistics levy. If a reference cannot be verified, the sample rejection below shows the wording a dues officer would use.",
    samplePayment: {
      status: "rejected",
      sampleAmountPaidNaira: 3000,
      sampleReference: "SAMPLE-TELLER-003",
      sampleReason:
        "Sample reason: this reference could not be verified against the bank record. Please resubmit with the correct teller number.",
      sampleTimestamp: "2026-12-06",
    },
  },
];

/* ------------------------------------------------------------------ */
/* SIWES and final-year project submissions (SRS FR-8)                 */
/* ------------------------------------------------------------------ */

export type SubmissionStatus =
  | "submitted"
  | "under-review"
  | "approved"
  | "needs-changes";

export type SubmissionType = "SIWES" | "Final-year project" | "Project showcase";

export interface SubmissionHistoryEntry {
  status: SubmissionStatus;
  date: string;
  note: string;
}

export interface ModuleSubmission {
  id: string;
  title: string;
  type: SubmissionType;
  /** Supervisor name for final-year projects, host company/organisation for SIWES. */
  supervisorOrCompany: string;
  status: SubmissionStatus;
  submittedDate: string;
  /** Reviewer feedback, shown in full for "needs changes" samples. */
  feedback?: string;
  history: SubmissionHistoryEntry[];
}

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  submitted: "Submitted",
  "under-review": "Under review",
  approved: "Approved",
  "needs-changes": "Needs changes",
};

export const submissions: ModuleSubmission[] = [
  {
    id: "siwes-sample-1",
    title: "Sample: SIWES placement report draft",
    type: "SIWES",
    supervisorOrCompany: "Sample host company",
    status: "under-review",
    submittedDate: "2026-12-01",
    history: [
      { status: "submitted", date: "2026-12-01", note: "Sample submission received." },
      { status: "under-review", date: "2026-12-03", note: "Sample: a SIWES coordinator is reviewing it." },
    ],
  },
  {
    id: "fyp-sample-1",
    title: "Sample: final-year project proposal — notice board service",
    type: "Final-year project",
    supervisorOrCompany: "Sample supervisor",
    status: "needs-changes",
    submittedDate: "2026-11-24",
    feedback:
      "Sample feedback: please add a testing plan and a clearer scope before this can be approved.",
    history: [
      { status: "submitted", date: "2026-11-24", note: "Sample proposal received." },
      { status: "under-review", date: "2026-11-27", note: "Sample: supervisor review started." },
      {
        status: "needs-changes",
        date: "2026-12-02",
        note: "Sample feedback: add a testing plan and a clearer scope.",
      },
    ],
  },
  {
    id: "showcase-sample-1",
    title: "Sample project: level timetable viewer",
    type: "Project showcase",
    supervisorOrCompany: "Sample student team A",
    status: "approved",
    submittedDate: "2026-11-10",
    history: [
      { status: "submitted", date: "2026-11-10", note: "Sample showcase submission received." },
      { status: "under-review", date: "2026-11-13", note: "Sample: admin review before public display (FR-8)." },
      { status: "approved", date: "2026-11-15", note: "Sample: approved for the public showcase." },
    ],
  },
  {
    id: "siwes-sample-2",
    title: "Sample: SIWES logbook (first month)",
    type: "SIWES",
    supervisorOrCompany: "Sample host organisation",
    status: "submitted",
    submittedDate: "2026-12-06",
    history: [
      { status: "submitted", date: "2026-12-06", note: "Sample logbook received; review has not started." },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Events (SRS FR-8.3) — extends the sample events in sample-data.ts    */
/* ------------------------------------------------------------------ */

export interface PortalEvent extends DeptEvent {
  /** Sample category label shown on the card, not colour alone. */
  category: string;
}

export const portalEvents: PortalEvent[] = [
  ...sampleEvents.map((event, index) => {
    const categories = ["Hackathon", "Demo day"];
    return { ...event, category: categories[index] ?? "Department event" };
  }),
  {
    id: "e3",
    title: "Sample: industry talk — building reliable student tools",
    date: "2027-01-14",
    venue: "Sample hall",
    description:
      "Sample event. A visiting engineer talks through how the department's own tools are built and maintained.",
    category: "Seminar",
  },
  {
    id: "e4",
    title: "Sample: SIWES briefing for 300L students",
    date: "2027-01-21",
    venue: "Sample lab block",
    description:
      "Sample event. Placement letters, logbooks and reporting expectations for the SIWES exercise.",
    category: "Briefing",
  },
];
