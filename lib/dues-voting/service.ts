/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Dues + e-voting service (build plan Phase 7 / FR-7, Phase 8 / FR-6).
 *
 * Authorization is decided here, server-side, on every operation,
 * from the verified principal plus the stored user record — never
 * from client-supplied role/level/status fields (the HTTP layer
 * rejects those as unknown fields, and the typed inputs here carry
 * no such fields at all). Rules:
 *
 * - Unknown/disabled principal, missing user record, a DB role that
 *   no longer matches the token role, or a non-active DB status:
 *   denied (fail closed).
 * - Dues items: admin creates/edits/archives. Students, class reps
 *   and dues officers submit payments for items applicable to their
 *   record level; a payment starts pending and counts for nothing
 *   until an admin or dues officer OTHER than the payer confirms it
 *   (no self-confirm, also a DB CHECK). Balance = owed - confirmed
 *   only, integer kobo. Confirming issues a receipt atomically.
 *   Reconciliation/CSV: admin or dues officer only.
 * - Elections: admin creates/edits/publishes/voids, manages offices
 *   and candidates (structural changes only before the window
 *   opens), publishes results after close, and exports tallies.
 *   Only student/class_rep accounts cast, only for offices their
 *   record level is eligible for, only inside the server-time
 *   window [opens_at, closes_at). One vote per voter per office
 *   (participation unique constraint). Ballots carry no voter link.
 *   Tallies: admin anytime; everyone else only after close or after
 *   results are published. Turnout counts are live for all viewers.
 * - Double-submit: an idempotency key per ballot submission. A retry
 *   with the same key and same choices returns the original outcome
 *   (even after close); the same key with different choices is a
 *   conflict. Only hashes are stored (see 0008_elections.sql).
 * - Every state change carries a sanitized audit event appended
 *   atomically by the repository. Audit metadata never contains
 *   references, emails, reg numbers, evidence keys, or vote choices.
 *   Ballot-cast audit events are hour-truncated like the ballots.
 *
 * Existence hiding: draft elections are invisible to non-admins
 * (generic 404); another student's payment/receipt is a generic 404
 * unless the viewer is admin/dues officer.
 */

import { createAuditEvent, type AuditEvent } from "../security/audit.ts";
import { timingSafeEqual } from "../security/crypto-utils.ts";
import { authorize, PORTAL_ROLES, type Principal, type Role } from "../security/roles.ts";
import {
  isValidBucket,
  isValidObjectKey,
} from "../portal-data/signed-links.ts";
import {
  isLevel,
  ModuleConflictError,
  type BallotChoice,
  type CandidateTally,
  type CastBallotInput,
  type CastBallotResult,
  type DuesItem,
  type DuesItemBalance,
  type DuesItemInput,
  type DuesItemPatch,
  type DuesPayment,
  type DuesPaymentInput,
  type DuesPaymentRecord,
  type DuesReceipt,
  type DuesReconciliation,
  type DuesSummary,
  type DuesVotingRepository,
  type DuesVotingService,
  type DuesVotingServiceDeps,
  type Election,
  type ElectionCandidateInput,
  type ElectionInput,
  type ElectionOfficeInput,
  type ElectionPatch,
  type ElectionRecord,
  type ElectionWindowState,
  type EvidenceInput,
  type Level,
  type ModuleResult,
  type ModuleUserSummary,
  type OfficeRecord,
} from "./types.ts";

export type * from "./types.ts";

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested directly)                                 */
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

/**
 * Balance rule (FR-7): owed minus CONFIRMED payments only. Pending
 * and rejected amounts never reduce the balance. Integer kobo.
 */
export function duesBalanceKobo(
  owedKobo: number,
  payments: readonly { status: string; amountKobo: number }[],
): { confirmedPaidKobo: number; pendingKobo: number; balanceKobo: number } {
  let confirmedPaidKobo = 0;
  let pendingKobo = 0;
  for (const payment of payments) {
    if (payment.status === "confirmed") confirmedPaidKobo += payment.amountKobo;
    else if (payment.status === "pending") pendingKobo += payment.amountKobo;
  }
  return {
    confirmedPaidKobo,
    pendingKobo,
    balanceKobo: Math.max(0, owedKobo - confirmedPaidKobo),
  };
}

/** Server-time window state: [opensAt, closesAt) is open. */
export function electionWindowState(
  opensAt: string,
  closesAt: string,
  now: Date,
): ElectionWindowState {
  const t = now.getTime();
  if (t < new Date(opensAt).getTime()) return "scheduled";
  if (t >= new Date(closesAt).getTime()) return "closed";
  return "open";
}

export function isEligibleForOffice(
  role: Role,
  level: Level | null,
  eligibilityLevel: Level | null,
): boolean {
  if (role !== "student" && role !== "class_rep") return false;
  if (!level) return false;
  return eligibilityLevel === null || eligibilityLevel === level;
}

/** Truncate to the UTC hour (ballot/participation/audit coarsening). */
export function truncateToHour(at: Date): Date {
  const copy = new Date(at);
  copy.setUTCMinutes(0, 0, 0);
  return copy;
}

/** CSV cell with quoting + spreadsheet formula-injection guard. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function toCsv(rows: readonly (readonly (string | number)[])[]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/* ------------------------------------------------------------------ */
/* Result helpers                                                      */
/* ------------------------------------------------------------------ */

const FORBIDDEN_MESSAGE = "Request could not be verified.";
const NOT_FOUND_MESSAGE = "Not found.";
const UNAUTHENTICATED_MESSAGE = "Your session has expired. Log in again.";

function forbidden<T>(): ModuleResult<T> {
  return { ok: false, error: "forbidden", message: FORBIDDEN_MESSAGE };
}
function notFound<T>(): ModuleResult<T> {
  return { ok: false, error: "not_found", message: NOT_FOUND_MESSAGE };
}
function unauthenticated<T>(): ModuleResult<T> {
  return { ok: false, error: "unauthenticated", message: UNAUTHENTICATED_MESSAGE };
}
function conflict<T>(message: string): ModuleResult<T> {
  return { ok: false, error: "conflict", message };
}
function validation<T>(fields: Record<string, string>): ModuleResult<T> {
  const first = Object.values(fields)[0] ?? "Check the details and try again.";
  return { ok: false, error: "validation", message: first, fields };
}

function mapConflict<T>(error: unknown): ModuleResult<T> | null {
  if (!(error instanceof ModuleConflictError)) return null;
  switch (error.kind) {
    case "not_found":
      return notFound<T>();
    case "not_pending":
      return conflict<T>("Only a pending payment can be decided.");
    case "duplicate_reference":
      return conflict<T>(
        "That reference is already recorded for this dues item. Check it and try again.",
      );
    case "already_voted":
      return conflict<T>("You have already voted for one of these offices.");
    case "duplicate_submission":
      return conflict<T>("That ballot submission was already recorded.");
    case "overpayment":
      return conflict<T>("That amount is more than the balance for this dues item.");
    case "not_draft":
      return conflict<T>("Only a draft election can change that way.");
    case "window_closed":
      return conflict<T>("Voting is not open for this election.");
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

type Fields = Record<string, string>;

const MAX_AMOUNT_KOBO = 100_000_000_00; // ₦100,000,000 sanity cap

function cleanText(
  value: unknown,
  max: number,
): { ok: true; value: string } | { ok: false } {
  if (typeof value !== "string") return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length > max) return { ok: false };
  return { ok: true, value: trimmed };
}

function validAmountKobo(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= MAX_AMOUNT_KOBO
  );
}

function validIsoDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 40 &&
    !Number.isNaN(new Date(value).getTime())
  );
}

type DuesItemFields = Required<Omit<DuesItemInput, "isActive">> & { isActive: boolean };

function validateDuesItem(
  raw: Partial<DuesItemInput>,
  base?: DuesItem,
): { ok: true; fields: DuesItemFields } | { ok: false; fields: Fields } {
  const fields: Fields = {};
  const name = cleanText(raw.name ?? base?.name, 200);
  if (!name.ok || name.value === "") fields.name = "Give the dues item a name.";
  const description = cleanText(raw.description ?? base?.description ?? "", 2000);
  if (!description.ok) fields.description = "Description is too long.";
  const amountKobo = raw.amountKobo ?? base?.amountKobo;
  if (!validAmountKobo(amountKobo)) {
    fields.amountKobo = "Enter an amount greater than zero (integer kobo).";
  }
  const levelsRaw = raw.applicableLevels ?? base?.applicableLevels;
  let applicableLevels: Level[] = [];
  if (
    !Array.isArray(levelsRaw) ||
    levelsRaw.length === 0 ||
    !levelsRaw.every(isLevel)
  ) {
    fields.applicableLevels = "Choose at least one level this item applies to.";
  } else {
    applicableLevels = [...new Set(levelsRaw)];
  }
  const deadline = raw.deadline ?? base?.deadline;
  if (!validIsoDate(deadline)) fields.deadline = "Enter a valid deadline.";
  const instructions = cleanText(
    raw.paymentInstructions ?? base?.paymentInstructions ?? "",
    4000,
  );
  if (!instructions.ok) fields.paymentInstructions = "Payment instructions are too long.";
  const isActive = raw.isActive ?? base?.isActive ?? true;
  if (typeof isActive !== "boolean") fields.isActive = "Check the active flag.";
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    fields: {
      name: name.ok ? name.value : "",
      description: description.ok ? description.value : "",
      amountKobo: amountKobo as number,
      applicableLevels,
      deadline: new Date(deadline as string).toISOString(),
      paymentInstructions: instructions.ok ? instructions.value : "",
      isActive: isActive as boolean,
    },
  };
}

function validateEvidence(
  raw: EvidenceInput | null | undefined,
): { ok: true; evidence: EvidenceInput | null } | { ok: false; fields: Fields } {
  if (raw === null || raw === undefined) return { ok: true, evidence: null };
  const fields: Fields = {};
  if (!isValidBucket(raw.bucket)) fields.evidence = "Evidence storage is not valid.";
  if (!isValidObjectKey(raw.objectKey)) fields.evidence = "Evidence storage is not valid.";
  const contentType = cleanText(raw.contentType, 200);
  if (!contentType.ok || contentType.value === "") {
    fields.evidence = "Evidence storage is not valid.";
  }
  if (
    typeof raw.sizeBytes !== "number" ||
    !Number.isSafeInteger(raw.sizeBytes) ||
    raw.sizeBytes < 0 ||
    raw.sizeBytes > 25 * 1024 * 1024
  ) {
    fields.evidence = "Evidence file must be 25 MB or smaller.";
  }
  if (
    raw.checksum !== null &&
    raw.checksum !== undefined &&
    !/^[0-9a-fA-F]{64}$/.test(raw.checksum)
  ) {
    fields.evidence = "Evidence checksum is not valid.";
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    evidence: {
      bucket: raw.bucket,
      objectKey: raw.objectKey,
      contentType: contentType.ok ? contentType.value : "",
      sizeBytes: raw.sizeBytes,
      checksum: raw.checksum ?? null,
    },
  };
}

function validateOfficeInput(
  raw: ElectionOfficeInput,
  prefix: string,
  fields: Fields,
): { title: string; eligibilityLevel: Level | null; candidates: { name: string; manifesto: string }[] } | null {
  const title = cleanText(raw?.title, 200);
  if (!title.ok || title.value === "") {
    fields[`${prefix}.title`] = "Give the office a title.";
    return null;
  }
  const eligibilityLevel = raw.eligibilityLevel ?? null;
  if (eligibilityLevel !== null && !isLevel(eligibilityLevel)) {
    fields[`${prefix}.eligibilityLevel`] = "Choose a valid level, or all students.";
    return null;
  }
  if (!Array.isArray(raw.candidates) || raw.candidates.length < 1 || raw.candidates.length > 50) {
    fields[`${prefix}.candidates`] = "Add between 1 and 50 candidates per office.";
    return null;
  }
  const candidates: { name: string; manifesto: string }[] = [];
  for (const [index, candidate] of raw.candidates.entries()) {
    const name = cleanText(candidate?.name, 200);
    const manifesto = cleanText(candidate?.manifesto ?? "", 4000);
    if (!name.ok || name.value === "") {
      fields[`${prefix}.candidates.${index}.name`] = "Give each candidate a name.";
      return null;
    }
    if (!manifesto.ok) {
      fields[`${prefix}.candidates.${index}.manifesto`] = "Manifesto is too long.";
      return null;
    }
    candidates.push({ name: name.value, manifesto: manifesto.value });
  }
  return { title: title.value, eligibilityLevel, candidates };
}

/* ------------------------------------------------------------------ */
/* Hashing (WebCrypto; Workers + node --test)                          */
/* ------------------------------------------------------------------ */

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(message: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message)));
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)),
  );
}

/* ------------------------------------------------------------------ */
/* Service                                                             */
/* ------------------------------------------------------------------ */

const DUES_OFFICER_ROLES: readonly Role[] = ["admin", "dues_officer"];
const PAYER_ROLES: readonly Role[] = ["student", "class_rep", "dues_officer"];
const VOTER_ROLES: readonly Role[] = ["student", "class_rep"];

export function createDuesVotingService(
  deps: DuesVotingServiceDeps,
): DuesVotingService {
  const repo: DuesVotingRepository = deps.repository;
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => crypto.randomUUID());

  async function mirror(event: AuditEvent): Promise<void> {
    if (deps.auditSink) {
      try {
        await deps.auditSink.write(event);
      } catch {
        // Observer sink only; the repository audit row is authoritative.
      }
    }
  }

  /**
   * Resolve the stored user and re-check role/status/level against the
   * token. Any mismatch fails closed.
   */
  async function resolveUser(
    principal: Principal | null,
    allowedRoles: readonly Role[],
  ): Promise<
    | { ok: true; user: ModuleUserSummary }
    | { ok: false; result: ModuleResult<never> }
  > {
    const decision = authorize(principal, PORTAL_ROLES);
    if (!decision.allowed) {
      return {
        ok: false,
        result:
          decision.reason === "forbidden" ? forbidden<never>() : unauthenticated<never>(),
      };
    }
    const user = await repo.getUserSummary(decision.principal.id);
    if (!user || user.status !== "active" || user.role !== decision.principal.role) {
      return { ok: false, result: forbidden<never>() };
    }
    if (!allowedRoles.includes(user.role)) {
      return { ok: false, result: forbidden<never>() };
    }
    return { ok: true, user };
  }

  function audit(
    actor: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata: Record<string, unknown> = {},
    at?: Date,
  ): AuditEvent {
    return createAuditEvent({
      actor,
      action,
      targetType,
      targetId,
      metadata,
      at: at ?? now(),
    });
  }

  function toPayment(record: DuesPaymentRecord): DuesPayment {
    const {
      evidenceBucket: _b,
      evidenceObjectKey: _k,
      evidenceContentType: _c,
      evidenceSizeBytes: _s,
      evidenceChecksum: _sum,
      decidedBy: _d,
      ...payment
    } = record;
    void _b; void _k; void _c; void _s; void _sum; void _d;
    return payment;
  }

  async function buildElection(
    record: ElectionRecord,
    viewer: ModuleUserSummary,
  ): Promise<Election> {
    const offices = await repo.listOffices(record.id);
    const voted = new Set(await repo.participationOfficeIds(record.id, viewer.id));
    const turnout = await repo.turnout(record.id);
    const windowState = electionWindowState(record.opensAt, record.closesAt, now());
    const talliesVisible =
      viewer.role === "admin" ||
      record.resultsPublishedAt !== null ||
      (record.status === "published" && windowState === "closed");
    return {
      ...record,
      windowState,
      offices: offices.map((office: OfficeRecord) => ({
        id: office.id,
        electionId: office.electionId,
        title: office.title,
        eligibilityLevel: office.eligibilityLevel,
        sortOrder: office.sortOrder,
        candidates: office.candidates,
        viewerEligible: isEligibleForOffice(viewer.role, viewer.level, office.eligibilityLevel),
        viewerHasVoted: voted.has(office.id),
        turnoutCast: office.turnoutCast,
      })),
      turnoutCast: turnout.cast,
      turnoutEligible: turnout.eligible,
      tallies: talliesVisible ? await repo.tallies(record.id) : null,
    };
  }

  async function visibleElection(
    viewer: ModuleUserSummary,
    electionId: string,
  ): Promise<ElectionRecord | null> {
    if (!isUuid(electionId)) return null;
    const record = await repo.getElectionRecord(electionId);
    if (!record) return null;
    if (record.status === "draft" && viewer.role !== "admin") return null;
    return record;
  }

  const service: DuesVotingService = {
    /* ---------------- Dues ---------------- */

    async getDuesSummary(principal) {
      const resolved = await resolveUser(principal, PORTAL_ROLES);
      if (!resolved.ok) return resolved.result;
      const { user } = resolved;
      if (!user.level) return forbidden();
      // Include archived items: balances/receipts for them stay
      // visible; only new submissions are blocked (isActive check).
      const [items, payments] = await Promise.all([
        repo.listDuesItems(true),
        repo.listPaymentsForPayer(user.id),
      ]);
      const at = now();
      const balances: DuesItemBalance[] = items
        .filter((item) => item.applicableLevels.includes(user.level as Level))
        .map((item) => {
          const own = payments.filter((p) => p.duesItemId === item.id);
          const totals = duesBalanceKobo(item.amountKobo, own);
          const status: DuesItemBalance["status"] =
            totals.balanceKobo === 0
              ? "paid"
              : totals.confirmedPaidKobo > 0
                ? "partially_paid"
                : totals.pendingKobo > 0
                  ? "pending"
                  : own.some((p) => p.status === "rejected")
                    ? "rejected"
                    : "owed";
          return {
            item,
            owedKobo: item.amountKobo,
            ...totals,
            status,
            overdue: totals.balanceKobo > 0 && new Date(item.deadline) < at,
            payments: own.map(toPayment),
          };
        });
      return {
        ok: true,
        value: {
          source: "database",
          level: user.level,
          totalOwedKobo: balances.reduce((s, b) => s + b.owedKobo, 0),
          totalConfirmedPaidKobo: balances.reduce((s, b) => s + b.confirmedPaidKobo, 0),
          totalPendingKobo: balances.reduce((s, b) => s + b.pendingKobo, 0),
          totalBalanceKobo: balances.reduce((s, b) => s + b.balanceKobo, 0),
          items: balances,
        } satisfies DuesSummary,
      };
    },

    async listDuesItems(principal) {
      const resolved = await resolveUser(principal, PORTAL_ROLES);
      if (!resolved.ok) return resolved.result;
      const includeInactive = DUES_OFFICER_ROLES.includes(resolved.user.role);
      return { ok: true, value: await repo.listDuesItems(includeInactive) };
    },

    async createDuesItem(principal, input) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      const validated = validateDuesItem(input ?? ({} as DuesItemInput));
      if (!validated.ok) return validation(validated.fields);
      const id = newId();
      const event = audit(resolved.user.id, "dues.item_created", "dues_item", id, {
        amountKobo: validated.fields.amountKobo,
        levels: validated.fields.applicableLevels.join(","),
      });
      try {
        const item = await repo.createDuesItem({
          id,
          fields: validated.fields,
          createdBy: resolved.user.id,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: item };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async updateDuesItem(principal, itemId, patch) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(itemId)) return notFound();
      const existing = await repo.getDuesItem(itemId);
      if (!existing) return notFound();
      const validated = validateDuesItem(patch ?? {}, existing);
      if (!validated.ok) return validation(validated.fields);
      const event = audit(resolved.user.id, "dues.item_updated", "dues_item", itemId, {
        amountKobo: validated.fields.amountKobo,
        isActive: validated.fields.isActive,
      });
      try {
        const item = await repo.updateDuesItem({
          itemId,
          fields: validated.fields,
          audit: event,
          at: now(),
        });
        await mirror(event);
        return { ok: true, value: item };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async submitPayment(principal, input) {
      const resolved = await resolveUser(principal, PAYER_ROLES);
      if (!resolved.ok) return resolved.result;
      const { user } = resolved;
      if (!user.level) return forbidden();
      const fields: Fields = {};
      if (!input || !isUuid(input.duesItemId)) fields.duesItemId = "Choose a dues item.";
      if (!validAmountKobo(input?.amountKobo)) {
        fields.amountKobo = "Enter an amount greater than zero (integer kobo).";
      }
      const reference = cleanText(input?.reference, 120);
      if (!reference.ok || reference.value.length < 4) {
        fields.reference =
          "Enter the payment reference or teller number exactly as printed.";
      }
      const note = cleanText(input?.note ?? "", 1000);
      if (!note.ok) fields.note = "Note is too long.";
      const evidence = validateEvidence(input?.evidence);
      if (!evidence.ok) Object.assign(fields, evidence.fields);
      if (Object.keys(fields).length > 0) return validation(fields);

      const item = await repo.getDuesItem(input.duesItemId);
      if (!item || !item.isActive) return notFound();
      if (!item.applicableLevels.includes(user.level)) return forbidden();

      const totals = await repo.paymentTotalsFor(user.id, item.id);
      if (totals.confirmedKobo + totals.pendingKobo + input.amountKobo > item.amountKobo) {
        return validation({
          amountKobo:
            "That is more than the remaining balance for this item (pending payments included).",
        });
      }
      const id = newId();
      const event = audit(user.id, "dues.payment_submitted", "dues_payment", id, {
        duesItemId: item.id,
        amountKobo: input.amountKobo,
        hasEvidence: evidence.ok && evidence.evidence !== null,
      });
      try {
        const record = await repo.createPayment({
          id,
          fields: {
            duesItemId: item.id,
            amountKobo: input.amountKobo,
            reference: reference.ok ? reference.value : "",
            note: note.ok ? note.value : "",
            evidence: evidence.ok ? evidence.evidence : null,
          },
          payerId: user.id,
          audit: event,
          at: now(),
        });
        await mirror(event);
        return { ok: true, value: toPayment(record) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async listPendingPayments(principal) {
      const resolved = await resolveUser(principal, DUES_OFFICER_ROLES);
      if (!resolved.ok) return resolved.result;
      const pending = await repo.listPendingPayments();
      return { ok: true, value: pending.map(toPayment) };
    },

    async confirmPayment(principal, paymentId) {
      const resolved = await resolveUser(principal, DUES_OFFICER_ROLES);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(paymentId)) return notFound();
      const existing = await repo.getPaymentRecord(paymentId);
      if (!existing) return notFound();
      if (existing.payerId === resolved.user.id) {
        return forbidden();
      }
      if (existing.status !== "pending") {
        return conflict("Only a pending payment can be decided.");
      }
      const at = now();
      const receiptId = newId();
      const receiptNumber = `ASES-${at.getUTCFullYear()}-${receiptId.replaceAll("-", "").slice(0, 10).toUpperCase()}`;
      const event = audit(
        resolved.user.id,
        "dues.payment_confirmed",
        "dues_payment",
        paymentId,
        { duesItemId: existing.duesItemId, amountKobo: existing.amountKobo },
        at,
      );
      try {
        const { payment, receipt } = await repo.confirmPayment({
          paymentId,
          actorId: resolved.user.id,
          at,
          receiptId,
          receiptNumber,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: { payment: toPayment(payment), receipt } };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async rejectPayment(principal, paymentId, reason) {
      const resolved = await resolveUser(principal, DUES_OFFICER_ROLES);
      if (!resolved.ok) return resolved.result;
      const cleaned = cleanText(reason, 1000);
      if (!cleaned.ok || cleaned.value === "") {
        return validation({ reason: "Give a reason the student can act on." });
      }
      if (!isUuid(paymentId)) return notFound();
      const existing = await repo.getPaymentRecord(paymentId);
      if (!existing) return notFound();
      if (existing.payerId === resolved.user.id) return forbidden();
      if (existing.status !== "pending") {
        return conflict("Only a pending payment can be decided.");
      }
      const at = now();
      const event = audit(
        resolved.user.id,
        "dues.payment_rejected",
        "dues_payment",
        paymentId,
        { duesItemId: existing.duesItemId, amountKobo: existing.amountKobo },
        at,
      );
      try {
        const record = await repo.rejectPayment({
          paymentId,
          actorId: resolved.user.id,
          at,
          reason: cleaned.value,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: toPayment(record) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async getReceipt(principal, paymentId) {
      const resolved = await resolveUser(principal, PORTAL_ROLES);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(paymentId)) return notFound();
      const receipt = await repo.getReceiptForPayment(paymentId);
      if (!receipt) return notFound();
      if (
        receipt.payerId !== resolved.user.id &&
        !DUES_OFFICER_ROLES.includes(resolved.user.role)
      ) {
        return notFound();
      }
      return { ok: true, value: receipt };
    },

    async listMyReceipts(principal) {
      const resolved = await resolveUser(principal, PORTAL_ROLES);
      if (!resolved.ok) return resolved.result;
      return { ok: true, value: await repo.listReceiptsForPayer(resolved.user.id) };
    },

    async getReconciliation(principal) {
      const resolved = await resolveUser(principal, DUES_OFFICER_ROLES);
      if (!resolved.ok) return resolved.result;
      const data = await repo.reconciliation();
      return {
        ok: true,
        value: {
          source: "database",
          generatedAt: now().toISOString(),
          levels: data.levels,
          outstanding: data.outstanding,
        } satisfies DuesReconciliation,
      };
    },

    async exportReconciliationCsv(principal) {
      const resolved = await resolveUser(principal, DUES_OFFICER_ROLES);
      if (!resolved.ok) return resolved.result;
      const data = await repo.reconciliation();
      const rows: (string | number)[][] = [
        ["MyASES dues reconciliation (departmental/ASES dues only)"],
        ["Generated at (UTC)", now().toISOString()],
        [],
        ["Per-level totals"],
        ["Level", "Students", "Owed (kobo)", "Confirmed paid (kobo)", "Pending (kobo)", "Outstanding (kobo)"],
        ...data.levels.map((l) => [
          l.level, l.students, l.owedKobo, l.confirmedPaidKobo, l.pendingKobo, l.outstandingKobo,
        ]),
        [],
        ["Outstanding balances"],
        ["Student", "Level", "Dues item", "Owed (kobo)", "Confirmed paid (kobo)", "Pending (kobo)", "Balance (kobo)", "Deadline (UTC)"],
        ...data.outstanding.map((r) => [
          r.displayName, r.level, r.itemName, r.owedKobo,
          r.confirmedPaidKobo, r.pendingKobo, r.balanceKobo, r.deadline,
        ]),
      ];
      const event = audit(resolved.user.id, "dues.reconciliation_exported", "dues", "reconciliation", {
        outstandingRows: data.outstanding.length,
      });
      await repo.insertAudit(event);
      await mirror(event);
      return {
        ok: true,
        value: { filename: "myases-dues-reconciliation.csv", csv: toCsv(rows) },
      };
    },

    /* ---------------- Elections ---------------- */

    async listElections(principal) {
      const resolved = await resolveUser(principal, PORTAL_ROLES);
      if (!resolved.ok) return resolved.result;
      const records = await repo.listElectionRecords(resolved.user.role === "admin");
      const elections: Election[] = [];
      for (const record of records) {
        elections.push(await buildElection(record, resolved.user));
      }
      return { ok: true, value: elections };
    },

    async getElection(principal, electionId) {
      const resolved = await resolveUser(principal, PORTAL_ROLES);
      if (!resolved.ok) return resolved.result;
      const record = await visibleElection(resolved.user, electionId);
      if (!record) return notFound();
      return { ok: true, value: await buildElection(record, resolved.user) };
    },

    async createElection(principal, input) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      const fields: Fields = {};
      const title = cleanText(input?.title, 200);
      if (!title.ok || title.value === "") fields.title = "Give the election a title.";
      const description = cleanText(input?.description ?? "", 4000);
      if (!description.ok) fields.description = "Description is too long.";
      const rules = cleanText(input?.rules ?? "", 8000);
      if (!rules.ok) fields.rules = "Published rules are too long.";
      if (!validIsoDate(input?.opensAt)) fields.opensAt = "Enter a valid opening time.";
      if (!validIsoDate(input?.closesAt)) fields.closesAt = "Enter a valid closing time.";
      if (
        validIsoDate(input?.opensAt) &&
        validIsoDate(input?.closesAt) &&
        new Date(input.closesAt) <= new Date(input.opensAt)
      ) {
        fields.closesAt = "Voting must close after it opens.";
      }
      const status = input?.status ?? "draft";
      if (status !== "draft" && status !== "published") {
        fields.status = "Choose draft or published.";
      }
      const offices: NonNullable<ReturnType<typeof validateOfficeInput>>[] = [];
      if (!Array.isArray(input?.offices) || input.offices.length < 1 || input.offices.length > 50) {
        fields.offices = "Add between 1 and 50 offices.";
      } else {
        const seenTitles = new Set<string>();
        input.offices.forEach((office, index) => {
          const validated = validateOfficeInput(office, `offices.${index}`, fields);
          if (validated) {
            const key = validated.title.toLowerCase();
            if (seenTitles.has(key)) {
              fields[`offices.${index}.title`] = "Office titles must be unique in an election.";
            }
            seenTitles.add(key);
            offices.push(validated);
          }
        });
      }
      if (Object.keys(fields).length > 0) return validation(fields);
      const id = newId();
      const event = audit(resolved.user.id, "election.created", "election", id, {
        status,
        offices: offices.length,
        opensAt: new Date(input.opensAt).toISOString(),
        closesAt: new Date(input.closesAt).toISOString(),
      });
      try {
        const record = await repo.createElection({
          id,
          fields: {
            title: title.ok ? title.value : "",
            description: description.ok ? description.value : "",
            rules: rules.ok ? rules.value : "",
            status,
            opensAt: new Date(input.opensAt).toISOString(),
            closesAt: new Date(input.closesAt).toISOString(),
          },
          offices: offices.map((office, officeIndex) => ({
            id: newId(),
            title: office.title,
            eligibilityLevel: office.eligibilityLevel,
            sortOrder: officeIndex,
            candidates: office.candidates.map((candidate, candidateIndex) => ({
              id: newId(),
              name: candidate.name,
              manifesto: candidate.manifesto,
              sortOrder: candidateIndex,
            })),
          })),
          createdBy: resolved.user.id,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: await buildElection(record, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async updateElection(principal, electionId, patch) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(electionId)) return notFound();
      const existing = await repo.getElectionRecord(electionId);
      if (!existing) return notFound();
      if (existing.status === "voided" || existing.resultsPublishedAt) {
        return conflict("A voided or results-published election cannot be edited.");
      }
      const fields: Fields = {};
      const title = cleanText(patch?.title ?? existing.title, 200);
      if (!title.ok || title.value === "") fields.title = "Give the election a title.";
      const description = cleanText(patch?.description ?? existing.description, 4000);
      if (!description.ok) fields.description = "Description is too long.";
      const rules = cleanText(patch?.rules ?? existing.rules, 8000);
      if (!rules.ok) fields.rules = "Published rules are too long.";
      const opensAt = patch?.opensAt ?? existing.opensAt;
      const closesAt = patch?.closesAt ?? existing.closesAt;
      if (!validIsoDate(opensAt)) fields.opensAt = "Enter a valid opening time.";
      if (!validIsoDate(closesAt)) fields.closesAt = "Enter a valid closing time.";
      if (validIsoDate(opensAt) && validIsoDate(closesAt) && new Date(closesAt) <= new Date(opensAt)) {
        fields.closesAt = "Voting must close after it opens.";
      }
      if (Object.keys(fields).length > 0) return validation(fields);
      const nextOpens = new Date(opensAt).toISOString();
      const nextCloses = new Date(closesAt).toISOString();
      const windowChanged =
        nextOpens !== new Date(existing.opensAt).toISOString() ||
        nextCloses !== new Date(existing.closesAt).toISOString();
      const event = audit(
        resolved.user.id,
        windowChanged ? "election.window_changed" : "election.updated",
        "election",
        electionId,
        windowChanged
          ? {
              previousOpensAt: existing.opensAt,
              previousClosesAt: existing.closesAt,
              opensAt: nextOpens,
              closesAt: nextCloses,
            }
          : {},
      );
      try {
        const record = await repo.updateElection({
          electionId,
          fields: {
            title: title.ok ? title.value : existing.title,
            description: description.ok ? description.value : existing.description,
            rules: rules.ok ? rules.value : existing.rules,
            opensAt: nextOpens,
            closesAt: nextCloses,
          },
          audit: event,
          at: now(),
        });
        await mirror(event);
        return { ok: true, value: await buildElection(record, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async publishElection(principal, electionId) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(electionId)) return notFound();
      const existing = await repo.getElectionRecord(electionId);
      if (!existing) return notFound();
      if (existing.status !== "draft") {
        return conflict("Only a draft election can be published.");
      }
      const at = now();
      const event = audit(resolved.user.id, "election.published", "election", electionId, {}, at);
      try {
        const record = await repo.setElectionStatus({
          electionId,
          status: "published",
          actorId: resolved.user.id,
          at,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: await buildElection(record, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async voidElection(principal, electionId, reason) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      const cleaned = cleanText(reason, 1000);
      if (!cleaned.ok || cleaned.value === "") {
        return validation({ reason: "Give a reason for voiding this election." });
      }
      if (!isUuid(electionId)) return notFound();
      const existing = await repo.getElectionRecord(electionId);
      if (!existing) return notFound();
      if (existing.status === "voided") return conflict("This election is already voided.");
      const at = now();
      const event = audit(resolved.user.id, "election.voided", "election", electionId, {}, at);
      try {
        const record = await repo.setElectionStatus({
          electionId,
          status: "voided",
          actorId: resolved.user.id,
          at,
          voidReason: cleaned.value,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: await buildElection(record, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async publishResults(principal, electionId) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(electionId)) return notFound();
      const existing = await repo.getElectionRecord(electionId);
      if (!existing) return notFound();
      if (existing.status !== "published") {
        return conflict("Only a published election can publish results.");
      }
      if (electionWindowState(existing.opensAt, existing.closesAt, now()) !== "closed") {
        return conflict("Results can be published only after voting closes.");
      }
      if (existing.resultsPublishedAt) return conflict("Results are already published.");
      const at = now();
      const event = audit(resolved.user.id, "election.results_published", "election", electionId, {}, at);
      try {
        const record = await repo.publishResults({
          electionId,
          actorId: resolved.user.id,
          at,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: await buildElection(record, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async addOffice(principal, electionId, input) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(electionId)) return notFound();
      const existing = await repo.getElectionRecord(electionId);
      if (!existing) return notFound();
      if (existing.status === "voided" || now() >= new Date(existing.opensAt)) {
        return conflict("Offices cannot change once voting has opened.");
      }
      const fields: Fields = {};
      const validated = validateOfficeInput(input, "office", fields);
      if (!validated) return validation(fields);
      const offices = await repo.listOffices(electionId);
      if (offices.some((o) => o.title.toLowerCase() === validated.title.toLowerCase())) {
        return validation({ "office.title": "Office titles must be unique in an election." });
      }
      const id = newId();
      const event = audit(resolved.user.id, "election.office_added", "election", electionId, {
        officeId: id,
      });
      try {
        await repo.addOffice({
          id,
          electionId,
          title: validated.title,
          eligibilityLevel: validated.eligibilityLevel,
          sortOrder: offices.length,
          candidates: validated.candidates.map((candidate, index) => ({
            id: newId(),
            name: candidate.name,
            manifesto: candidate.manifesto,
            sortOrder: index,
          })),
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: await buildElection(existing, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async addCandidate(principal, electionId, officeId, input) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(electionId) || !isUuid(officeId)) return notFound();
      const existing = await repo.getElectionRecord(electionId);
      if (!existing) return notFound();
      if (existing.status === "voided" || now() >= new Date(existing.opensAt)) {
        return conflict("Candidates cannot change once voting has opened.");
      }
      const offices = await repo.listOffices(electionId);
      const office = offices.find((o) => o.id === officeId);
      if (!office) return notFound();
      const fields: Fields = {};
      const name = cleanText(input?.name, 200);
      if (!name.ok || name.value === "") fields.name = "Give the candidate a name.";
      const manifesto = cleanText(input?.manifesto ?? "", 4000);
      if (!manifesto.ok) fields.manifesto = "Manifesto is too long.";
      if (Object.keys(fields).length > 0) return validation(fields);
      const id = newId();
      const event = audit(resolved.user.id, "election.candidate_added", "election", electionId, {
        officeId,
        candidateId: id,
      });
      try {
        await repo.addCandidate({
          id,
          officeId,
          name: name.ok ? name.value : "",
          manifesto: manifesto.ok ? manifesto.value : "",
          sortOrder: office.candidates.length,
          audit: event,
        });
        await mirror(event);
        return { ok: true, value: await buildElection(existing, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async withdrawCandidate(principal, electionId, candidateId) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(electionId) || !isUuid(candidateId)) return notFound();
      const existing = await repo.getElectionRecord(electionId);
      if (!existing) return notFound();
      if (existing.status === "voided" || now() >= new Date(existing.opensAt)) {
        return conflict("Candidates cannot change once voting has opened.");
      }
      const offices = await repo.listOffices(electionId);
      const found = offices.some((o) => o.candidates.some((c) => c.id === candidateId));
      if (!found) return notFound();
      const at = now();
      const event = audit(
        resolved.user.id,
        "election.candidate_withdrawn",
        "election",
        electionId,
        { candidateId },
        at,
      );
      try {
        await repo.withdrawCandidate({ candidateId, at, audit: event });
        await mirror(event);
        return { ok: true, value: await buildElection(existing, resolved.user) };
      } catch (error) {
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async castBallot(principal, input) {
      const resolved = await resolveUser(principal, VOTER_ROLES);
      if (!resolved.ok) return resolved.result;
      const { user } = resolved;
      if (!user.level) return forbidden();
      if (!deps.ballotHmacSecret || deps.ballotHmacSecret.length < 32) {
        return {
          ok: false,
          error: "storage_unavailable",
          message: "Voting is not available yet.",
        };
      }
      const fields: Fields = {};
      if (!input || !isUuid(input.electionId)) fields.electionId = "Choose an election.";
      const idempotencyKey = cleanText(input?.idempotencyKey, 200);
      if (!idempotencyKey.ok || idempotencyKey.value.length < 16) {
        fields.idempotencyKey = "This ballot submission could not be verified. Reload and try again.";
      }
      const choices: BallotChoice[] = [];
      if (!Array.isArray(input?.choices) || input.choices.length < 1 || input.choices.length > 50) {
        fields.choices = "Choose a candidate for at least one office.";
      } else {
        const seenOffices = new Set<string>();
        for (const choice of input.choices) {
          if (!isUuid(choice?.officeId) || !isUuid(choice?.candidateId)) {
            fields.choices = "One of those choices is not valid.";
            break;
          }
          if (seenOffices.has(choice.officeId)) {
            fields.choices = "Choose only one candidate per office.";
            break;
          }
          seenOffices.add(choice.officeId);
          choices.push({ officeId: choice.officeId, candidateId: choice.candidateId });
        }
      }
      if (Object.keys(fields).length > 0) return validation(fields);

      const record = await visibleElection(user, input.electionId);
      if (!record) return notFound();

      // Idempotent replay first: a retry of a recorded submission
      // returns the original outcome even if the window has closed.
      const keyHash = await sha256Hex(
        `myases-ballot-idempotency:v1:${input.electionId}:${user.id}:${idempotencyKey.ok ? idempotencyKey.value : ""}`,
      );
      const sorted = [...choices].sort((a, b) =>
        a.officeId === b.officeId
          ? a.candidateId.localeCompare(b.candidateId)
          : a.officeId.localeCompare(b.officeId),
      );
      const payloadHmac = await hmacHex(
        deps.ballotHmacSecret,
        `myases-ballot-payload:v1:${input.electionId}:${sorted
          .map((c) => `${c.officeId}=${c.candidateId}`)
          .join(",")}`,
      );
      const prior = await repo.findSubmission({
        electionId: input.electionId,
        voterId: user.id,
        idempotencyKeyHash: keyHash,
      });
      if (prior) {
        if (!timingSafeEqual(prior.payloadHmac, payloadHmac)) {
          return conflict(
            "That submission key was already used for a different ballot. Reload and try again.",
          );
        }
        return {
          ok: true,
          value: {
            electionId: input.electionId,
            officesCast: prior.officesCount,
            alreadyRecorded: true,
          } satisfies CastBallotResult,
        };
      }

      if (record.status !== "published") {
        return conflict("Voting is not open for this election.");
      }
      const at = now();
      if (electionWindowState(record.opensAt, record.closesAt, at) !== "open") {
        return conflict(
          at < new Date(record.opensAt)
            ? "Voting has not opened yet for this election."
            : "Voting has closed for this election.",
        );
      }

      const offices = await repo.listOffices(record.id);
      const voted = new Set(await repo.participationOfficeIds(record.id, user.id));
      for (const choice of choices) {
        const office = offices.find((o) => o.id === choice.officeId);
        if (!office) return validation({ choices: "One of those offices is not in this election." });
        if (!isEligibleForOffice(user.role, user.level, office.eligibilityLevel)) {
          return forbidden();
        }
        const candidate = office.candidates.find((c) => c.id === choice.candidateId);
        if (!candidate || candidate.withdrawn) {
          return validation({ choices: "One of those candidates is not on the ballot." });
        }
        if (voted.has(choice.officeId)) {
          return conflict("You have already voted for one of these offices.");
        }
      }

      const castHour = truncateToHour(at);
      const event = audit(
        user.id,
        "election.ballot_cast",
        "election",
        record.id,
        { officesCast: choices.length },
        castHour,
      );
      try {
        await repo.castBallot({
          electionId: record.id,
          voterId: user.id,
          choices: choices.map((choice) => ({ ...choice, ballotId: newId() })),
          castHour,
          idempotencyKeyHash: keyHash,
          payloadHmac,
          audit: event,
        });
        await mirror(event);
        return {
          ok: true,
          value: {
            electionId: record.id,
            officesCast: choices.length,
            alreadyRecorded: false,
          } satisfies CastBallotResult,
        };
      } catch (error) {
        // Concurrent duplicate submission: the winner recorded it; if
        // it was this exact submission, answer as a safe retry.
        if (
          error instanceof ModuleConflictError &&
          (error.kind === "duplicate_submission" || error.kind === "already_voted")
        ) {
          const recorded = await repo.findSubmission({
            electionId: input.electionId,
            voterId: user.id,
            idempotencyKeyHash: keyHash,
          });
          if (recorded && timingSafeEqual(recorded.payloadHmac, payloadHmac)) {
            return {
              ok: true,
              value: {
                electionId: input.electionId,
                officesCast: recorded.officesCount,
                alreadyRecorded: true,
              },
            };
          }
        }
        return mapConflict(error) ?? Promise.reject(error);
      }
    },

    async exportResultsCsv(principal, electionId) {
      const resolved = await resolveUser(principal, ["admin"]);
      if (!resolved.ok) return resolved.result;
      if (!isUuid(electionId)) return notFound();
      const record = await repo.getElectionRecord(electionId);
      if (!record) return notFound();
      const [tallies, turnout] = await Promise.all([
        repo.tallies(electionId),
        repo.turnout(electionId),
      ]);
      const rows: (string | number)[][] = [
        ["MyASES election results (aggregate tallies only; no individual choices)"],
        ["Election", record.title],
        ["Status", record.status],
        ["Opens (UTC)", record.opensAt],
        ["Closes (UTC)", record.closesAt],
        ["Results published (UTC)", record.resultsPublishedAt ?? "not published"],
        ["Turnout cast (distinct voters)", turnout.cast],
        ["Turnout eligible (registered students)", turnout.eligible],
        [],
        ["Office", "Candidate", "Votes"],
        ...tallies.map((t: CandidateTally) => [t.officeTitle, t.candidateName, t.votes]),
      ];
      const event = audit(resolved.user.id, "election.results_exported", "election", electionId, {
        tallyRows: tallies.length,
      });
      await repo.insertAudit(event);
      await mirror(event);
      return {
        ok: true,
        value: { filename: "myases-election-results.csv", csv: toCsv(rows) },
      };
    },
  };

  return service;
}
