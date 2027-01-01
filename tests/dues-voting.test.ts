/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 7/8 dues + e-voting tests. In-memory fake repository only:
 * no database, no storage provider, no real student data — every
 * name, id, and email below is an obviously fake fixture.
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { AuditEvent } from "../lib/security/audit.ts";
import type { Principal } from "../lib/security/roles.ts";
import {
  duesVotingServiceStatus,
  getDuesVotingService,
} from "../lib/dues-voting/factory.ts";
import {
  createDuesVotingService,
  csvCell,
  duesBalanceKobo,
  electionWindowState,
  formatKobo,
  isEligibleForOffice,
  parseNairaToKobo,
  truncateToHour,
} from "../lib/dues-voting/service.ts";
import {
  ModuleConflictError,
  type CandidateTally,
  type DuesItem,
  type DuesPaymentRecord,
  type DuesReceipt,
  type DuesVotingRepository,
  type ElectionCandidate,
  type ElectionRecord,
  type Level,
  type ModuleUserSummary,
  type OfficeRecord,
} from "../lib/dues-voting/types.ts";

function uid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

const SECRET = "test-ballot-secret-that-is-long-enough-123456";

/* ------------------------------------------------------------------ */
/* Fake repository                                                     */
/* ------------------------------------------------------------------ */

interface BallotRow {
  id: string;
  electionId: string;
  officeId: string;
  candidateId: string;
  castHour: string;
}

class FakeRepository implements DuesVotingRepository {
  readonly source = "database" as const;
  users: ModuleUserSummary[] = [];
  items: DuesItem[] = [];
  payments: DuesPaymentRecord[] = [];
  receipts: DuesReceipt[] = [];
  elections: ElectionRecord[] = [];
  offices: OfficeRecord[] = [];
  participation: { electionId: string; officeId: string; voterId: string }[] = [];
  ballots: BallotRow[] = [];
  submissions: {
    electionId: string;
    voterId: string;
    idempotencyKeyHash: string;
    payloadHmac: string;
    officesCount: number;
  }[] = [];
  audit: AuditEvent[] = [];

  async getUserSummary(userId: string) {
    return this.users.find((u) => u.id === userId) ?? null;
  }
  async listDuesItems(includeInactive: boolean) {
    return this.items.filter((i) => includeInactive || i.isActive);
  }
  async getDuesItem(itemId: string) {
    return this.items.find((i) => i.id === itemId) ?? null;
  }
  async createDuesItem(input: Parameters<DuesVotingRepository["createDuesItem"]>[0]) {
    const item: DuesItem = {
      id: input.id,
      ...input.fields,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
    };
    this.items.push(item);
    this.audit.push(input.audit);
    return item;
  }
  async updateDuesItem(input: Parameters<DuesVotingRepository["updateDuesItem"]>[0]) {
    const item = this.items.find((i) => i.id === input.itemId);
    if (!item) throw new ModuleConflictError("not_found", "missing");
    Object.assign(item, input.fields, { updatedAt: input.at.toISOString() });
    this.audit.push(input.audit);
    return item;
  }
  async listPaymentsForPayer(payerId: string) {
    return this.payments.filter((p) => p.payerId === payerId);
  }
  async listPendingPayments() {
    return this.payments.filter((p) => p.status === "pending");
  }
  async getPaymentRecord(paymentId: string) {
    return this.payments.find((p) => p.id === paymentId) ?? null;
  }
  async paymentTotalsFor(payerId: string, duesItemId: string) {
    const own = this.payments.filter(
      (p) => p.payerId === payerId && p.duesItemId === duesItemId,
    );
    return {
      confirmedKobo: own
        .filter((p) => p.status === "confirmed")
        .reduce((s, p) => s + p.amountKobo, 0),
      pendingKobo: own
        .filter((p) => p.status === "pending")
        .reduce((s, p) => s + p.amountKobo, 0),
    };
  }
  async createPayment(input: Parameters<DuesVotingRepository["createPayment"]>[0]) {
    const item = this.items.find((i) => i.id === input.fields.duesItemId);
    const payer = this.users.find((u) => u.id === input.payerId);
    if (!item || !payer) throw new ModuleConflictError("not_found", "missing");
    const duplicate = this.payments.some(
      (p) =>
        p.duesItemId === item.id &&
        p.status !== "rejected" &&
        p.reference.trim().toLowerCase() === input.fields.reference.trim().toLowerCase(),
    );
    if (duplicate) throw new ModuleConflictError("duplicate_reference", "dup");
    const record: DuesPaymentRecord = {
      id: input.id,
      duesItemId: item.id,
      itemName: item.name,
      payerId: payer.id,
      payerName: payer.displayName,
      payerLevel: payer.level,
      amountKobo: input.fields.amountKobo,
      reference: input.fields.reference,
      note: input.fields.note,
      hasEvidence: input.fields.evidence !== null,
      status: "pending",
      submittedAt: input.at.toISOString(),
      decidedAt: null,
      rejectionReason: null,
      evidenceBucket: input.fields.evidence?.bucket ?? null,
      evidenceObjectKey: input.fields.evidence?.objectKey ?? null,
      evidenceContentType: input.fields.evidence?.contentType ?? null,
      evidenceSizeBytes: input.fields.evidence?.sizeBytes ?? null,
      evidenceChecksum: input.fields.evidence?.checksum ?? null,
      decidedBy: null,
    };
    this.payments.push(record);
    this.audit.push(input.audit);
    return record;
  }
  async confirmPayment(input: Parameters<DuesVotingRepository["confirmPayment"]>[0]) {
    const payment = this.payments.find((p) => p.id === input.paymentId);
    if (!payment) throw new ModuleConflictError("not_found", "missing");
    if (payment.status !== "pending" || payment.payerId === input.actorId) {
      throw new ModuleConflictError("not_pending", "not pending");
    }
    payment.status = "confirmed";
    payment.decidedBy = input.actorId;
    payment.decidedAt = input.at.toISOString();
    const confirmer = this.users.find((u) => u.id === input.actorId);
    const receipt: DuesReceipt = {
      id: input.receiptId,
      paymentId: payment.id,
      duesItemId: payment.duesItemId,
      itemName: payment.itemName,
      payerId: payment.payerId,
      payerName: payment.payerName,
      payerLevel: payment.payerLevel,
      receiptNumber: input.receiptNumber,
      amountKobo: payment.amountKobo,
      reference: payment.reference,
      confirmedByName: confirmer?.displayName ?? null,
      issuedAt: input.at.toISOString(),
    };
    this.receipts.push(receipt);
    this.audit.push(input.audit);
    return { payment, receipt };
  }
  async rejectPayment(input: Parameters<DuesVotingRepository["rejectPayment"]>[0]) {
    const payment = this.payments.find((p) => p.id === input.paymentId);
    if (!payment) throw new ModuleConflictError("not_found", "missing");
    if (payment.status !== "pending" || payment.payerId === input.actorId) {
      throw new ModuleConflictError("not_pending", "not pending");
    }
    payment.status = "rejected";
    payment.decidedBy = input.actorId;
    payment.decidedAt = input.at.toISOString();
    payment.rejectionReason = input.reason;
    this.audit.push(input.audit);
    return payment;
  }
  async getReceiptForPayment(paymentId: string) {
    return this.receipts.find((r) => r.paymentId === paymentId) ?? null;
  }
  async listReceiptsForPayer(payerId: string) {
    return this.receipts.filter((r) => r.payerId === payerId);
  }
  async reconciliation() {
    const payers = this.users.filter(
      (u) =>
        u.status === "active" &&
        ["student", "class_rep", "dues_officer"].includes(u.role) &&
        u.level,
    );
    const levels = [...new Set(payers.map((u) => u.level as Level))].sort();
    const levelTotals = levels.map((level) => {
      const inLevel = payers.filter((u) => u.level === level);
      const owed = inLevel.reduce(
        (sum, user) =>
          sum +
          this.items
            .filter((i) => i.isActive && i.applicableLevels.includes(level))
            .reduce((s, i) => s + i.amountKobo, 0),
        0,
      );
      const confirmed = this.payments
        .filter((p) => p.payerLevel === level && p.status === "confirmed")
        .reduce((s, p) => s + p.amountKobo, 0);
      const pending = this.payments
        .filter((p) => p.payerLevel === level && p.status === "pending")
        .reduce((s, p) => s + p.amountKobo, 0);
      return {
        level,
        students: inLevel.length,
        owedKobo: owed,
        confirmedPaidKobo: confirmed,
        pendingKobo: pending,
        outstandingKobo: Math.max(0, owed - confirmed),
      };
    });
    const outstanding = payers.flatMap((user) =>
      this.items
        .filter((i) => i.isActive && i.applicableLevels.includes(user.level as Level))
        .map((item) => {
          const own = this.payments.filter(
            (p) => p.payerId === user.id && p.duesItemId === item.id,
          );
          const confirmed = own
            .filter((p) => p.status === "confirmed")
            .reduce((s, p) => s + p.amountKobo, 0);
          const pending = own
            .filter((p) => p.status === "pending")
            .reduce((s, p) => s + p.amountKobo, 0);
          return {
            userId: user.id,
            displayName: user.displayName,
            level: user.level as Level,
            duesItemId: item.id,
            itemName: item.name,
            owedKobo: item.amountKobo,
            confirmedPaidKobo: confirmed,
            pendingKobo: pending,
            balanceKobo: Math.max(0, item.amountKobo - confirmed),
            deadline: item.deadline,
          };
        })
        .filter((row) => row.balanceKobo > 0),
    );
    return { levels: levelTotals, outstanding };
  }

  async listElectionRecords(includeDrafts: boolean) {
    return this.elections.filter((e) => includeDrafts || e.status !== "draft");
  }
  async getElectionRecord(electionId: string) {
    return this.elections.find((e) => e.id === electionId) ?? null;
  }
  async listOffices(electionId: string) {
    return this.offices
      .filter((o) => o.electionId === electionId)
      .map((office) => ({
        ...office,
        turnoutCast: this.participation.filter((p) => p.officeId === office.id).length,
      }));
  }
  async participationOfficeIds(electionId: string, voterId: string) {
    return this.participation
      .filter((p) => p.electionId === electionId && p.voterId === voterId)
      .map((p) => p.officeId);
  }
  async turnout(electionId: string) {
    const cast = new Set(
      this.participation.filter((p) => p.electionId === electionId).map((p) => p.voterId),
    ).size;
    const offices = this.offices.filter((o) => o.electionId === electionId);
    const eligible = this.users.filter(
      (u) =>
        u.status === "active" &&
        (u.role === "student" || u.role === "class_rep") &&
        u.level &&
        offices.some(
          (o) => o.eligibilityLevel === null || o.eligibilityLevel === u.level,
        ),
    ).length;
    return { cast, eligible };
  }
  async tallies(electionId: string): Promise<CandidateTally[]> {
    return this.offices
      .filter((o) => o.electionId === electionId)
      .flatMap((office) =>
        office.candidates.map((candidate) => ({
          candidateId: candidate.id,
          candidateName: candidate.name,
          officeId: office.id,
          officeTitle: office.title,
          votes: this.ballots.filter(
            (b) => b.electionId === electionId && b.candidateId === candidate.id,
          ).length,
        })),
      );
  }
  async findSubmission(input: {
    electionId: string;
    voterId: string;
    idempotencyKeyHash: string;
  }) {
    const found = this.submissions.find(
      (s) =>
        s.electionId === input.electionId &&
        s.voterId === input.voterId &&
        s.idempotencyKeyHash === input.idempotencyKeyHash,
    );
    return found
      ? { payloadHmac: found.payloadHmac, officesCount: found.officesCount }
      : null;
  }
  async createElection(input: Parameters<DuesVotingRepository["createElection"]>[0]) {
    const record: ElectionRecord = {
      id: input.id,
      ...input.fields,
      resultsPublishedAt: null,
      voidReason: null,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
    };
    this.elections.push(record);
    for (const office of input.offices) {
      this.offices.push({
        id: office.id,
        electionId: input.id,
        title: office.title,
        eligibilityLevel: office.eligibilityLevel,
        sortOrder: office.sortOrder,
        candidates: office.candidates.map((c) => ({
          id: c.id,
          officeId: office.id,
          name: c.name,
          manifesto: c.manifesto,
          sortOrder: c.sortOrder,
          withdrawn: false,
        })),
        turnoutCast: 0,
      });
    }
    this.audit.push(input.audit);
    return record;
  }
  async updateElection(input: Parameters<DuesVotingRepository["updateElection"]>[0]) {
    const record = this.elections.find((e) => e.id === input.electionId);
    if (!record) throw new ModuleConflictError("not_found", "missing");
    Object.assign(record, input.fields, { updatedAt: input.at.toISOString() });
    this.audit.push(input.audit);
    return record;
  }
  async setElectionStatus(
    input: Parameters<DuesVotingRepository["setElectionStatus"]>[0],
  ) {
    const record = this.elections.find((e) => e.id === input.electionId);
    if (!record) throw new ModuleConflictError("not_found", "missing");
    record.status = input.status;
    if (input.status === "voided") record.voidReason = input.voidReason ?? null;
    record.updatedAt = input.at.toISOString();
    this.audit.push(input.audit);
    return record;
  }
  async publishResults(input: Parameters<DuesVotingRepository["publishResults"]>[0]) {
    const record = this.elections.find((e) => e.id === input.electionId);
    if (!record) throw new ModuleConflictError("not_found", "missing");
    record.resultsPublishedAt = input.at.toISOString();
    this.audit.push(input.audit);
    return record;
  }
  async addOffice(input: Parameters<DuesVotingRepository["addOffice"]>[0]) {
    const office: OfficeRecord = {
      id: input.id,
      electionId: input.electionId,
      title: input.title,
      eligibilityLevel: input.eligibilityLevel,
      sortOrder: input.sortOrder,
      candidates: input.candidates.map((c) => ({
        id: c.id,
        officeId: input.id,
        name: c.name,
        manifesto: c.manifesto,
        sortOrder: c.sortOrder,
        withdrawn: false,
      })),
      turnoutCast: 0,
    };
    this.offices.push(office);
    this.audit.push(input.audit);
    return office;
  }
  async addCandidate(input: Parameters<DuesVotingRepository["addCandidate"]>[0]) {
    const office = this.offices.find((o) => o.id === input.officeId);
    if (!office) throw new ModuleConflictError("not_found", "missing");
    const candidate: ElectionCandidate = {
      id: input.id,
      officeId: input.officeId,
      name: input.name,
      manifesto: input.manifesto,
      sortOrder: input.sortOrder,
      withdrawn: false,
    };
    office.candidates.push(candidate);
    this.audit.push(input.audit);
    return candidate;
  }
  async withdrawCandidate(
    input: Parameters<DuesVotingRepository["withdrawCandidate"]>[0],
  ) {
    for (const office of this.offices) {
      const candidate = office.candidates.find((c) => c.id === input.candidateId);
      if (candidate) {
        candidate.withdrawn = true;
        this.audit.push(input.audit);
        return candidate;
      }
    }
    throw new ModuleConflictError("not_found", "missing");
  }
  async castBallot(input: Parameters<DuesVotingRepository["castBallot"]>[0]) {
    if (
      this.submissions.some(
        (s) =>
          s.electionId === input.electionId &&
          s.voterId === input.voterId &&
          s.idempotencyKeyHash === input.idempotencyKeyHash,
      )
    ) {
      throw new ModuleConflictError("duplicate_submission", "dup");
    }
    for (const choice of input.choices) {
      if (
        this.participation.some(
          (p) =>
            p.electionId === input.electionId &&
            p.voterId === input.voterId &&
            p.officeId === choice.officeId,
        )
      ) {
        throw new ModuleConflictError("already_voted", "already");
      }
    }
    // All-or-nothing like the Postgres transaction.
    this.submissions.push({
      electionId: input.electionId,
      voterId: input.voterId,
      idempotencyKeyHash: input.idempotencyKeyHash,
      payloadHmac: input.payloadHmac,
      officesCount: input.choices.length,
    });
    for (const choice of input.choices) {
      this.participation.push({
        electionId: input.electionId,
        officeId: choice.officeId,
        voterId: input.voterId,
      });
      this.ballots.push({
        id: choice.ballotId,
        electionId: input.electionId,
        officeId: choice.officeId,
        candidateId: choice.candidateId,
        castHour: input.castHour.toISOString(),
      });
    }
    this.audit.push(input.audit);
  }
  async insertAudit(event: AuditEvent) {
    this.audit.push(event);
  }
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

let clock = new Date("2027-01-04T09:00:00.000Z");
let idCounter = 1000;

function setup() {
  clock = new Date("2027-01-04T09:00:00.000Z");
  idCounter = 1000;
  const repo = new FakeRepository();
  const mkUser = (
    n: number,
    role: ModuleUserSummary["role"],
    level: Level | null,
    name: string,
  ): ModuleUserSummary => ({
    id: uid(n),
    email: `fake${n}@example.com`,
    phone: null,
    displayName: name,
    level,
    role,
    status: "active",
  });
  repo.users = [
    mkUser(1, "admin", "400L", "Fake Admin"),
    mkUser(2, "dues_officer", "300L", "Fake Dues Officer"),
    mkUser(3, "student", "200L", "Fake Student Two"),
    mkUser(4, "student", "200L", "Fake Student Four"),
    mkUser(5, "student", "300L", "Fake Student Five"),
    mkUser(6, "lecturer", "400L", "Fake Lecturer"),
    mkUser(7, "class_rep", "200L", "Fake Class Rep"),
  ];
  const service = createDuesVotingService({
    repository: repo,
    ballotHmacSecret: SECRET,
    now: () => new Date(clock),
    newId: () => uid(++idCounter),
  });
  const principal = (n: number): Principal => {
    const user = repo.users.find((u) => u.id === uid(n))!;
    return {
      id: user.id,
      role: user.role,
      status: "active",
      level: user.level ?? undefined,
    };
  };
  return { repo, service, principal };
}

async function makeItem(
  ctx: ReturnType<typeof setup>,
  overrides: Partial<Parameters<typeof ctx.service.createDuesItem>[1]> = {},
) {
  const result = await ctx.service.createDuesItem(ctx.principal(1), {
    name: "ASES dues 2026/2027 Harmattan",
    amountKobo: 500_000,
    applicableLevels: ["200L", "300L"],
    deadline: "2027-01-31T23:59:00.000Z",
    paymentInstructions: "Pay the published ASES account.",
    ...overrides,
  });
  assert.equal(result.ok, true);
  return result.ok ? result.value : (null as never);
}

async function makeElection(
  ctx: ReturnType<typeof setup>,
  overrides: Record<string, unknown> = {},
) {
  const result = await ctx.service.createElection(ctx.principal(1), {
    title: "Fake ASES executive election",
    rules: "One vote per voter per office.",
    status: "published",
    opensAt: "2027-01-04T08:00:00.000Z",
    closesAt: "2027-01-04T18:00:00.000Z",
    offices: [
      {
        title: "President",
        eligibilityLevel: null,
        candidates: [
          { name: "Fake Candidate A", manifesto: "A" },
          { name: "Fake Candidate B", manifesto: "B" },
        ],
      },
      {
        title: "200L class representative",
        eligibilityLevel: "200L",
        candidates: [
          { name: "Fake Candidate C", manifesto: "C" },
          { name: "Fake Candidate D", manifesto: "D" },
        ],
      },
    ],
    ...overrides,
  } as never);
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  return result.ok ? result.value : (null as never);
}

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

test("kobo formatting and naira parsing are integer-exact", () => {
  assert.equal(formatKobo(500_000), "₦5,000");
  assert.equal(formatKobo(150_050), "₦1,500.50");
  assert.equal(formatKobo(1), "₦0.01");
  assert.equal(parseNairaToKobo("5,000"), 500_000);
  assert.equal(parseNairaToKobo("₦1,500.50"), 150_050);
  assert.equal(parseNairaToKobo("0"), null);
  assert.equal(parseNairaToKobo("10.999"), null);
  assert.equal(parseNairaToKobo("-5"), null);
});

test("balance counts confirmed payments only", () => {
  const totals = duesBalanceKobo(500_000, [
    { status: "confirmed", amountKobo: 200_000 },
    { status: "pending", amountKobo: 300_000 },
    { status: "rejected", amountKobo: 100_000 },
  ]);
  assert.deepEqual(totals, {
    confirmedPaidKobo: 200_000,
    pendingKobo: 300_000,
    balanceKobo: 300_000,
  });
});

test("election window is [opens, closes) on server time", () => {
  const opens = "2027-01-04T08:00:00.000Z";
  const closes = "2027-01-04T18:00:00.000Z";
  assert.equal(electionWindowState(opens, closes, new Date("2027-01-04T07:59:59Z")), "scheduled");
  assert.equal(electionWindowState(opens, closes, new Date(opens)), "open");
  assert.equal(electionWindowState(opens, closes, new Date("2027-01-04T17:59:59Z")), "open");
  assert.equal(electionWindowState(opens, closes, new Date(closes)), "closed");
});

test("office eligibility needs a student role and matching level", () => {
  assert.equal(isEligibleForOffice("student", "200L", null), true);
  assert.equal(isEligibleForOffice("student", "300L", "200L"), false);
  assert.equal(isEligibleForOffice("class_rep", "200L", "200L"), true);
  assert.equal(isEligibleForOffice("lecturer", "200L", null), false);
  assert.equal(isEligibleForOffice("admin", "200L", null), false);
  assert.equal(isEligibleForOffice("student", null, null), false);
});

test("csv cells guard formula injection and quoting", () => {
  assert.equal(csvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(csvCell("+234"), "'+234");
  assert.equal(csvCell('Fake "Name", Jr'), '"Fake ""Name"", Jr"');
  assert.equal(csvCell(500_000), "500000");
});

test("hour truncation coarsens ballot timestamps", () => {
  assert.equal(
    truncateToHour(new Date("2027-01-04T09:47:31.123Z")).toISOString(),
    "2027-01-04T09:00:00.000Z",
  );
});

/* ------------------------------------------------------------------ */
/* Dues service                                                        */
/* ------------------------------------------------------------------ */

test("dues: only admin creates items; validation is integer kobo", async () => {
  const ctx = setup();
  const denied = await ctx.service.createDuesItem(ctx.principal(3), {
    name: "Nope",
    amountKobo: 100,
    applicableLevels: ["200L"],
    deadline: "2027-01-31T00:00:00.000Z",
  });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error, "forbidden");

  const fractional = await ctx.service.createDuesItem(ctx.principal(1), {
    name: "Nope",
    amountKobo: 100.5,
    applicableLevels: ["200L"],
    deadline: "2027-01-31T00:00:00.000Z",
  });
  assert.equal(fractional.ok, false);
  if (!fractional.ok) assert.equal(fractional.error, "validation");
});

test("dues: pending does not reduce balance; confirm does and issues receipt", async () => {
  const ctx = setup();
  const item = await makeItem(ctx);
  const submitted = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: item.id,
    amountKobo: 200_000,
    reference: "FAKE-TELLER-001",
  });
  assert.equal(submitted.ok, true);

  let summary = await ctx.service.getDuesSummary(ctx.principal(3));
  assert.equal(summary.ok, true);
  if (summary.ok) {
    assert.equal(summary.value.totalBalanceKobo, 500_000);
    assert.equal(summary.value.totalPendingKobo, 200_000);
    assert.equal(summary.value.items[0].status, "pending");
  }

  const paymentId = submitted.ok ? submitted.value.id : "";
  const confirmed = await ctx.service.confirmPayment(ctx.principal(2), paymentId);
  assert.equal(confirmed.ok, true);
  if (confirmed.ok) {
    assert.match(confirmed.value.receipt.receiptNumber, /^ASES-2027-/);
    assert.equal(confirmed.value.receipt.amountKobo, 200_000);
    // Evidence storage fields never leak in payment DTOs.
    assert.equal("evidenceObjectKey" in confirmed.value.payment, false);
  }

  summary = await ctx.service.getDuesSummary(ctx.principal(3));
  assert.equal(summary.ok, true);
  if (summary.ok) {
    assert.equal(summary.value.totalConfirmedPaidKobo, 200_000);
    assert.equal(summary.value.totalBalanceKobo, 300_000);
    assert.equal(summary.value.items[0].status, "partially_paid");
  }
  assert.ok(ctx.repo.audit.some((e) => e.action === "dues.payment_confirmed"));
});

test("dues: no self-confirm, students cannot confirm, double-decide conflicts", async () => {
  const ctx = setup();
  const item = await makeItem(ctx);
  // Dues officer pays own dues (300L is applicable), then tries to confirm.
  const own = await ctx.service.submitPayment(ctx.principal(2), {
    duesItemId: item.id,
    amountKobo: 500_000,
    reference: "FAKE-TELLER-OWN",
  });
  assert.equal(own.ok, true);
  const selfConfirm = await ctx.service.confirmPayment(
    ctx.principal(2),
    own.ok ? own.value.id : "",
  );
  assert.equal(selfConfirm.ok, false);
  if (!selfConfirm.ok) assert.equal(selfConfirm.error, "forbidden");

  const studentConfirm = await ctx.service.confirmPayment(
    ctx.principal(3),
    own.ok ? own.value.id : "",
  );
  assert.equal(studentConfirm.ok, false);

  const adminConfirm = await ctx.service.confirmPayment(
    ctx.principal(1),
    own.ok ? own.value.id : "",
  );
  assert.equal(adminConfirm.ok, true);
  const again = await ctx.service.confirmPayment(
    ctx.principal(1),
    own.ok ? own.value.id : "",
  );
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.error, "conflict");
});

test("dues: rejection needs a reason, frees the reference, keeps balance", async () => {
  const ctx = setup();
  const item = await makeItem(ctx);
  const submitted = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: item.id,
    amountKobo: 500_000,
    reference: "FAKE-TELLER-002",
  });
  assert.equal(submitted.ok, true);
  const paymentId = submitted.ok ? submitted.value.id : "";

  const noReason = await ctx.service.rejectPayment(ctx.principal(2), paymentId, "  ");
  assert.equal(noReason.ok, false);
  if (!noReason.ok) assert.equal(noReason.error, "validation");

  const rejected = await ctx.service.rejectPayment(
    ctx.principal(2),
    paymentId,
    "Reference could not be verified.",
  );
  assert.equal(rejected.ok, true);
  if (rejected.ok) {
    assert.equal(rejected.value.status, "rejected");
    assert.equal(rejected.value.rejectionReason, "Reference could not be verified.");
    assert.ok(rejected.value.decidedAt);
  }

  // Same reference may be resubmitted after rejection.
  const resubmitted = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: item.id,
    amountKobo: 500_000,
    reference: "FAKE-TELLER-002",
  });
  assert.equal(resubmitted.ok, true);

  const summary = await ctx.service.getDuesSummary(ctx.principal(3));
  assert.equal(summary.ok, true);
  if (summary.ok) assert.equal(summary.value.totalBalanceKobo, 500_000);
});

test("dues: duplicate live reference and overpayment are refused", async () => {
  const ctx = setup();
  const item = await makeItem(ctx);
  const first = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: item.id,
    amountKobo: 400_000,
    reference: "FAKE-TELLER-DUP",
  });
  assert.equal(first.ok, true);

  // Another student claiming the same reference for the same item.
  const duplicate = await ctx.service.submitPayment(ctx.principal(4), {
    duesItemId: item.id,
    amountKobo: 100_000,
    reference: "fake-teller-dup",
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.error, "conflict");

  // Pending counts toward the cap: 400k pending + 200k > 500k owed.
  const over = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: item.id,
    amountKobo: 200_000,
    reference: "FAKE-TELLER-OVER",
  });
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.error, "validation");
});

test("dues: level applicability and receipt privacy", async () => {
  const ctx = setup();
  const item = await makeItem(ctx, { applicableLevels: ["300L"] });
  const wrongLevel = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: item.id,
    amountKobo: 100_000,
    reference: "FAKE-TELLER-LVL",
  });
  assert.equal(wrongLevel.ok, false);
  if (!wrongLevel.ok) assert.equal(wrongLevel.error, "forbidden");

  const allLevels = await makeItem(ctx, { name: "Second fake item" });
  const submitted = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: allLevels.id,
    amountKobo: 500_000,
    reference: "FAKE-TELLER-PRIV",
  });
  assert.equal(submitted.ok, true);
  const paymentId = submitted.ok ? submitted.value.id : "";
  await ctx.service.confirmPayment(ctx.principal(2), paymentId);

  const own = await ctx.service.getReceipt(ctx.principal(3), paymentId);
  assert.equal(own.ok, true);
  const other = await ctx.service.getReceipt(ctx.principal(4), paymentId);
  assert.equal(other.ok, false);
  if (!other.ok) assert.equal(other.error, "not_found");
  const officer = await ctx.service.getReceipt(ctx.principal(2), paymentId);
  assert.equal(officer.ok, true);
});

test("dues: reconciliation totals, outstanding, CSV, role gate", async () => {
  const ctx = setup();
  const item = await makeItem(ctx);
  const submitted = await ctx.service.submitPayment(ctx.principal(3), {
    duesItemId: item.id,
    amountKobo: 500_000,
    reference: "FAKE-TELLER-REC",
  });
  assert.equal(submitted.ok, true);
  await ctx.service.confirmPayment(ctx.principal(2), submitted.ok ? submitted.value.id : "");

  const denied = await ctx.service.getReconciliation(ctx.principal(3));
  assert.equal(denied.ok, false);

  const recon = await ctx.service.getReconciliation(ctx.principal(2));
  assert.equal(recon.ok, true);
  if (recon.ok) {
    const level200 = recon.value.levels.find((l) => l.level === "200L");
    assert.ok(level200);
    // 200L payers: students 3, 4 + class rep 7 = 3 x 500_000 owed.
    assert.equal(level200.students, 3);
    assert.equal(level200.owedKobo, 1_500_000);
    assert.equal(level200.confirmedPaidKobo, 500_000);
    assert.equal(level200.outstandingKobo, 1_000_000);
    assert.ok(
      recon.value.outstanding.every((row) => row.userId !== uid(3)),
      "fully-paid student is not outstanding",
    );
  }

  const csv = await ctx.service.exportReconciliationCsv(ctx.principal(1));
  assert.equal(csv.ok, true);
  if (csv.ok) {
    assert.equal(csv.value.filename, "myases-dues-reconciliation.csv");
    assert.match(csv.value.csv, /Outstanding balances/);
    assert.match(csv.value.csv, /Fake Student Four/);
    assert.doesNotMatch(csv.value.csv, /FAKE-TELLER-REC/);
  }
  assert.ok(ctx.repo.audit.some((e) => e.action === "dues.reconciliation_exported"));
});

/* ------------------------------------------------------------------ */
/* Voting service                                                      */
/* ------------------------------------------------------------------ */

test("voting: draft elections are hidden from students", async () => {
  const ctx = setup();
  const draft = await makeElection(ctx, { status: "draft" });
  const studentView = await ctx.service.getElection(ctx.principal(3), draft.id);
  assert.equal(studentView.ok, false);
  if (!studentView.ok) assert.equal(studentView.error, "not_found");
  const adminView = await ctx.service.getElection(ctx.principal(1), draft.id);
  assert.equal(adminView.ok, true);
  const published = await ctx.service.publishElection(ctx.principal(1), draft.id);
  assert.equal(published.ok, true);
  const after = await ctx.service.getElection(ctx.principal(3), draft.id);
  assert.equal(after.ok, true);
});

test("voting: cast inside window, secrecy shape, turnout, tally hiding", async () => {
  const ctx = setup();
  const election = await makeElection(ctx);
  const [president, rep] = election.offices;
  const cast = await ctx.service.castBallot(ctx.principal(3), {
    electionId: election.id,
    choices: [
      { officeId: president.id, candidateId: president.candidates[0].id },
      { officeId: rep.id, candidateId: rep.candidates[1].id },
    ],
    idempotencyKey: "fake-idempotency-key-0001",
  });
  assert.equal(cast.ok, true, cast.ok ? "" : cast.message);
  if (cast.ok) {
    assert.equal(cast.value.officesCast, 2);
    assert.equal(cast.value.alreadyRecorded, false);
  }

  // Ballot rows carry no voter link and only a coarse hour.
  assert.equal(ctx.repo.ballots.length, 2);
  for (const ballot of ctx.repo.ballots) {
    assert.deepEqual(Object.keys(ballot).sort(), [
      "candidateId",
      "castHour",
      "electionId",
      "id",
      "officeId",
    ]);
    assert.equal(ballot.castHour, "2027-01-04T09:00:00.000Z");
  }
  // Audit records the cast without any choice.
  const castAudit = ctx.repo.audit.find((e) => e.action === "election.ballot_cast");
  assert.ok(castAudit);
  assert.equal(castAudit.at, "2027-01-04T09:00:00.000Z");
  assert.deepEqual(castAudit.metadata, { officesCast: 2 });

  const studentView = await ctx.service.getElection(ctx.principal(4), election.id);
  assert.equal(studentView.ok, true);
  if (studentView.ok) {
    assert.equal(studentView.value.windowState, "open");
    assert.equal(studentView.value.turnoutCast, 1);
    assert.ok(studentView.value.turnoutEligible >= 4);
    assert.equal(studentView.value.tallies, null, "tallies hidden while open");
  }
  const adminView = await ctx.service.getElection(ctx.principal(1), election.id);
  assert.equal(adminView.ok, true);
  if (adminView.ok) {
    assert.ok(adminView.value.tallies);
    const votes = adminView.value.tallies.reduce((s, t) => s + t.votes, 0);
    assert.equal(votes, 2);
  }
});

test("voting: idempotent replay, key reuse with new choices, second vote", async () => {
  const ctx = setup();
  const election = await makeElection(ctx);
  const [president] = election.offices;
  const input = {
    electionId: election.id,
    choices: [{ officeId: president.id, candidateId: president.candidates[0].id }],
    idempotencyKey: "fake-idempotency-key-0002",
  };
  const first = await ctx.service.castBallot(ctx.principal(3), input);
  assert.equal(first.ok, true);

  const replay = await ctx.service.castBallot(ctx.principal(3), input);
  assert.equal(replay.ok, true);
  if (replay.ok) assert.equal(replay.value.alreadyRecorded, true);
  assert.equal(ctx.repo.ballots.length, 1, "replay must not double-count");

  const reusedKey = await ctx.service.castBallot(ctx.principal(3), {
    ...input,
    choices: [{ officeId: president.id, candidateId: president.candidates[1].id }],
  });
  assert.equal(reusedKey.ok, false);
  if (!reusedKey.ok) assert.equal(reusedKey.error, "conflict");

  const secondVote = await ctx.service.castBallot(ctx.principal(3), {
    ...input,
    idempotencyKey: "fake-idempotency-key-0003",
  });
  assert.equal(secondVote.ok, false);
  if (!secondVote.ok) assert.equal(secondVote.error, "conflict");
  assert.equal(ctx.repo.ballots.length, 1);

  // Replay still answers after the window closes.
  clock = new Date("2027-01-04T19:00:00.000Z");
  const lateReplay = await ctx.service.castBallot(ctx.principal(3), input);
  assert.equal(lateReplay.ok, true);
  if (lateReplay.ok) assert.equal(lateReplay.value.alreadyRecorded, true);
});

test("voting: window, eligibility, and role gates fail closed", async () => {
  const ctx = setup();
  const election = await makeElection(ctx);
  const [president, rep] = election.offices;

  clock = new Date("2027-01-04T07:00:00.000Z"); // before open
  const early = await ctx.service.castBallot(ctx.principal(3), {
    electionId: election.id,
    choices: [{ officeId: president.id, candidateId: president.candidates[0].id }],
    idempotencyKey: "fake-idempotency-early-01",
  });
  assert.equal(early.ok, false);
  if (!early.ok) assert.match(early.message, /not opened/);

  clock = new Date("2027-01-04T18:00:00.000Z"); // exactly close
  const late = await ctx.service.castBallot(ctx.principal(3), {
    electionId: election.id,
    choices: [{ officeId: president.id, candidateId: president.candidates[0].id }],
    idempotencyKey: "fake-idempotency-late-01",
  });
  assert.equal(late.ok, false);
  if (!late.ok) assert.match(late.message, /closed/);

  clock = new Date("2027-01-04T09:00:00.000Z"); // open again
  // 300L student is not eligible for the 200L office.
  const ineligible = await ctx.service.castBallot(ctx.principal(5), {
    electionId: election.id,
    choices: [{ officeId: rep.id, candidateId: rep.candidates[0].id }],
    idempotencyKey: "fake-idempotency-inelig-1",
  });
  assert.equal(ineligible.ok, false);
  if (!ineligible.ok) assert.equal(ineligible.error, "forbidden");

  // Lecturer and admin cannot cast.
  for (const n of [6, 1]) {
    const denied = await ctx.service.castBallot(ctx.principal(n), {
      electionId: election.id,
      choices: [{ officeId: president.id, candidateId: president.candidates[0].id }],
      idempotencyKey: `fake-idempotency-role-${n}00`,
    });
    assert.equal(denied.ok, false);
  }
  assert.equal(ctx.repo.ballots.length, 0);
});

test("voting: tallies after close, publish results, export is admin-only", async () => {
  const ctx = setup();
  const election = await makeElection(ctx);
  const [president] = election.offices;
  await ctx.service.castBallot(ctx.principal(3), {
    electionId: election.id,
    choices: [{ officeId: president.id, candidateId: president.candidates[0].id }],
    idempotencyKey: "fake-idempotency-tally-01",
  });

  const earlyPublish = await ctx.service.publishResults(ctx.principal(1), election.id);
  assert.equal(earlyPublish.ok, false);

  clock = new Date("2027-01-04T18:30:00.000Z");
  const studentView = await ctx.service.getElection(ctx.principal(4), election.id);
  assert.equal(studentView.ok, true);
  if (studentView.ok) {
    assert.equal(studentView.value.windowState, "closed");
    assert.ok(studentView.value.tallies, "tallies visible after close");
  }

  const published = await ctx.service.publishResults(ctx.principal(1), election.id);
  assert.equal(published.ok, true);
  if (published.ok) assert.ok(published.value.resultsPublishedAt);

  const studentExport = await ctx.service.exportResultsCsv(ctx.principal(3), election.id);
  assert.equal(studentExport.ok, false);
  const adminExport = await ctx.service.exportResultsCsv(ctx.principal(1), election.id);
  assert.equal(adminExport.ok, true);
  if (adminExport.ok) {
    assert.match(adminExport.value.csv, /Fake Candidate A,1/);
    assert.doesNotMatch(adminExport.value.csv, /Fake Student/);
  }
});

test("voting: structural changes lock at open; void freezes casting", async () => {
  const ctx = setup();
  clock = new Date("2027-01-04T07:00:00.000Z"); // before open
  const election = await makeElection(ctx);
  const [president] = election.offices;
  const added = await ctx.service.addCandidate(ctx.principal(1), election.id, president.id, {
    name: "Fake Candidate E",
    manifesto: "E",
  });
  assert.equal(added.ok, true);

  clock = new Date("2027-01-04T09:00:00.000Z"); // open
  const lateAdd = await ctx.service.addCandidate(ctx.principal(1), election.id, president.id, {
    name: "Fake Candidate F",
  });
  assert.equal(lateAdd.ok, false);
  const lateWithdraw = await ctx.service.withdrawCandidate(
    ctx.principal(1),
    election.id,
    president.candidates[0].id,
  );
  assert.equal(lateWithdraw.ok, false);

  const voided = await ctx.service.voidElection(
    ctx.principal(1),
    election.id,
    "Fake irregularity under review.",
  );
  assert.equal(voided.ok, true);
  const cast = await ctx.service.castBallot(ctx.principal(3), {
    electionId: election.id,
    choices: [{ officeId: president.id, candidateId: president.candidates[0].id }],
    idempotencyKey: "fake-idempotency-void-001",
  });
  assert.equal(cast.ok, false);
  assert.ok(ctx.repo.audit.some((e) => e.action === "election.voided"));
});

test("voting: window change is audited with old and new values", async () => {
  const ctx = setup();
  const election = await makeElection(ctx);
  const updated = await ctx.service.updateElection(ctx.principal(1), election.id, {
    closesAt: "2027-01-04T20:00:00.000Z",
  });
  assert.equal(updated.ok, true);
  const event = ctx.repo.audit.find((e) => e.action === "election.window_changed");
  assert.ok(event);
  assert.equal(event.metadata.previousClosesAt, "2027-01-04T18:00:00.000Z");
  assert.equal(event.metadata.closesAt, "2027-01-04T20:00:00.000Z");
});

/* ------------------------------------------------------------------ */
/* Factory + migrations                                                */
/* ------------------------------------------------------------------ */

test("factory fails closed without database, driver, or ballot secret", () => {
  assert.equal(getDuesVotingService({}), null);
  assert.equal(
    getDuesVotingService({ DATABASE_URL: "postgres://fake", AUTH_SESSION_SECRET: SECRET }),
    null,
    "no wired driver means unavailable",
  );
  const status = duesVotingServiceStatus({});
  assert.equal(status.available, false);
  assert.ok(status.missing.includes("DATABASE_URL"));
  assert.ok(status.missing.includes("BALLOT_HMAC_SECRET"));
});

test("migration 0007: integer kobo, no self-confirm, live reference unique", async () => {
  const sql = await readFile(
    new URL("../lib/db/migrations/0007_dues.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /amount_kobo\s+BIGINT NOT NULL CHECK \(amount_kobo > 0\)/);
  assert.match(sql, /decided_by <> payer_id/);
  assert.match(sql, /dues_payments_live_reference_unique/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS dues_receipts/);
});

test("migration 0008: ballots have no voter link; participation is unique", async () => {
  const sql = await readFile(
    new URL("../lib/db/migrations/0008_elections.sql", import.meta.url),
    "utf8",
  );
  const ballotsTable = sql.slice(
    sql.indexOf("CREATE TABLE IF NOT EXISTS ballots"),
    sql.indexOf("CREATE INDEX IF NOT EXISTS ballots_tally_idx"),
  );
  assert.doesNotMatch(ballotsTable, /voter/);
  assert.doesNotMatch(ballotsTable, /REFERENCES users/);
  assert.match(ballotsTable, /date_trunc\('hour', cast_hour\)/);
  assert.match(sql, /PRIMARY KEY \(election_id, voter_id, office_id\)/);
  assert.match(sql, /ballot_submissions/);
});
