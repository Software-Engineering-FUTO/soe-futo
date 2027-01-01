/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Storage contract for the auth core (spec/auth.md section 7).
 *
 * The service depends only on this interface. `postgres-store.ts` is the
 * PostgreSQL adapter; tests use an in-memory fake. No provider or driver
 * is chosen here — the adapter takes an executor supplied by whoever
 * wires the real database (see factory.ts, which fails closed until then).
 *
 * Implementations must preserve these invariants atomically (single
 * statement or transaction), because the service cannot:
 * - one account per class-list row and per email (unique constraints);
 * - at most one live email code per user (replace invalidates the old);
 * - code attempt increments are not lost under concurrency;
 * - refresh rotation supersedes the old token exactly once;
 * - verify flips user + consumes code together.
 */

import type { AuditEvent } from "../security/audit.ts";
import type { Role } from "../security/roles.ts";

export type UserStatus = "email_unverified" | "active" | "suspended";

/** A class-list row from `students` (migration 0001). */
export interface StudentRow {
  id: number;
  level: string;
  fullName: string;
  regNumber: string | null;
}

export interface UserRecord {
  id: string;
  studentId: number;
  /** Normalized: trimmed, lowercased. */
  email: string;
  phone: string | null;
  /** Seeded class-list name copied at signup; never client-supplied. */
  signupName: string;
  passwordHash: string;
  status: UserStatus;
  role: Role;
  /** From the linked class-list row, never from client input. */
  level: string;
  /** Class-list full name; the display name defaults to this. */
  displayName: string;
  createdAt: Date;
  verifiedAt: Date | null;
}

export interface EmailCodeRecord {
  id: string;
  userId: string;
  purpose: "signup_verify";
  /** Salted HMAC of the code; the code itself is never stored. */
  codeHash: string;
  codeSalt: string;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  createdAt: Date;
  usedAt: Date | null;
  invalidatedAt: Date | null;
}

/** A code to insert; the store fills in userId where it is not yet known. */
export interface NewEmailCode {
  id: string;
  purpose: "signup_verify";
  codeHash: string;
  codeSalt: string;
  expiresAt: Date;
  maxAttempts: number;
  createdAt: Date;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  /** SHA-256 (base64url) of the token; the token itself is never stored. */
  tokenHash: string;
  supersededById: string | null;
  revokedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date | null;
  /** Hashes only — raw IP / user-agent are never persisted. */
  ipHash: string | null;
  userAgentHash: string | null;
}

export type NewRefreshToken = RefreshTokenRecord;

export interface NewUser {
  studentId: number;
  email: string;
  phone: string | null;
  signupName: string;
  passwordHash: string;
}

/**
 * Thrown by createUserWithCode when a unique constraint loses a race
 * (duplicate student row or email). The service turns this into the same
 * generic signup reply as every other non-issuing outcome.
 */
export class AuthStoreConflictError extends Error {
  readonly kind: "student" | "email" | "unknown";
  constructor(kind: "student" | "email" | "unknown", message?: string) {
    super(message ?? `auth store conflict: ${kind}`);
    this.name = "AuthStoreConflictError";
    this.kind = kind;
  }
}

export interface AuthStore {
  /**
   * Earliest class-list row for this reg number, or null. Lookup is by
   * reg number alone: level/name are read from the matched seeded row,
   * never from client input. The source data contains a few duplicated
   * reg numbers; returning the earliest row deterministically means a
   * second signup for a duplicated number sees that row already linked
   * and gets the generic reply. Rows with no reg number (400L today)
   * can never match.
   */
  findStudentByRegNumber(regNumber: string): Promise<StudentRow | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserByStudentId(studentId: number): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;

  /** Insert user (email_unverified) + first code in one transaction. */
  createUserWithCode(user: NewUser, code: NewEmailCode): Promise<UserRecord>;

  /** Latest code for the user regardless of state (resend cooldown check). */
  getLatestEmailCode(userId: string): Promise<EmailCodeRecord | null>;
  /** The live code: unused and not invalidated. May be expired. */
  getActiveEmailCode(userId: string): Promise<EmailCodeRecord | null>;
  /** Invalidate any live code and insert the replacement, atomically. */
  replaceEmailCode(userId: string, code: NewEmailCode): Promise<void>;
  /** Atomically increment attempts; returns the new count. */
  recordEmailCodeAttempt(codeId: string): Promise<number>;
  /**
   * Consume the code and flip the user to active in one transaction.
   * Returns false if the code was already consumed/invalidated (race).
   */
  markEmailVerified(userId: string, codeId: string, at: Date): Promise<boolean>;

  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;

  createRefreshToken(token: NewRefreshToken): Promise<void>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /**
   * Insert the successor and supersede the old token in one transaction.
   * Returns false if the old token was already superseded/revoked/expired
   * at write time (concurrent rotation) — the caller treats that as replay.
   */
  rotateRefreshToken(oldTokenId: string, successor: NewRefreshToken, at: Date): Promise<boolean>;
  revokeRefreshFamily(familyId: string, at: Date): Promise<void>;
  revokeAllRefreshTokens(userId: string, at: Date): Promise<void>;

  /** Append one audit event (audit_log). Never update or delete. */
  insertAudit(event: AuditEvent): Promise<void>;
}
