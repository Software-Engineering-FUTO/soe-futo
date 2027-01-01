/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * PostgreSQL dues + e-voting repository (migrations 0007/0008).
 *
 * Driver-agnostic like the auth/portal adapters: the caller supplies
 * a SqlExecutor. Every value is a bound parameter. Mutations run in
 * one transaction together with their audit_log row, so partial
 * state cannot land: a failed audit insert rolls the change back.
 * Preconditions are re-checked with conditional UPDATEs / SELECT
 * ... FOR UPDATE inside the transaction (competing writers cannot
 * both win); unique constraints are the backstop and map 23505 to
 * typed ModuleConflictErrors.
 *
 * Ballot casting inserts participation + ballots + idempotency
 * record + audit in ONE transaction. Ballot rows contain no voter
 * reference (see 0008_elections.sql). Errors propagate; there is no
 * sample fallback.
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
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
  type OutstandingRow,
  type ReconciliationLevelTotal,
} from "./types.ts";

type Row = Record<string, unknown>;

function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}
function nullableStr(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}
function num(value: unknown): number {
  return Number(value ?? 0);
}
function iso(value: unknown): string {
  if (value === null || value === undefined) return "";
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}
function nullableIso(value: unknown): string | null {
  const v = nullableStr(value);
  return v === null ? null : iso(v);
}
function strArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    // Postgres text[] literal fallback: {100L,200L}
    return value.replace(/^\{|\}$/g, "").split(",").filter(Boolean);
  }
  return [];
}

function mapUserSummary(row: Row): ModuleUserSummary {
  return {
    id: str(row.id),
    email: str(row.email),
    phone: nullableStr(row.phone),
    displayName: str(row.display_name),
    level: nullableStr(row.level) as Level | null,
    role: str(row.role) as ModuleUserSummary["role"],
    status: str(row.status),
  };
}

function mapDuesItem(row: Row): DuesItem {
  return {
    id: str(row.id),
    name: str(row.name),
    description: str(row.description),
    amountKobo: num(row.amount_kobo),
    applicableLevels: strArray(row.applicable_levels) as Level[],
    deadline: iso(row.deadline),
    paymentInstructions: str(row.payment_instructions),
    isActive: row.is_active === true,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapPayment(row: Row): DuesPaymentRecord {
  return {
    id: str(row.id),
    duesItemId: str(row.dues_item_id),
    itemName: str(row.item_name),
    payerId: str(row.payer_id),
    payerName: str(row.payer_name),
    payerLevel: nullableStr(row.payer_level) as Level | null,
    amountKobo: num(row.amount_kobo),
    reference: str(row.reference),
    note: str(row.note),
    hasEvidence: row.evidence_object_key !== null && row.evidence_object_key !== undefined,
    status: str(row.status) as DuesPaymentRecord["status"],
    submittedAt: iso(row.submitted_at),
    decidedAt: nullableIso(row.decided_at),
    rejectionReason: nullableStr(row.rejection_reason),
    evidenceBucket: nullableStr(row.evidence_bucket),
    evidenceObjectKey: nullableStr(row.evidence_object_key),
    evidenceContentType: nullableStr(row.evidence_content_type),
    evidenceSizeBytes:
      row.evidence_size_bytes === null || row.evidence_size_bytes === undefined
        ? null
        : num(row.evidence_size_bytes),
    evidenceChecksum: nullableStr(row.evidence_checksum),
    decidedBy: nullableStr(row.decided_by),
  };
}

function mapReceipt(row: Row): DuesReceipt {
  return {
    id: str(row.id),
    paymentId: str(row.payment_id),
    duesItemId: str(row.dues_item_id),
    itemName: str(row.item_name),
    payerId: str(row.payer_id),
    payerName: str(row.payer_name),
    payerLevel: nullableStr(row.payer_level) as Level | null,
    receiptNumber: str(row.receipt_number),
    amountKobo: num(row.amount_kobo),
    reference: str(row.reference),
    confirmedByName: nullableStr(row.confirmed_by_name),
    issuedAt: iso(row.issued_at),
  };
}

function mapElection(row: Row): ElectionRecord {
  return {
    id: str(row.id),
    title: str(row.title),
    description: str(row.description),
    rules: str(row.rules),
    status: str(row.status) as ElectionRecord["status"],
    opensAt: iso(row.opens_at),
    closesAt: iso(row.closes_at),
    resultsPublishedAt: nullableIso(row.results_published_at),
    voidReason: nullableStr(row.void_reason),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapCandidate(row: Row): ElectionCandidate {
  return {
    id: str(row.id),
    officeId: str(row.office_id),
    name: str(row.name),
    manifesto: str(row.manifesto),
    sortOrder: num(row.sort_order),
    withdrawn: row.withdrawn_at !== null && row.withdrawn_at !== undefined,
  };
}

const USER_SELECT = `
  SELECT u.id, u.email, u.phone, u.role, u.status,
         s.level AS level, s.full_name AS display_name
    FROM users u
    JOIN students s ON s.id = u.student_id`;

const DUES_ITEM_SELECT = `
  SELECT id, name, description, amount_kobo, applicable_levels, deadline,
         payment_instructions, is_active, created_at, updated_at
    FROM dues_items`;

const PAYMENT_SELECT = `
  SELECT p.id, p.dues_item_id, i.name AS item_name, p.payer_id,
         s.full_name AS payer_name, s.level AS payer_level,
         p.amount_kobo, p.reference, p.note,
         p.evidence_bucket, p.evidence_object_key, p.evidence_content_type,
         p.evidence_size_bytes, p.evidence_checksum,
         p.status, p.submitted_at, p.decided_by, p.decided_at,
         p.rejection_reason
    FROM dues_payments p
    JOIN dues_items i ON i.id = p.dues_item_id
    JOIN users u ON u.id = p.payer_id
    JOIN students s ON s.id = u.student_id`;

const RECEIPT_SELECT = `
  SELECT r.id, r.payment_id, r.dues_item_id, i.name AS item_name,
         r.payer_id, s.full_name AS payer_name, s.level AS payer_level,
         r.receipt_number, r.amount_kobo, r.reference,
         cs.full_name AS confirmed_by_name, r.issued_at
    FROM dues_receipts r
    JOIN dues_items i ON i.id = r.dues_item_id
    JOIN users u ON u.id = r.payer_id
    JOIN students s ON s.id = u.student_id
    LEFT JOIN users cu ON cu.id = r.confirmed_by
    LEFT JOIN students cs ON cs.id = cu.student_id`;

const ELECTION_SELECT = `
  SELECT id, title, description, rules, status, opens_at, closes_at,
         results_published_at, void_reason, created_at, updated_at
    FROM elections`;

async function insertAudit(
  sql: SqlExecutor,
  event: import("../security/audit.ts").AuditEvent,
): Promise<void> {
  await sql.query(
    `INSERT INTO audit_log (actor, action, target_type, target_id, metadata, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      event.actor,
      event.action,
      event.targetType ?? null,
      event.targetId ?? null,
      JSON.stringify(event.metadata),
      event.at,
    ],
  );
}

function uniqueViolationKind(error: unknown): string | null {
  const candidate = error as { code?: unknown; constraint?: unknown; message?: unknown };
  if (candidate?.code !== "23505") return null;
  return `${String(candidate.constraint ?? "")} ${String(candidate.message ?? "")}`;
}

export function createPostgresDuesVotingRepository(
  executor: SqlExecutor,
): DuesVotingRepository {
  return {
    source: "database",

    async getUserSummary(userId) {
      const rows = await executor.query<Row>(`${USER_SELECT} WHERE u.id = $1`, [userId]);
      return rows[0] ? mapUserSummary(rows[0]) : null;
    },

    /* ---------------- Dues ---------------- */

    async listDuesItems(includeInactive) {
      const rows = await executor.query<Row>(
        `${DUES_ITEM_SELECT}
          WHERE deleted_at IS NULL ${includeInactive ? "" : "AND is_active"}
          ORDER BY deadline ASC, id ASC`,
        [],
      );
      return rows.map(mapDuesItem);
    },

    async getDuesItem(itemId) {
      const rows = await executor.query<Row>(
        `${DUES_ITEM_SELECT} WHERE id = $1 AND deleted_at IS NULL`,
        [itemId],
      );
      return rows[0] ? mapDuesItem(rows[0]) : null;
    },

    async createDuesItem({ id, fields, createdBy, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO dues_items
             (id, name, description, amount_kobo, applicable_levels, deadline,
              payment_instructions, is_active, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, name, description, amount_kobo, applicable_levels,
                     deadline, payment_instructions, is_active,
                     created_at, updated_at`,
          [
            id, fields.name, fields.description, fields.amountKobo,
            fields.applicableLevels, fields.deadline,
            fields.paymentInstructions, fields.isActive, createdBy,
          ],
        );
        await insertAudit(tx, audit);
        return mapDuesItem(rows[0]);
      });
    },

    async updateDuesItem({ itemId, fields, audit, at }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `UPDATE dues_items
              SET name = $2, description = $3, amount_kobo = $4,
                  applicable_levels = $5, deadline = $6,
                  payment_instructions = $7, is_active = $8, updated_at = $9
            WHERE id = $1 AND deleted_at IS NULL
            RETURNING id, name, description, amount_kobo, applicable_levels,
                      deadline, payment_instructions, is_active,
                      created_at, updated_at`,
          [
            itemId, fields.name, fields.description, fields.amountKobo,
            fields.applicableLevels, fields.deadline,
            fields.paymentInstructions, fields.isActive, at.toISOString(),
          ],
        );
        if (!rows[0]) throw new ModuleConflictError("not_found", "dues item not found");
        await insertAudit(tx, audit);
        return mapDuesItem(rows[0]);
      });
    },

    async listPaymentsForPayer(payerId) {
      const rows = await executor.query<Row>(
        `${PAYMENT_SELECT} WHERE p.payer_id = $1
          ORDER BY p.submitted_at DESC, p.id DESC`,
        [payerId],
      );
      return rows.map(mapPayment);
    },

    async listPendingPayments() {
      const rows = await executor.query<Row>(
        `${PAYMENT_SELECT} WHERE p.status = 'pending'
          ORDER BY p.submitted_at ASC, p.id ASC`,
        [],
      );
      return rows.map(mapPayment);
    },

    async getPaymentRecord(paymentId) {
      const rows = await executor.query<Row>(`${PAYMENT_SELECT} WHERE p.id = $1`, [paymentId]);
      return rows[0] ? mapPayment(rows[0]) : null;
    },

    async paymentTotalsFor(payerId, duesItemId) {
      const rows = await executor.query<Row>(
        `SELECT
           COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'confirmed'), 0) AS confirmed_kobo,
           COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'pending'), 0) AS pending_kobo
         FROM dues_payments
        WHERE payer_id = $1 AND dues_item_id = $2`,
        [payerId, duesItemId],
      );
      return {
        confirmedKobo: num(rows[0]?.confirmed_kobo),
        pendingKobo: num(rows[0]?.pending_kobo),
      };
    },

    async createPayment({ id, fields, payerId, audit, at }) {
      try {
        return await executor.transaction(async (tx) => {
          // Serialize cap checks per (payer, item): lock the item row,
          // then re-check confirmed + pending + new <= owed.
          const items = await tx.query<Row>(
            `SELECT amount_kobo FROM dues_items
              WHERE id = $1 AND deleted_at IS NULL AND is_active
              FOR UPDATE`,
            [fields.duesItemId],
          );
          if (!items[0]) throw new ModuleConflictError("not_found", "dues item not found");
          const totals = await tx.query<Row>(
            `SELECT COALESCE(SUM(amount_kobo), 0) AS live_kobo
               FROM dues_payments
              WHERE payer_id = $1 AND dues_item_id = $2
                AND status IN ('confirmed', 'pending')`,
            [payerId, fields.duesItemId],
          );
          if (num(totals[0]?.live_kobo) + fields.amountKobo > num(items[0].amount_kobo)) {
            throw new ModuleConflictError("overpayment", "amount exceeds balance");
          }
          await tx.query(
            `INSERT INTO dues_payments
               (id, dues_item_id, payer_id, amount_kobo, reference, note,
                evidence_bucket, evidence_object_key, evidence_content_type,
                evidence_size_bytes, evidence_checksum, status, submitted_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pending', $12)`,
            [
              id, fields.duesItemId, payerId, fields.amountKobo,
              fields.reference, fields.note,
              fields.evidence?.bucket ?? null,
              fields.evidence?.objectKey ?? null,
              fields.evidence?.contentType ?? null,
              fields.evidence?.sizeBytes ?? null,
              fields.evidence?.checksum ?? null,
              at.toISOString(),
            ],
          );
          await insertAudit(tx, audit);
          const rows = await tx.query<Row>(`${PAYMENT_SELECT} WHERE p.id = $1`, [id]);
          return mapPayment(rows[0]);
        });
      } catch (error) {
        const detail = uniqueViolationKind(error);
        if (detail && /dues_payments_live_reference/i.test(detail)) {
          throw new ModuleConflictError("duplicate_reference", "reference already recorded");
        }
        throw error;
      }
    },

    async confirmPayment({ paymentId, actorId, at, receiptId, receiptNumber, audit }) {
      return executor.transaction(async (tx) => {
        const locked = await tx.query<Row>(
          `SELECT p.payer_id, p.dues_item_id, p.amount_kobo, p.reference,
                  p.status, i.amount_kobo AS owed_kobo
             FROM dues_payments p
             JOIN dues_items i ON i.id = p.dues_item_id
            WHERE p.id = $1
            FOR UPDATE OF p`,
          [paymentId],
        );
        if (!locked[0]) throw new ModuleConflictError("not_found", "payment not found");
        if (str(locked[0].status) !== "pending") {
          throw new ModuleConflictError("not_pending", "payment is not pending");
        }
        if (str(locked[0].payer_id) === actorId) {
          throw new ModuleConflictError("not_pending", "payer cannot confirm own payment");
        }
        const totals = await tx.query<Row>(
          `SELECT COALESCE(SUM(amount_kobo), 0) AS confirmed_kobo
             FROM dues_payments
            WHERE payer_id = $1 AND dues_item_id = $2 AND status = 'confirmed'`,
          [str(locked[0].payer_id), str(locked[0].dues_item_id)],
        );
        if (num(totals[0]?.confirmed_kobo) + num(locked[0].amount_kobo) > num(locked[0].owed_kobo)) {
          throw new ModuleConflictError("overpayment", "confirming would exceed the amount owed");
        }
        const updated = await tx.query<Row>(
          `UPDATE dues_payments
              SET status = 'confirmed', decided_by = $2, decided_at = $3,
                  rejection_reason = NULL, updated_at = $3
            WHERE id = $1 AND status = 'pending' AND payer_id <> $2
            RETURNING id`,
          [paymentId, actorId, at.toISOString()],
        );
        if (!updated[0]) throw new ModuleConflictError("not_pending", "payment is not pending");
        await tx.query(
          `INSERT INTO dues_receipts
             (id, payment_id, dues_item_id, payer_id, receipt_number,
              amount_kobo, reference, confirmed_by, issued_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            receiptId, paymentId, str(locked[0].dues_item_id),
            str(locked[0].payer_id), receiptNumber,
            num(locked[0].amount_kobo), str(locked[0].reference),
            actorId, at.toISOString(),
          ],
        );
        await insertAudit(tx, audit);
        const paymentRows = await tx.query<Row>(`${PAYMENT_SELECT} WHERE p.id = $1`, [paymentId]);
        const receiptRows = await tx.query<Row>(
          `${RECEIPT_SELECT} WHERE r.payment_id = $1`,
          [paymentId],
        );
        return { payment: mapPayment(paymentRows[0]), receipt: mapReceipt(receiptRows[0]) };
      });
    },

    async rejectPayment({ paymentId, actorId, at, reason, audit }) {
      return executor.transaction(async (tx) => {
        const updated = await tx.query<Row>(
          `UPDATE dues_payments
              SET status = 'rejected', decided_by = $2, decided_at = $3,
                  rejection_reason = $4, updated_at = $3
            WHERE id = $1 AND status = 'pending' AND payer_id <> $2
            RETURNING id`,
          [paymentId, actorId, at.toISOString(), reason],
        );
        if (!updated[0]) {
          const existing = await tx.query<Row>(
            `SELECT status FROM dues_payments WHERE id = $1`,
            [paymentId],
          );
          if (!existing[0]) throw new ModuleConflictError("not_found", "payment not found");
          throw new ModuleConflictError("not_pending", "payment is not pending");
        }
        await insertAudit(tx, audit);
        const rows = await tx.query<Row>(`${PAYMENT_SELECT} WHERE p.id = $1`, [paymentId]);
        return mapPayment(rows[0]);
      });
    },

    async getReceiptForPayment(paymentId) {
      const rows = await executor.query<Row>(
        `${RECEIPT_SELECT} WHERE r.payment_id = $1`,
        [paymentId],
      );
      return rows[0] ? mapReceipt(rows[0]) : null;
    },

    async listReceiptsForPayer(payerId) {
      const rows = await executor.query<Row>(
        `${RECEIPT_SELECT} WHERE r.payer_id = $1
          ORDER BY r.issued_at DESC, r.id DESC`,
        [payerId],
      );
      return rows.map(mapReceipt);
    },

    async reconciliation() {
      const levelRows = await executor.query<Row>(
        `WITH payers AS (
           SELECT u.id, s.level
             FROM users u
             JOIN students s ON s.id = u.student_id
            WHERE u.status = 'active'
              AND u.role IN ('student', 'class_rep', 'dues_officer')
         ),
         owed AS (
           SELECT p.level, COUNT(DISTINCT p.id) AS students,
                  COALESCE(SUM(i.amount_kobo), 0) AS owed_kobo
             FROM payers p
             LEFT JOIN dues_items i
               ON i.deleted_at IS NULL AND i.is_active
              AND p.level = ANY (i.applicable_levels)
            GROUP BY p.level
         ),
         paid AS (
           SELECT s.level,
                  COALESCE(SUM(dp.amount_kobo) FILTER (WHERE dp.status = 'confirmed'), 0) AS confirmed_kobo,
                  COALESCE(SUM(dp.amount_kobo) FILTER (WHERE dp.status = 'pending'), 0) AS pending_kobo
             FROM dues_payments dp
             JOIN users u ON u.id = dp.payer_id
             JOIN students s ON s.id = u.student_id
            GROUP BY s.level
         )
         SELECT o.level, o.students, o.owed_kobo,
                COALESCE(p.confirmed_kobo, 0) AS confirmed_kobo,
                COALESCE(p.pending_kobo, 0) AS pending_kobo
           FROM owed o
           LEFT JOIN paid p ON p.level = o.level
          ORDER BY o.level ASC`,
        [],
      );
      const levels: ReconciliationLevelTotal[] = levelRows.map((row) => ({
        level: str(row.level) as Level,
        students: num(row.students),
        owedKobo: num(row.owed_kobo),
        confirmedPaidKobo: num(row.confirmed_kobo),
        pendingKobo: num(row.pending_kobo),
        outstandingKobo: Math.max(0, num(row.owed_kobo) - num(row.confirmed_kobo)),
      }));
      const outstandingRows = await executor.query<Row>(
        `SELECT u.id AS user_id, s.full_name AS display_name, s.level,
                i.id AS dues_item_id, i.name AS item_name,
                i.amount_kobo AS owed_kobo, i.deadline,
                COALESCE(SUM(dp.amount_kobo) FILTER (WHERE dp.status = 'confirmed'), 0) AS confirmed_kobo,
                COALESCE(SUM(dp.amount_kobo) FILTER (WHERE dp.status = 'pending'), 0) AS pending_kobo
           FROM users u
           JOIN students s ON s.id = u.student_id
           JOIN dues_items i
             ON i.deleted_at IS NULL AND i.is_active
            AND s.level = ANY (i.applicable_levels)
           LEFT JOIN dues_payments dp
             ON dp.payer_id = u.id AND dp.dues_item_id = i.id
          WHERE u.status = 'active'
            AND u.role IN ('student', 'class_rep', 'dues_officer')
          GROUP BY u.id, s.full_name, s.level, i.id, i.name, i.amount_kobo, i.deadline
         HAVING i.amount_kobo
                - COALESCE(SUM(dp.amount_kobo) FILTER (WHERE dp.status = 'confirmed'), 0) > 0
          ORDER BY s.level ASC, s.full_name ASC, i.deadline ASC, i.id ASC`,
        [],
      );
      const outstanding: OutstandingRow[] = outstandingRows.map((row) => ({
        userId: str(row.user_id),
        displayName: str(row.display_name),
        level: str(row.level) as Level,
        duesItemId: str(row.dues_item_id),
        itemName: str(row.item_name),
        owedKobo: num(row.owed_kobo),
        confirmedPaidKobo: num(row.confirmed_kobo),
        pendingKobo: num(row.pending_kobo),
        balanceKobo: Math.max(0, num(row.owed_kobo) - num(row.confirmed_kobo)),
        deadline: iso(row.deadline),
      }));
      return { levels, outstanding };
    },

    /* ---------------- Elections ---------------- */

    async listElectionRecords(includeDrafts) {
      const rows = await executor.query<Row>(
        `${ELECTION_SELECT}
          WHERE deleted_at IS NULL ${includeDrafts ? "" : "AND status <> 'draft'"}
          ORDER BY opens_at DESC, id DESC`,
        [],
      );
      return rows.map(mapElection);
    },

    async getElectionRecord(electionId) {
      const rows = await executor.query<Row>(
        `${ELECTION_SELECT} WHERE id = $1 AND deleted_at IS NULL`,
        [electionId],
      );
      return rows[0] ? mapElection(rows[0]) : null;
    },

    async listOffices(electionId) {
      const officeRows = await executor.query<Row>(
        `SELECT o.id, o.election_id, o.title, o.eligibility_level, o.sort_order,
                (SELECT COUNT(*) FROM election_participation ep
                  WHERE ep.office_id = o.id) AS turnout_cast
           FROM election_offices o
          WHERE o.election_id = $1 AND o.deleted_at IS NULL
          ORDER BY o.sort_order ASC, o.id ASC`,
        [electionId],
      );
      if (officeRows.length === 0) return [];
      const candidateRows = await executor.query<Row>(
        `SELECT id, office_id, name, manifesto, sort_order, withdrawn_at
           FROM election_candidates
          WHERE office_id = ANY ($1) AND deleted_at IS NULL
          ORDER BY sort_order ASC, id ASC`,
        [officeRows.map((row) => str(row.id))],
      );
      const byOffice = new Map<string, ElectionCandidate[]>();
      for (const row of candidateRows) {
        const candidate = mapCandidate(row);
        const list = byOffice.get(candidate.officeId) ?? [];
        list.push(candidate);
        byOffice.set(candidate.officeId, list);
      }
      return officeRows.map((row) => ({
        id: str(row.id),
        electionId: str(row.election_id),
        title: str(row.title),
        eligibilityLevel: nullableStr(row.eligibility_level) as Level | null,
        sortOrder: num(row.sort_order),
        candidates: byOffice.get(str(row.id)) ?? [],
        turnoutCast: num(row.turnout_cast),
      }));
    },

    async participationOfficeIds(electionId, voterId) {
      const rows = await executor.query<Row>(
        `SELECT office_id FROM election_participation
          WHERE election_id = $1 AND voter_id = $2`,
        [electionId, voterId],
      );
      return rows.map((row) => str(row.office_id));
    },

    async turnout(electionId) {
      const rows = await executor.query<Row>(
        `SELECT
           (SELECT COUNT(DISTINCT voter_id) FROM election_participation
             WHERE election_id = $1) AS cast_count,
           (SELECT COUNT(DISTINCT u.id)
              FROM users u
              JOIN students s ON s.id = u.student_id
              JOIN election_offices o
                ON o.election_id = $1 AND o.deleted_at IS NULL
               AND (o.eligibility_level IS NULL OR o.eligibility_level = s.level)
             WHERE u.status = 'active' AND u.role IN ('student', 'class_rep')
           ) AS eligible_count`,
        [electionId],
      );
      return {
        cast: num(rows[0]?.cast_count),
        eligible: num(rows[0]?.eligible_count),
      };
    },

    async tallies(electionId) {
      const rows = await executor.query<Row>(
        `SELECT c.id AS candidate_id, c.name AS candidate_name,
                o.id AS office_id, o.title AS office_title,
                COUNT(b.id) AS votes
           FROM election_offices o
           JOIN election_candidates c
             ON c.office_id = o.id AND c.deleted_at IS NULL
           LEFT JOIN ballots b
             ON b.candidate_id = c.id AND b.office_id = o.id
            AND b.election_id = o.election_id
          WHERE o.election_id = $1 AND o.deleted_at IS NULL
          GROUP BY c.id, c.name, c.sort_order, o.id, o.title, o.sort_order
          ORDER BY o.sort_order ASC, o.id ASC, c.sort_order ASC, c.id ASC`,
        [electionId],
      );
      return rows.map((row) => ({
        candidateId: str(row.candidate_id),
        candidateName: str(row.candidate_name),
        officeId: str(row.office_id),
        officeTitle: str(row.office_title),
        votes: num(row.votes),
      })) satisfies CandidateTally[];
    },

    async findSubmission({ electionId, voterId, idempotencyKeyHash }) {
      const rows = await executor.query<Row>(
        `SELECT payload_hmac, offices_count FROM ballot_submissions
          WHERE election_id = $1 AND voter_id = $2 AND idempotency_key_hash = $3`,
        [electionId, voterId, idempotencyKeyHash],
      );
      if (!rows[0]) return null;
      return {
        payloadHmac: str(rows[0].payload_hmac),
        officesCount: num(rows[0].offices_count),
      };
    },

    async createElection({ id, fields, offices, createdBy, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO elections
             (id, title, description, rules, status, opens_at, closes_at, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, title, description, rules, status, opens_at, closes_at,
                     results_published_at, void_reason, created_at, updated_at`,
          [
            id, fields.title, fields.description, fields.rules, fields.status,
            fields.opensAt, fields.closesAt, createdBy,
          ],
        );
        for (const office of offices) {
          await tx.query(
            `INSERT INTO election_offices
               (id, election_id, title, eligibility_level, sort_order)
             VALUES ($1, $2, $3, $4, $5)`,
            [office.id, id, office.title, office.eligibilityLevel, office.sortOrder],
          );
          for (const candidate of office.candidates) {
            await tx.query(
              `INSERT INTO election_candidates
                 (id, office_id, name, manifesto, sort_order)
               VALUES ($1, $2, $3, $4, $5)`,
              [candidate.id, office.id, candidate.name, candidate.manifesto, candidate.sortOrder],
            );
          }
        }
        await insertAudit(tx, audit);
        return mapElection(rows[0]);
      });
    },

    async updateElection({ electionId, fields, audit, at }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `UPDATE elections
              SET title = $2, description = $3, rules = $4,
                  opens_at = $5, closes_at = $6, updated_at = $7
            WHERE id = $1 AND deleted_at IS NULL
              AND status <> 'voided' AND results_published_at IS NULL
            RETURNING id, title, description, rules, status, opens_at, closes_at,
                      results_published_at, void_reason, created_at, updated_at`,
          [
            electionId, fields.title, fields.description, fields.rules,
            fields.opensAt, fields.closesAt, at.toISOString(),
          ],
        );
        if (!rows[0]) throw new ModuleConflictError("not_found", "election not editable");
        await insertAudit(tx, audit);
        return mapElection(rows[0]);
      });
    },

    async setElectionStatus({ electionId, status, actorId, at, voidReason, audit }) {
      return executor.transaction(async (tx) => {
        const rows =
          status === "published"
            ? await tx.query<Row>(
                `UPDATE elections SET status = 'published', updated_at = $2
                  WHERE id = $1 AND deleted_at IS NULL AND status = 'draft'
                  RETURNING id, title, description, rules, status, opens_at,
                            closes_at, results_published_at, void_reason,
                            created_at, updated_at`,
                [electionId, at.toISOString()],
              )
            : await tx.query<Row>(
                `UPDATE elections
                    SET status = 'voided', voided_at = $3, voided_by = $2,
                        void_reason = $4, updated_at = $3
                  WHERE id = $1 AND deleted_at IS NULL AND status <> 'voided'
                  RETURNING id, title, description, rules, status, opens_at,
                            closes_at, results_published_at, void_reason,
                            created_at, updated_at`,
                [electionId, actorId, at.toISOString(), voidReason ?? null],
              );
        if (!rows[0]) {
          throw new ModuleConflictError(
            status === "published" ? "not_draft" : "not_found",
            "election status cannot change that way",
          );
        }
        await insertAudit(tx, audit);
        return mapElection(rows[0]);
      });
    },

    async publishResults({ electionId, actorId, at, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `UPDATE elections
              SET results_published_at = $3, results_published_by = $2,
                  updated_at = $3
            WHERE id = $1 AND deleted_at IS NULL AND status = 'published'
              AND results_published_at IS NULL AND closes_at <= $3
            RETURNING id, title, description, rules, status, opens_at,
                      closes_at, results_published_at, void_reason,
                      created_at, updated_at`,
          [electionId, actorId, at.toISOString()],
        );
        if (!rows[0]) {
          throw new ModuleConflictError("window_closed", "results cannot be published yet");
        }
        await insertAudit(tx, audit);
        return mapElection(rows[0]);
      });
    },

    async addOffice({ id, electionId, title, eligibilityLevel, sortOrder, candidates, audit }) {
      return executor.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO election_offices
             (id, election_id, title, eligibility_level, sort_order)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, electionId, title, eligibilityLevel, sortOrder],
        );
        for (const candidate of candidates) {
          await tx.query(
            `INSERT INTO election_candidates
               (id, office_id, name, manifesto, sort_order)
             VALUES ($1, $2, $3, $4, $5)`,
            [candidate.id, id, candidate.name, candidate.manifesto, candidate.sortOrder],
          );
        }
        await insertAudit(tx, audit);
        return {
          id,
          electionId,
          title,
          eligibilityLevel,
          sortOrder,
          candidates: candidates.map((candidate) => ({
            id: candidate.id,
            officeId: id,
            name: candidate.name,
            manifesto: candidate.manifesto,
            sortOrder: candidate.sortOrder,
            withdrawn: false,
          })),
          turnoutCast: 0,
        } satisfies OfficeRecord;
      });
    },

    async addCandidate({ id, officeId, name, manifesto, sortOrder, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `INSERT INTO election_candidates (id, office_id, name, manifesto, sort_order)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, office_id, name, manifesto, sort_order, withdrawn_at`,
          [id, officeId, name, manifesto, sortOrder],
        );
        await insertAudit(tx, audit);
        return mapCandidate(rows[0]);
      });
    },

    async withdrawCandidate({ candidateId, at, audit }) {
      return executor.transaction(async (tx) => {
        const rows = await tx.query<Row>(
          `UPDATE election_candidates
              SET withdrawn_at = $2, updated_at = $2
            WHERE id = $1 AND deleted_at IS NULL AND withdrawn_at IS NULL
            RETURNING id, office_id, name, manifesto, sort_order, withdrawn_at`,
          [candidateId, at.toISOString()],
        );
        if (!rows[0]) throw new ModuleConflictError("not_found", "candidate not found");
        await insertAudit(tx, audit);
        return mapCandidate(rows[0]);
      });
    },

    async castBallot({
      electionId,
      voterId,
      choices,
      castHour,
      idempotencyKeyHash,
      payloadHmac,
      audit,
    }) {
      try {
        await executor.transaction(async (tx) => {
          // Re-check the window inside the transaction with server
          // time from the database clock, so a window change or a
          // slow request cannot slip a ballot in after close.
          const elections = await tx.query<Row>(
            `SELECT status FROM elections
              WHERE id = $1 AND deleted_at IS NULL
                AND status = 'published'
                AND opens_at <= NOW() AND closes_at > NOW()
              FOR SHARE`,
            [electionId],
          );
          if (!elections[0]) {
            throw new ModuleConflictError("window_closed", "voting is not open");
          }
          await tx.query(
            `INSERT INTO ballot_submissions
               (election_id, voter_id, idempotency_key_hash, payload_hmac,
                offices_count, cast_hour)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              electionId, voterId, idempotencyKeyHash, payloadHmac,
              choices.length, castHour.toISOString(),
            ],
          );
          for (const choice of choices) {
            await tx.query(
              `INSERT INTO election_participation
                 (election_id, office_id, voter_id, cast_hour)
               VALUES ($1, $2, $3, $4)`,
              [electionId, choice.officeId, voterId, castHour.toISOString()],
            );
          }
          for (const choice of choices) {
            // No voter reference on ballot rows. Ever.
            await tx.query(
              `INSERT INTO ballots (id, election_id, office_id, candidate_id, cast_hour)
               VALUES ($1, $2, $3, $4, $5)`,
              [choice.ballotId, electionId, choice.officeId, choice.candidateId, castHour.toISOString()],
            );
          }
          await insertAudit(tx, audit);
        });
      } catch (error) {
        const detail = uniqueViolationKind(error);
        if (detail && /ballot_submissions/i.test(detail)) {
          throw new ModuleConflictError("duplicate_submission", "submission already recorded");
        }
        if (detail && /election_participation/i.test(detail)) {
          throw new ModuleConflictError("already_voted", "already voted for an office");
        }
        throw error;
      }
    },

    async insertAudit(event) {
      await insertAudit(executor, event);
    },
  };
}
