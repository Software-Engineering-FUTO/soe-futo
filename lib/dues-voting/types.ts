/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Dues + e-voting contracts (build plan Phase 7 / FR-7 and Phase 8 /
 * FR-6). Migrations 0007_dues.sql and 0008_elections.sql.
 *
 * Provenance: `source: "database"` is the only source. Like the portal
 * there is NO demo/sample fallback in this layer (factory.ts fails
 * closed); the UI may show clearly-labelled sample previews when the
 * API answers 503, but no value here is ever fabricated.
 *
 * Money: integer kobo everywhere (`*Kobo`). Balances are owed minus
 * CONFIRMED payments only; pending/rejected never reduce a balance.
 *
 * Ballot secrecy: participation (who voted, per office) and ballots
 * (what was chosen) are separate records with no link between them.
 * Ballot DTOs below never carry a voter id, and tally DTOs are
 * aggregate counts only. See 0008_elections.sql for the known
 * timing-correlation limit.
 *
 * Role/level always come from the verified principal plus the stored
 * user record (linked students row) — never from client fields. HTTP
 * inputs carrying `role`, `level`, `status`, or actor ids are
 * rejected as unknown fields.
 */

import type { AuditEvent } from "../security/audit.ts";
import type { Principal } from "../security/roles.ts";
import type { Level } from "../public-data/types.ts";

export type { Level, Principal };

export const LEVELS: readonly Level[] = ["100L", "200L", "300L", "400L", "500L"];

export function isLevel(value: unknown): value is Level {
  return typeof value === "string" && (LEVELS as readonly string[]).includes(value);
}

/* ------------------------------------------------------------------ */
/* Shared user summary (same shape as portal-data)                     */
/* ------------------------------------------------------------------ */

export interface ModuleUserSummary {
  id: string;
  email: string;
  phone: string | null;
  displayName: string;
  /** Record level from the linked students row; null when invalid. */
  level: Level | null;
  role: Principal["role"];
  status: string;
}

/* ------------------------------------------------------------------ */
/* Dues (Phase 7 / FR-7)                                               */
/* ------------------------------------------------------------------ */

export interface DuesItem {
  id: string;
  name: string;
  description: string;
  amountKobo: number;
  applicableLevels: Level[];
  /** ISO timestamp (UTC); display in Africa/Lagos. */
  deadline: string;
  paymentInstructions: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DuesItemInput {
  name: string;
  description?: string;
  amountKobo: number;
  applicableLevels: Level[];
  deadline: string;
  paymentInstructions?: string;
  isActive?: boolean;
}

export type DuesItemPatch = Partial<DuesItemInput>;

export type DuesPaymentStatus = "pending" | "confirmed" | "rejected";

/** Client-safe payment view. Evidence bucket/key never leave the server. */
export interface DuesPayment {
  id: string;
  duesItemId: string;
  itemName: string;
  payerId: string;
  payerName: string;
  payerLevel: Level | null;
  amountKobo: number;
  reference: string;
  note: string;
  hasEvidence: boolean;
  status: DuesPaymentStatus;
  submittedAt: string;
  decidedAt: string | null;
  rejectionReason: string | null;
}

/** Internal record: evidence storage metadata stays server-side. */
export interface DuesPaymentRecord extends DuesPayment {
  evidenceBucket: string | null;
  evidenceObjectKey: string | null;
  evidenceContentType: string | null;
  evidenceSizeBytes: number | null;
  evidenceChecksum: string | null;
  decidedBy: string | null;
}

export interface EvidenceInput {
  bucket: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  checksum?: string | null;
}

export interface DuesPaymentInput {
  duesItemId: string;
  amountKobo: number;
  reference: string;
  note?: string;
  evidence?: EvidenceInput | null;
}

/** Per-item student view: owed / confirmed-paid / balance / status. */
export interface DuesItemBalance {
  item: DuesItem;
  owedKobo: number;
  confirmedPaidKobo: number;
  pendingKobo: number;
  /** owed - confirmed only. Pending/rejected stay in the balance. */
  balanceKobo: number;
  status: "owed" | "pending" | "partially_paid" | "paid" | "rejected";
  overdue: boolean;
  payments: DuesPayment[];
}

export interface DuesSummary {
  source: "database";
  level: Level;
  totalOwedKobo: number;
  totalConfirmedPaidKobo: number;
  totalPendingKobo: number;
  totalBalanceKobo: number;
  items: DuesItemBalance[];
}

export interface DuesReceipt {
  id: string;
  paymentId: string;
  duesItemId: string;
  itemName: string;
  payerId: string;
  payerName: string;
  payerLevel: Level | null;
  receiptNumber: string;
  amountKobo: number;
  reference: string;
  confirmedByName: string | null;
  issuedAt: string;
}

export interface ReconciliationLevelTotal {
  level: Level;
  students: number;
  owedKobo: number;
  confirmedPaidKobo: number;
  pendingKobo: number;
  outstandingKobo: number;
}

export interface OutstandingRow {
  userId: string;
  displayName: string;
  level: Level;
  duesItemId: string;
  itemName: string;
  owedKobo: number;
  confirmedPaidKobo: number;
  pendingKobo: number;
  balanceKobo: number;
  deadline: string;
}

export interface DuesReconciliation {
  source: "database";
  generatedAt: string;
  levels: ReconciliationLevelTotal[];
  outstanding: OutstandingRow[];
}

/* ------------------------------------------------------------------ */
/* Elections (Phase 8 / FR-6)                                          */
/* ------------------------------------------------------------------ */

export type ElectionStatus = "draft" | "published" | "voided";
export type ElectionWindowState = "scheduled" | "open" | "closed";

export interface ElectionCandidate {
  id: string;
  officeId: string;
  name: string;
  manifesto: string;
  sortOrder: number;
  withdrawn: boolean;
}

export interface ElectionOffice {
  id: string;
  electionId: string;
  title: string;
  /** Null = all students may vote for this office. */
  eligibilityLevel: Level | null;
  sortOrder: number;
  candidates: ElectionCandidate[];
  /** Viewer-scoped: eligible by record level + role. */
  viewerEligible: boolean;
  /** Viewer-scoped: participation exists for this office. */
  viewerHasVoted: boolean;
  /** Participation count for this office (turnout, not a tally). */
  turnoutCast: number;
}

export interface CandidateTally {
  candidateId: string;
  candidateName: string;
  officeId: string;
  officeTitle: string;
  votes: number;
}

export interface Election {
  id: string;
  title: string;
  description: string;
  rules: string;
  status: ElectionStatus;
  opensAt: string;
  closesAt: string;
  /** Derived from server time at read; never stored, never client-set. */
  windowState: ElectionWindowState;
  resultsPublishedAt: string | null;
  voidReason: string | null;
  offices: ElectionOffice[];
  /** Distinct voters who cast at least one office ballot. */
  turnoutCast: number;
  /** Registered active students eligible for at least one office. */
  turnoutEligible: number;
  /**
   * Per-office tallies, or null while hidden: visible only after the
   * window closes, after results are published, or to an admin.
   */
  tallies: CandidateTally[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface ElectionCandidateInput {
  name: string;
  manifesto?: string;
}

export interface ElectionOfficeInput {
  title: string;
  eligibilityLevel?: Level | null;
  candidates: ElectionCandidateInput[];
}

export interface ElectionInput {
  title: string;
  description?: string;
  rules?: string;
  status?: "draft" | "published";
  opensAt: string;
  closesAt: string;
  offices: ElectionOfficeInput[];
}

export interface ElectionPatch {
  title?: string;
  description?: string;
  rules?: string;
  opensAt?: string;
  closesAt?: string;
}

export interface BallotChoice {
  officeId: string;
  candidateId: string;
}

export interface CastBallotInput {
  electionId: string;
  choices: BallotChoice[];
  /** Client-generated, one per distinct submission attempt; retries reuse it. */
  idempotencyKey: string;
}

export interface CastBallotResult {
  electionId: string;
  officesCast: number;
  /** True when this exact submission was already recorded (safe retry). */
  alreadyRecorded: boolean;
}

/** Stored election rows (repository-internal, pre viewer-scoping). */
export interface ElectionRecord {
  id: string;
  title: string;
  description: string;
  rules: string;
  status: ElectionStatus;
  opensAt: string;
  closesAt: string;
  resultsPublishedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OfficeRecord {
  id: string;
  electionId: string;
  title: string;
  eligibilityLevel: Level | null;
  sortOrder: number;
  candidates: ElectionCandidate[];
  turnoutCast: number;
}

/* ------------------------------------------------------------------ */
/* Repository (storage contract; postgres adapter + test fakes)        */
/* ------------------------------------------------------------------ */

export class ModuleConflictError extends Error {
  readonly kind:
    | "not_found"
    | "not_pending"
    | "duplicate_reference"
    | "already_voted"
    | "duplicate_submission"
    | "overpayment"
    | "not_draft"
    | "window_closed";
  constructor(kind: ModuleConflictError["kind"], message: string) {
    super(message);
    this.name = "ModuleConflictError";
    this.kind = kind;
  }
}

/**
 * Storage contract. Every mutating method takes the sanitized audit
 * event to append and must write it atomically with the state change
 * (single transaction in the Postgres adapter; all-or-nothing in
 * fakes). Conditional transitions re-check preconditions inside that
 * transaction so competing writers cannot both win.
 */
export interface DuesVotingRepository {
  readonly source: "database";

  getUserSummary(userId: string): Promise<ModuleUserSummary | null>;

  /* Dues */
  listDuesItems(includeInactive: boolean): Promise<DuesItem[]>;
  getDuesItem(itemId: string): Promise<DuesItem | null>;
  createDuesItem(input: {
    id: string;
    fields: Required<Omit<DuesItemInput, "isActive">> & { isActive: boolean };
    createdBy: string;
    audit: AuditEvent;
  }): Promise<DuesItem>;
  updateDuesItem(input: {
    itemId: string;
    fields: Required<Omit<DuesItemInput, "isActive">> & { isActive: boolean };
    audit: AuditEvent;
    at: Date;
  }): Promise<DuesItem>;
  listPaymentsForPayer(payerId: string): Promise<DuesPaymentRecord[]>;
  listPendingPayments(): Promise<DuesPaymentRecord[]>;
  getPaymentRecord(paymentId: string): Promise<DuesPaymentRecord | null>;
  /** Confirmed + pending totals for one payer/item (cap checks). */
  paymentTotalsFor(
    payerId: string,
    duesItemId: string,
  ): Promise<{ confirmedKobo: number; pendingKobo: number }>;
  createPayment(input: {
    id: string;
    fields: {
      duesItemId: string;
      amountKobo: number;
      reference: string;
      note: string;
      evidence: EvidenceInput | null;
    };
    payerId: string;
    audit: AuditEvent;
    at: Date;
  }): Promise<DuesPaymentRecord>;
  confirmPayment(input: {
    paymentId: string;
    actorId: string;
    at: Date;
    receiptId: string;
    receiptNumber: string;
    audit: AuditEvent;
  }): Promise<{ payment: DuesPaymentRecord; receipt: DuesReceipt }>;
  rejectPayment(input: {
    paymentId: string;
    actorId: string;
    at: Date;
    reason: string;
    audit: AuditEvent;
  }): Promise<DuesPaymentRecord>;
  getReceiptForPayment(paymentId: string): Promise<DuesReceipt | null>;
  listReceiptsForPayer(payerId: string): Promise<DuesReceipt[]>;
  reconciliation(): Promise<{
    levels: ReconciliationLevelTotal[];
    outstanding: OutstandingRow[];
  }>;

  /* Elections */
  listElectionRecords(includeDrafts: boolean): Promise<ElectionRecord[]>;
  getElectionRecord(electionId: string): Promise<ElectionRecord | null>;
  listOffices(electionId: string): Promise<OfficeRecord[]>;
  /** Office ids the voter already participated in, for one election. */
  participationOfficeIds(electionId: string, voterId: string): Promise<string[]>;
  turnout(electionId: string): Promise<{ cast: number; eligible: number }>;
  tallies(electionId: string): Promise<CandidateTally[]>;
  findSubmission(input: {
    electionId: string;
    voterId: string;
    idempotencyKeyHash: string;
  }): Promise<{ payloadHmac: string; officesCount: number } | null>;
  createElection(input: {
    id: string;
    fields: {
      title: string;
      description: string;
      rules: string;
      status: "draft" | "published";
      opensAt: string;
      closesAt: string;
    };
    offices: {
      id: string;
      title: string;
      eligibilityLevel: Level | null;
      sortOrder: number;
      candidates: { id: string; name: string; manifesto: string; sortOrder: number }[];
    }[];
    createdBy: string;
    audit: AuditEvent;
  }): Promise<ElectionRecord>;
  updateElection(input: {
    electionId: string;
    fields: {
      title: string;
      description: string;
      rules: string;
      opensAt: string;
      closesAt: string;
    };
    audit: AuditEvent;
    at: Date;
  }): Promise<ElectionRecord>;
  setElectionStatus(input: {
    electionId: string;
    status: "published" | "voided";
    actorId: string;
    at: Date;
    voidReason?: string;
    audit: AuditEvent;
  }): Promise<ElectionRecord>;
  publishResults(input: {
    electionId: string;
    actorId: string;
    at: Date;
    audit: AuditEvent;
  }): Promise<ElectionRecord>;
  addOffice(input: {
    id: string;
    electionId: string;
    title: string;
    eligibilityLevel: Level | null;
    sortOrder: number;
    candidates: { id: string; name: string; manifesto: string; sortOrder: number }[];
    audit: AuditEvent;
  }): Promise<OfficeRecord>;
  addCandidate(input: {
    id: string;
    officeId: string;
    name: string;
    manifesto: string;
    sortOrder: number;
    audit: AuditEvent;
  }): Promise<ElectionCandidate>;
  withdrawCandidate(input: {
    candidateId: string;
    at: Date;
    audit: AuditEvent;
  }): Promise<ElectionCandidate>;
  /**
   * Atomically insert participation rows + ballot rows + the
   * idempotency record + the audit event. Ballot rows carry no voter
   * reference. Throws ModuleConflictError("already_voted") when the
   * participation unique constraint fires.
   */
  castBallot(input: {
    electionId: string;
    voterId: string;
    choices: (BallotChoice & { ballotId: string })[];
    castHour: Date;
    idempotencyKeyHash: string;
    payloadHmac: string;
    audit: AuditEvent;
  }): Promise<void>;

  insertAudit(event: AuditEvent): Promise<void>;
}

/* ------------------------------------------------------------------ */
/* Service results                                                     */
/* ------------------------------------------------------------------ */

export type ModuleErrorKind =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation"
  | "storage_unavailable";

export type ModuleResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: ModuleErrorKind;
      message: string;
      fields?: Record<string, string>;
    };

export interface DuesVotingServiceDeps {
  repository: DuesVotingRepository;
  /**
   * Server secret for the ballot payload HMAC (domain-separated in
   * the service). Casting fails closed without it: an unkeyed hash of
   * a small candidate space would disclose choices to a DB reader.
   */
  ballotHmacSecret?: string | null;
  auditSink?: import("../security/audit.ts").AuditSink;
  now?: () => Date;
  newId?: () => string;
}

export interface DuesVotingService {
  /* Dues */
  getDuesSummary(principal: Principal | null): Promise<ModuleResult<DuesSummary>>;
  listDuesItems(principal: Principal | null): Promise<ModuleResult<DuesItem[]>>;
  createDuesItem(
    principal: Principal | null,
    input: DuesItemInput,
  ): Promise<ModuleResult<DuesItem>>;
  updateDuesItem(
    principal: Principal | null,
    itemId: string,
    patch: DuesItemPatch,
  ): Promise<ModuleResult<DuesItem>>;
  submitPayment(
    principal: Principal | null,
    input: DuesPaymentInput,
  ): Promise<ModuleResult<DuesPayment>>;
  listPendingPayments(
    principal: Principal | null,
  ): Promise<ModuleResult<DuesPayment[]>>;
  confirmPayment(
    principal: Principal | null,
    paymentId: string,
  ): Promise<ModuleResult<{ payment: DuesPayment; receipt: DuesReceipt }>>;
  rejectPayment(
    principal: Principal | null,
    paymentId: string,
    reason: string,
  ): Promise<ModuleResult<DuesPayment>>;
  getReceipt(
    principal: Principal | null,
    paymentId: string,
  ): Promise<ModuleResult<DuesReceipt>>;
  listMyReceipts(principal: Principal | null): Promise<ModuleResult<DuesReceipt[]>>;
  getReconciliation(
    principal: Principal | null,
  ): Promise<ModuleResult<DuesReconciliation>>;
  exportReconciliationCsv(
    principal: Principal | null,
  ): Promise<ModuleResult<{ filename: string; csv: string }>>;

  /* Elections */
  listElections(principal: Principal | null): Promise<ModuleResult<Election[]>>;
  getElection(
    principal: Principal | null,
    electionId: string,
  ): Promise<ModuleResult<Election>>;
  createElection(
    principal: Principal | null,
    input: ElectionInput,
  ): Promise<ModuleResult<Election>>;
  updateElection(
    principal: Principal | null,
    electionId: string,
    patch: ElectionPatch,
  ): Promise<ModuleResult<Election>>;
  publishElection(
    principal: Principal | null,
    electionId: string,
  ): Promise<ModuleResult<Election>>;
  voidElection(
    principal: Principal | null,
    electionId: string,
    reason: string,
  ): Promise<ModuleResult<Election>>;
  publishResults(
    principal: Principal | null,
    electionId: string,
  ): Promise<ModuleResult<Election>>;
  addOffice(
    principal: Principal | null,
    electionId: string,
    input: ElectionOfficeInput,
  ): Promise<ModuleResult<Election>>;
  addCandidate(
    principal: Principal | null,
    electionId: string,
    officeId: string,
    input: ElectionCandidateInput,
  ): Promise<ModuleResult<Election>>;
  withdrawCandidate(
    principal: Principal | null,
    electionId: string,
    candidateId: string,
  ): Promise<ModuleResult<Election>>;
  castBallot(
    principal: Principal | null,
    input: CastBallotInput,
  ): Promise<ModuleResult<CastBallotResult>>;
  exportResultsCsv(
    principal: Principal | null,
    electionId: string,
  ): Promise<ModuleResult<{ filename: string; csv: string }>>;
}

/* ------------------------------------------------------------------ */
/* Money formatting (integer kobo; client-safe pure helpers)           */
/* ------------------------------------------------------------------ */

/** Format integer kobo as naira, e.g. 500000 -> "₦5,000", 150050 -> "₦1,500.50". */
export function formatKobo(amountKobo: number): string {
  const sign = amountKobo < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(amountKobo));
  const naira = Math.floor(abs / 100);
  const kobo = abs % 100;
  const grouped = naira.toLocaleString("en-NG");
  return kobo === 0
    ? `${sign}₦${grouped}`
    : `${sign}₦${grouped}.${String(kobo).padStart(2, "0")}`;
}

/** Parse a naira amount typed by a human into integer kobo, or null. */
export function parseNairaToKobo(raw: string): number | null {
  const cleaned = raw.trim().replace(/^₦/, "").replaceAll(",", "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const kobo = Number(whole) * 100 + Number(frac.padEnd(2, "0") || "0");
  return Number.isSafeInteger(kobo) && kobo > 0 ? kobo : null;
}
