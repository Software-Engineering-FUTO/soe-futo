/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Local-only test login (development machines only).
 *
 * Enabled only when NODE_ENV is not "production" AND
 * AUTH_LOCAL_TEST_LOGIN=true (set it in .env.local, never in a deployed
 * environment). It wires an in-memory auth store seeded with clearly
 * fake test rows — no real student, reg number, or email — so the main
 * app login/signup flow can be tested locally before the real database
 * and email provider are wired. Verification codes are printed to the
 * dev-server console instead of being emailed.
 *
 * Test login:  test@myases.local / MyASES-Test-2027 (fake 300L)
 * Test login:  test100@myases.local / MyASES-Test-2027 (fake 100L,
 *              for checking level-gated nav such as SIWES)
 * Test signup reg number (fake): 20990000301
 */

import type { AuditEvent } from "../security/audit.ts";
import type { AuthMailer, VerificationCodeEmail } from "./mailer.ts";
import {
  AuthStoreConflictError,
  type AuthStore,
  type EmailCodeRecord,
  type NewEmailCode,
  type RefreshTokenRecord,
  type StudentRow,
  type UserRecord,
} from "./store.ts";

export const LOCAL_TEST_EMAIL = "test@myases.local";
export const LOCAL_TEST_100_EMAIL = "test100@myases.local";
export const LOCAL_TEST_PASSWORD = "MyASES-Test-2027";
export const LOCAL_TEST_REG_NUMBER = "20990000300";
export const LOCAL_TEST_SIGNUP_REG_NUMBER = "20990000301";

/** Dev-only fallback so proxy/http verify the same tokens the service signs. */
export const LOCAL_TEST_SESSION_SECRET =
  "myases-local-test-secret-not-for-production-0123456789";

export function isLocalTestLoginEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.NODE_ENV !== "production" && env.AUTH_LOCAL_TEST_LOGIN === "true";
}

export function localTestSessionSecret(
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!isLocalTestLoginEnabled(env)) return null;
  return env.AUTH_SESSION_SECRET ?? LOCAL_TEST_SESSION_SECRET;
}

// Hash of LOCAL_TEST_PASSWORD (PBKDF2-HMAC-SHA256, 600k iterations).
// The password itself is a published local-test credential, not a secret.
const LOCAL_TEST_PASSWORD_HASH =
  "pbkdf2-sha256$600000$c4tObhw8UhCJW5wReDhsKg$F3kvuS1foxBNz8Exy76Wm3h_wXtWYb6WhbhpGny7LxY";

class LocalTestStore implements AuthStore {
  students: StudentRow[] = [
    { id: 900300, level: "300L", fullName: "TEST STUDENT", regNumber: LOCAL_TEST_REG_NUMBER },
    { id: 900301, level: "300L", fullName: "TEST SIGNUP STUDENT", regNumber: LOCAL_TEST_SIGNUP_REG_NUMBER },
    { id: 900100, level: "100L", fullName: "TEST 100L STUDENT", regNumber: "20990000100" },
  ];
  users: UserRecord[] = [
    {
      id: "local-test-user",
      studentId: 900300,
      email: LOCAL_TEST_EMAIL,
      phone: null,
      signupName: "TEST STUDENT",
      passwordHash: LOCAL_TEST_PASSWORD_HASH,
      status: "active",
      role: "student",
      level: "300L",
      displayName: "Test Student",
      createdAt: new Date("2027-01-01T00:00:00Z"),
      verifiedAt: new Date("2027-01-01T00:00:00Z"),
    },
    {
      id: "local-test-user-100",
      studentId: 900100,
      email: LOCAL_TEST_100_EMAIL,
      phone: null,
      signupName: "TEST 100L STUDENT",
      passwordHash: LOCAL_TEST_PASSWORD_HASH,
      status: "active",
      role: "student",
      level: "100L",
      displayName: "Test 100L Student",
      createdAt: new Date("2027-01-01T00:00:00Z"),
      verifiedAt: new Date("2027-01-01T00:00:00Z"),
    },
  ];
  codes: EmailCodeRecord[] = [];
  refreshTokens: RefreshTokenRecord[] = [];
  audit: AuditEvent[] = [];
  private seq = 0;

  async findStudentByRegNumber(regNumber: string) {
    return this.students.find((s) => s.regNumber === regNumber) ?? null;
  }
  async findUserByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }
  async findUserByStudentId(studentId: number) {
    return this.users.find((u) => u.studentId === studentId) ?? null;
  }
  async findUserById(id: string) {
    return this.users.find((u) => u.id === id) ?? null;
  }
  async createUserWithCode(
    input: Parameters<AuthStore["createUserWithCode"]>[0],
    code: NewEmailCode,
  ) {
    if (this.users.some((u) => u.studentId === input.studentId)) {
      throw new AuthStoreConflictError("student");
    }
    if (this.users.some((u) => u.email === input.email)) {
      throw new AuthStoreConflictError("email");
    }
    const student = this.students.find((s) => s.id === input.studentId);
    const user: UserRecord = {
      id: `local-test-user-${++this.seq}`,
      studentId: input.studentId,
      email: input.email,
      phone: input.phone,
      signupName: input.signupName,
      passwordHash: input.passwordHash,
      status: "email_unverified",
      role: "student",
      level: student?.level ?? "300L",
      displayName: student?.fullName ?? input.signupName,
      createdAt: new Date(),
      verifiedAt: null,
    };
    this.users.push(user);
    this.codes.push({ ...code, userId: user.id, attempts: 0, usedAt: null, invalidatedAt: null });
    return user;
  }
  async getLatestEmailCode(userId: string) {
    return (
      this.codes
        .filter((c) => c.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null
    );
  }
  async getActiveEmailCode(userId: string) {
    return this.codes.find((c) => c.userId === userId && !c.usedAt && !c.invalidatedAt) ?? null;
  }
  async replaceEmailCode(userId: string, code: NewEmailCode) {
    for (const c of this.codes) {
      if (c.userId === userId && !c.usedAt && !c.invalidatedAt) c.invalidatedAt = new Date();
    }
    this.codes.push({ ...code, userId, attempts: 0, usedAt: null, invalidatedAt: null });
  }
  async recordEmailCodeAttempt(codeId: string) {
    const code = this.codes.find((c) => c.id === codeId);
    if (!code) return 0;
    code.attempts += 1;
    return code.attempts;
  }
  async markEmailVerified(userId: string, codeId: string, at: Date) {
    const code = this.codes.find((c) => c.id === codeId && c.userId === userId);
    const user = this.users.find((u) => u.id === userId);
    if (!code || code.usedAt || code.invalidatedAt || !user) return false;
    if (user.status !== "email_unverified") return false;
    code.usedAt = at;
    user.status = "active";
    user.verifiedAt = at;
    return true;
  }
  async updatePasswordHash(userId: string, passwordHash: string) {
    const user = this.users.find((u) => u.id === userId);
    if (user) user.passwordHash = passwordHash;
  }
  async createRefreshToken(token: RefreshTokenRecord) {
    this.refreshTokens.push({ ...token });
  }
  async findRefreshTokenByHash(tokenHash: string) {
    return this.refreshTokens.find((t) => t.tokenHash === tokenHash) ?? null;
  }
  async rotateRefreshToken(oldTokenId: string, successor: RefreshTokenRecord, at: Date) {
    const old = this.refreshTokens.find((t) => t.id === oldTokenId);
    if (!old || old.supersededById || old.revokedAt || old.expiresAt <= at) return false;
    this.refreshTokens.push({ ...successor });
    old.supersededById = successor.id;
    old.lastUsedAt = at;
    return true;
  }
  async revokeRefreshFamily(familyId: string, at: Date) {
    for (const t of this.refreshTokens) {
      if (t.familyId === familyId && !t.revokedAt) t.revokedAt = at;
    }
  }
  async revokeAllRefreshTokens(userId: string, at: Date) {
    for (const t of this.refreshTokens) {
      if (t.userId === userId && !t.revokedAt) t.revokedAt = at;
    }
  }
  async insertAudit(event: AuditEvent) {
    this.audit.push(event);
  }
}

class LocalTestMailer implements AuthMailer {
  async sendVerificationCode(email: VerificationCodeEmail) {
    // Local dev only: the code goes to the dev-server console, nowhere else.
    console.info(
      `[myases local test] verification code for ${email.to}: ${email.code} (expires in ${email.expiresInMinutes} min)`,
    );
  }
}

const globalKey = "__myasesLocalTestAuth" as const;

export function localTestAuthDeps(): { store: AuthStore; mailer: AuthMailer } {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[globalKey]) {
    g[globalKey] = { store: new LocalTestStore(), mailer: new LocalTestMailer() };
  }
  return g[globalKey] as { store: AuthStore; mailer: AuthMailer };
}
