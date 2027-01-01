/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * PostgreSQL adapter for the auth store (migration 0002).
 *
 * Driver-agnostic on purpose: the caller supplies a `SqlExecutor` (query
 * + transaction) from whichever PostgreSQL driver the deployment settles
 * on (Hyperdrive/pooled driver decision is still open — build plan
 * section 3). Every statement is parameterized; no value is ever
 * interpolated into SQL text. Nothing here claims a provider, opens a
 * connection, or reads DATABASE_URL — factory.ts stays fail-closed until
 * a real executor and mailer are wired in.
 */

import type { AuditEvent } from "../security/audit.ts";
import type { Role } from "../security/roles.ts";
import {
  AuthStoreConflictError,
  type AuthStore,
  type EmailCodeRecord,
  type NewEmailCode,
  type NewRefreshToken,
  type NewUser,
  type RefreshTokenRecord,
  type StudentRow,
  type UserRecord,
  type UserStatus,
} from "./store.ts";

/**
 * Minimal executor the adapter needs. `query` returns row objects with
 * snake_case column names as selected. `transaction` must roll back when
 * the callback throws and commit otherwise.
 */
export interface SqlExecutor {
  query<T extends Record<string, unknown>>(text: string, params: unknown[]): Promise<T[]>;
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}

type Row = Record<string, unknown>;

function asDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}
function asNullableDate(value: unknown): Date | null {
  return value === null || value === undefined ? null : asDate(value);
}
function asString(value: unknown): string {
  return String(value);
}
function asNullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function mapStudent(row: Row): StudentRow {
  return {
    id: Number(row.id),
    level: asString(row.level),
    fullName: asString(row.full_name),
    regNumber: asNullableString(row.reg_number),
  };
}

function mapUser(row: Row): UserRecord {
  return {
    id: asString(row.id),
    studentId: Number(row.student_id),
    email: asString(row.email),
    phone: asNullableString(row.phone),
    signupName: asString(row.signup_name),
    passwordHash: asString(row.password_hash),
    status: asString(row.status) as UserStatus,
    role: asString(row.role) as Role,
    level: asString(row.level),
    displayName: asString(row.display_name),
    createdAt: asDate(row.created_at),
    verifiedAt: asNullableDate(row.verified_at),
  };
}

function mapCode(row: Row): EmailCodeRecord {
  return {
    id: asString(row.id),
    userId: asString(row.user_id),
    purpose: "signup_verify",
    codeHash: asString(row.code_hash),
    codeSalt: asString(row.code_salt),
    expiresAt: asDate(row.expires_at),
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    createdAt: asDate(row.created_at),
    usedAt: asNullableDate(row.used_at),
    invalidatedAt: asNullableDate(row.invalidated_at),
  };
}

function mapRefreshToken(row: Row): RefreshTokenRecord {
  return {
    id: asString(row.id),
    userId: asString(row.user_id),
    familyId: asString(row.family_id),
    tokenHash: asString(row.token_hash),
    supersededById: asNullableString(row.superseded_by),
    revokedAt: asNullableDate(row.revoked_at),
    expiresAt: asDate(row.expires_at),
    createdAt: asDate(row.created_at),
    lastUsedAt: asNullableDate(row.last_used_at),
    ipHash: asNullableString(row.ip_hash),
    userAgentHash: asNullableString(row.user_agent_hash),
  };
}

const USER_SELECT = `
  SELECT u.id, u.student_id, u.email, u.phone, u.signup_name,
         u.password_hash, u.status, u.role, u.created_at, u.verified_at,
         s.level AS level, s.full_name AS display_name
    FROM users u
    JOIN students s ON s.id = u.student_id`;

const CODE_SELECT = `
  SELECT id, user_id, code_hash, code_salt, expires_at, attempts,
         max_attempts, created_at, used_at, invalidated_at
    FROM email_codes`;

const REFRESH_SELECT = `
  SELECT id, user_id, family_id, token_hash, superseded_by, revoked_at,
         expires_at, created_at, last_used_at, ip_hash, user_agent_hash
    FROM refresh_tokens`;

/** Map a PostgreSQL unique-violation (23505) to the store conflict type. */
function toConflict(error: unknown): AuthStoreConflictError | null {
  const candidate = error as { code?: unknown; constraint?: unknown; message?: unknown };
  if (candidate?.code !== "23505") return null;
  const detail = `${String(candidate.constraint ?? "")} ${String(candidate.message ?? "")}`;
  if (/student/i.test(detail)) return new AuthStoreConflictError("student");
  if (/email/i.test(detail)) return new AuthStoreConflictError("email");
  return new AuthStoreConflictError("unknown");
}

async function insertCode(
  sql: SqlExecutor,
  userId: string,
  code: NewEmailCode,
): Promise<void> {
  await sql.query(
    `INSERT INTO email_codes
       (id, user_id, purpose, code_hash, code_salt, expires_at,
        max_attempts, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      code.id,
      userId,
      code.purpose,
      code.codeHash,
      code.codeSalt,
      code.expiresAt.toISOString(),
      code.maxAttempts,
      code.createdAt.toISOString(),
    ],
  );
}

async function insertRefreshToken(
  sql: SqlExecutor,
  token: NewRefreshToken,
): Promise<void> {
  await sql.query(
    `INSERT INTO refresh_tokens
       (id, user_id, family_id, token_hash, expires_at, created_at,
        ip_hash, user_agent_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      token.id,
      token.userId,
      token.familyId,
      token.tokenHash,
      token.expiresAt.toISOString(),
      token.createdAt.toISOString(),
      token.ipHash,
      token.userAgentHash,
    ],
  );
}

export function createPostgresAuthStore(sql: SqlExecutor): AuthStore {
  async function findUser(where: string, params: unknown[]): Promise<UserRecord | null> {
    const rows = await sql.query(`${USER_SELECT} WHERE ${where}`, params);
    return rows[0] ? mapUser(rows[0]) : null;
  }

  return {
    async findStudentByRegNumber(regNumber) {
      // Reg number alone (students_reg_number_idx); level/name come from
      // the matched seeded row. Earliest row wins for duplicated numbers.
      const rows = await sql.query(
        `SELECT id, level, full_name, reg_number
           FROM students
          WHERE reg_number = $1
          ORDER BY id ASC
          LIMIT 1`,
        [regNumber],
      );
      return rows[0] ? mapStudent(rows[0]) : null;
    },

    findUserByEmail: (email) => findUser("u.email = $1", [email]),
    findUserByStudentId: (studentId) => findUser("u.student_id = $1", [studentId]),
    findUserById: (id) => findUser("u.id = $1", [id]),

    async createUserWithCode(user: NewUser, code: NewEmailCode) {
      try {
        return await sql.transaction(async (tx) => {
          const rows = await tx.query(
            `INSERT INTO users
               (student_id, email, phone, signup_name, password_hash, status)
             VALUES ($1, $2, $3, $4, $5, 'email_unverified')
             RETURNING id`,
            [user.studentId, user.email, user.phone, user.signupName, user.passwordHash],
          );
          const userId = asString(rows[0].id);
          await insertCode(tx, userId, code);
          const created = await tx.query(`${USER_SELECT} WHERE u.id = $1`, [userId]);
          return mapUser(created[0]);
        });
      } catch (error) {
        throw toConflict(error) ?? error;
      }
    },

    async getLatestEmailCode(userId) {
      const rows = await sql.query(
        `${CODE_SELECT}
          WHERE user_id = $1 AND purpose = 'signup_verify'
          ORDER BY created_at DESC
          LIMIT 1`,
        [userId],
      );
      return rows[0] ? mapCode(rows[0]) : null;
    },

    async getActiveEmailCode(userId) {
      const rows = await sql.query(
        `${CODE_SELECT}
          WHERE user_id = $1 AND purpose = 'signup_verify'
            AND used_at IS NULL AND invalidated_at IS NULL
          ORDER BY created_at DESC
          LIMIT 1`,
        [userId],
      );
      return rows[0] ? mapCode(rows[0]) : null;
    },

    async replaceEmailCode(userId, code) {
      await sql.transaction(async (tx) => {
        await tx.query(
          `UPDATE email_codes
              SET invalidated_at = NOW()
            WHERE user_id = $1 AND purpose = 'signup_verify'
              AND used_at IS NULL AND invalidated_at IS NULL`,
          [userId],
        );
        await insertCode(tx, userId, code);
      });
    },

    async recordEmailCodeAttempt(codeId) {
      const rows = await sql.query(
        `UPDATE email_codes SET attempts = attempts + 1
          WHERE id = $1
          RETURNING attempts`,
        [codeId],
      );
      return rows[0] ? Number(rows[0].attempts) : 0;
    },

    async markEmailVerified(userId, codeId, at) {
      return sql.transaction(async (tx) => {
        const consumed = await tx.query(
          `UPDATE email_codes SET used_at = $2
            WHERE id = $1 AND user_id = $3
              AND used_at IS NULL AND invalidated_at IS NULL
            RETURNING id`,
          [codeId, at.toISOString(), userId],
        );
        if (consumed.length === 0) return false;
        const updated = await tx.query(
          `UPDATE users
              SET status = 'active', verified_at = $2, updated_at = $2
            WHERE id = $1 AND status = 'email_unverified'
            RETURNING id`,
          [userId, at.toISOString()],
        );
        if (updated.length === 0) {
          // Roll the code consumption back with the transaction.
          throw new Error("user was not email_unverified at verify time");
        }
        return true;
      }).catch((error: unknown) => {
        if (error instanceof Error && error.message.includes("not email_unverified")) {
          return false;
        }
        throw error;
      });
    },

    async updatePasswordHash(userId, passwordHash) {
      await sql.query(
        `UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`,
        [userId, passwordHash],
      );
    },

    createRefreshToken: (token) => insertRefreshToken(sql, token),

    async findRefreshTokenByHash(tokenHash) {
      const rows = await sql.query(`${REFRESH_SELECT} WHERE token_hash = $1`, [tokenHash]);
      return rows[0] ? mapRefreshToken(rows[0]) : null;
    },

    async rotateRefreshToken(oldTokenId, successor, at) {
      try {
        return await sql.transaction(async (tx) => {
          // Successor first: superseded_by references it.
          await insertRefreshToken(tx, successor);
          const updated = await tx.query(
            `UPDATE refresh_tokens
                SET superseded_by = $2, last_used_at = $3
              WHERE id = $1
                AND superseded_by IS NULL
                AND revoked_at IS NULL
                AND expires_at > $3
              RETURNING id`,
            [oldTokenId, successor.id, at.toISOString()],
          );
          if (updated.length === 0) {
            throw new Error("refresh token no longer rotatable");
          }
          return true;
        });
      } catch (error) {
        if (error instanceof Error && error.message.includes("no longer rotatable")) {
          return false;
        }
        throw error;
      }
    },

    async revokeRefreshFamily(familyId, at) {
      await sql.query(
        `UPDATE refresh_tokens SET revoked_at = $2
          WHERE family_id = $1 AND revoked_at IS NULL`,
        [familyId, at.toISOString()],
      );
    },

    async revokeAllRefreshTokens(userId, at) {
      await sql.query(
        `UPDATE refresh_tokens SET revoked_at = $2
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId, at.toISOString()],
      );
    },

    async insertAudit(event: AuditEvent) {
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
    },
  };
}
