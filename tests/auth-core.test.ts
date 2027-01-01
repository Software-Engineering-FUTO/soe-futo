/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Unit tests for the Phase 2 auth core (spec/auth.md sections 2-6).
 * Fake store + fake mailer only: no database, no email provider, no
 * network. PBKDF2 iterations are lowered via config so the suite stays
 * fast; production default is 600,000 (lib/auth/password.ts).
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuditEvent } from "../lib/security/audit.ts";
import { verifySessionToken } from "../lib/security/session.ts";
import { authServiceStatus, getAuthService } from "../lib/auth/factory.ts";
import type { AuthMailer, VerificationCodeEmail } from "../lib/auth/mailer.ts";
import { hashPassword, verifyPassword } from "../lib/auth/password.ts";
import { createAuthService, GENERIC_SIGNUP_MESSAGE } from "../lib/auth/service.ts";
import {
  AuthStoreConflictError,
  type AuthStore,
  type EmailCodeRecord,
  type NewEmailCode,
  type RefreshTokenRecord,
  type StudentRow,
  type UserRecord,
} from "../lib/auth/store.ts";
import type { AuthService, SignupInput } from "../lib/auth/types.ts";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const PASSWORD = "correct horse battery";

class FakeStore implements AuthStore {
  students: StudentRow[] = [
    { id: 1, level: "200L", fullName: "ADA STUDENT", regNumber: "20251498992" },
    { id: 2, level: "200L", fullName: "BOLA STUDENT", regNumber: "20251577952" },
    { id: 3, level: "400L", fullName: "FINAL YEAR", regNumber: null },
    { id: 4, level: "400L", fullName: "FINAL WITH REG", regNumber: "20211498992" },
  ];
  users: UserRecord[] = [];
  codes: EmailCodeRecord[] = [];
  refreshTokens: RefreshTokenRecord[] = [];
  audit: AuditEvent[] = [];
  private seq = 0;

  async findStudentsByRegNumber(regNumber: string) {
    return this.students
      .filter((s) => s.regNumber === regNumber)
      .sort((a, b) => a.id - b.id);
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
      id: `user-${++this.seq}`,
      studentId: input.studentId,
      email: input.email,
      phone: input.phone,
      signupName: input.signupName,
      passwordHash: input.passwordHash,
      status: "email_unverified",
      role: "student",
      level: student?.level ?? "200L",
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
    return (
      this.codes.find(
        (c) => c.userId === userId && !c.usedAt && !c.invalidatedAt,
      ) ?? null
    );
  }
  async replaceEmailCode(userId: string, code: NewEmailCode) {
    for (const c of this.codes) {
      if (c.userId === userId && !c.usedAt && !c.invalidatedAt) {
        c.invalidatedAt = new Date();
      }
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
  async rotateRefreshToken(
    oldTokenId: string,
    successor: RefreshTokenRecord,
    at: Date,
  ) {
    const old = this.refreshTokens.find((t) => t.id === oldTokenId);
    if (!old || old.supersededById || old.revokedAt || old.expiresAt <= at) {
      return false;
    }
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

class FakeMailer implements AuthMailer {
  sent: VerificationCodeEmail[] = [];
  failNext = false;
  async sendVerificationCode(email: VerificationCodeEmail) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("provider down");
    }
    this.sent.push(email);
  }
  get lastCode(): string {
    return this.sent[this.sent.length - 1].code;
  }
}

function harness(config: { allow400LSignup?: boolean } = {}) {
  const store = new FakeStore();
  const mailer = new FakeMailer();
  let clock = new Date("2027-01-01T12:00:00Z");
  const service = createAuthService({
    store,
    mailer,
    sessionSecret: SECRET,
    config: { passwordIterations: 1_000, ...config },
    now: () => clock,
  });
  return {
    store,
    mailer,
    service,
    advance(ms: number) {
      clock = new Date(clock.getTime() + ms);
    },
  };
}

const signupInput: SignupInput = {
  level: "200L",
  regNumber: "20251498992",
  fullName: "Ada Student",
  email: "ada@example.com",
  password: PASSWORD,
};

async function verifiedUser(service: AuthService, mailer: FakeMailer) {
  await service.signup(signupInput);
  const result = await service.verifyEmail({
    email: signupInput.email,
    code: mailer.lastCode,
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  return result;
}

test("password hashing is salted, self-describing, and verifies constant-time", async () => {
  const a = await hashPassword(PASSWORD, 1_000);
  const b = await hashPassword(PASSWORD, 1_000);
  assert.notEqual(a, b);
  assert.match(a, /^pbkdf2-sha256\$1000\$/);
  assert.equal(await verifyPassword(PASSWORD, a, 1_000), true);
  assert.equal(await verifyPassword("wrong password here", a, 1_000), false);
  assert.equal(await verifyPassword(PASSWORD, "not-a-hash", 1_000), false);
});

test("signup is generic for match, no-match, duplicate, and email-taken", async () => {
  const { service, mailer, store } = harness();

  const match = await service.signup(signupInput);
  assert.deepEqual(match, { ok: true, outcome: "accepted", message: GENERIC_SIGNUP_MESSAGE });
  assert.equal(mailer.sent.length, 1);
  assert.match(mailer.lastCode, /^\d{6}$/);
  assert.equal(store.users[0].status, "email_unverified");
  // The code itself is never stored.
  assert.ok(!JSON.stringify(store.codes).includes(mailer.lastCode));

  const noMatch = await service.signup({
    ...signupInput,
    regNumber: "99999999999",
    email: "ghost@example.com",
  });
  const duplicateStudent = await service.signup({
    ...signupInput,
    email: "other@example.com",
  });
  const duplicateEmail = await service.signup({
    ...signupInput,
    regNumber: "20251577952",
  });
  assert.deepEqual(noMatch, match);
  assert.deepEqual(duplicateStudent, match);
  assert.deepEqual(duplicateEmail, match);
  assert.equal(mailer.sent.length, 1, "no extra mail for non-issuing outcomes");
  assert.equal(store.users.length, 1);
});

test("signup rejects weak passwords and malformed input specifically", async () => {
  const { service, mailer } = harness();
  const weak = await service.signup({ ...signupInput, password: "short" });
  assert.equal(weak.ok, false);
  if (!weak.ok) assert.equal(weak.error, "weak_password");

  const badEmail = await service.signup({ ...signupInput, email: "not-an-email" });
  assert.equal(badEmail.ok, false);
  if (!badEmail.ok) assert.equal(badEmail.error, "invalid_input");
  assert.equal(mailer.sent.length, 0);
});

test("400L signup stays closed by default and opens only by explicit flag", async () => {
  const closed = harness();
  const result = await closed.service.signup({
    level: "400L",
    regNumber: "20211498992",
    fullName: "Final With Reg",
    email: "final@example.com",
    password: PASSWORD,
  });
  // Same generic reply; internally nothing was created or sent.
  assert.deepEqual(result, {
    ok: true,
    outcome: "accepted",
    message: GENERIC_SIGNUP_MESSAGE,
  });
  assert.equal(closed.store.users.length, 0);
  assert.equal(closed.mailer.sent.length, 0);

  const open = harness({ allow400LSignup: true });
  await open.service.signup({
    level: "400L",
    regNumber: "20211498992",
    fullName: "Final With Reg",
    email: "final@example.com",
    password: PASSWORD,
  });
  assert.equal(open.store.users.length, 1);
  assert.equal(open.mailer.sent.length, 1);
});

test("verify succeeds once, issues a session, and the code cannot repeat", async () => {
  const { service, mailer, store } = harness();
  const session = await verifiedUser(service, mailer);
  assert.equal(session.user.level, "200L");
  assert.equal(session.user.displayName, "ADA STUDENT");
  assert.ok(session.sessionToken);
  assert.ok(session.refreshToken);
  assert.equal(store.users[0].status, "active");

  const principal = await verifySessionToken(
    session.sessionToken,
    SECRET,
    Math.floor(new Date("2027-01-01T12:00:00Z").getTime() / 1000) + 60,
  );
  assert.equal(principal?.id, session.user.id);
  assert.equal(principal?.role, "student");

  const again = await service.verifyEmail({
    email: signupInput.email,
    code: mailer.lastCode,
  });
  assert.equal(again.ok, false);
  assert.ok(store.audit.some((e) => e.action === "auth.verified"));
});

test("wrong codes burn attempts; the 6th try fails even when correct", async () => {
  const { service, mailer } = harness();
  await service.signup(signupInput);
  const correct = mailer.lastCode;
  const wrong = correct === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) {
    const result = await service.verifyEmail({ email: signupInput.email, code: wrong });
    assert.equal(result.ok, false);
  }
  const exhausted = await service.verifyEmail({
    email: signupInput.email,
    code: correct,
  });
  assert.equal(exhausted.ok, false);
});

test("codes expire after 10 minutes; resend needs 60s and invalidates the old code", async () => {
  const { service, mailer, advance } = harness();
  await service.signup(signupInput);
  const firstCode = mailer.lastCode;

  // Immediate resend: generic reply, no new mail (cooldown).
  const early = await service.resendCode({ email: signupInput.email });
  assert.equal(early.ok, true);
  assert.equal(mailer.sent.length, 1);

  // Resend for an unknown email looks identical and sends nothing.
  const unknown = await service.resendCode({ email: "ghost@example.com" });
  assert.deepEqual(unknown, early);
  assert.equal(mailer.sent.length, 1);

  advance(61_000);
  await service.resendCode({ email: signupInput.email });
  assert.equal(mailer.sent.length, 2);
  const secondCode = mailer.lastCode;

  if (firstCode !== secondCode) {
    const stale = await service.verifyEmail({
      email: signupInput.email,
      code: firstCode,
    });
    assert.equal(stale.ok, false, "previous code invalidated by resend");
  }

  advance(10 * 60_000 + 1_000);
  const expired = await service.verifyEmail({
    email: signupInput.email,
    code: secondCode,
  });
  assert.equal(expired.ok, false, "code expired after 10 minutes");

  // A fresh resend after expiry recovers the account.
  await service.resendCode({ email: signupInput.email });
  const recovered = await service.verifyEmail({
    email: signupInput.email,
    code: mailer.lastCode,
  });
  assert.equal(recovered.ok, true);
});

test("login failures are generic for unknown, unverified, and wrong password", async () => {
  const { service, mailer } = harness();
  await service.signup(signupInput);

  const unverified = await service.login({
    email: signupInput.email,
    password: PASSWORD,
  });
  const unknown = await service.login({
    email: "ghost@example.com",
    password: PASSWORD,
  });
  assert.deepEqual(unverified, unknown);
  assert.equal(unverified.ok, false);

  await service.verifyEmail({ email: signupInput.email, code: mailer.lastCode });
  const wrongPassword = await service.login({
    email: signupInput.email,
    password: "wrong password here",
  });
  assert.deepEqual(wrongPassword, unknown);

  const ok = await service.login({ email: signupInput.email, password: PASSWORD });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.ok(ok.sessionToken);
    assert.ok(ok.refreshToken);
  }
});

test("refresh rotates; replaying the old token revokes the whole family", async () => {
  const { service, mailer, store } = harness();
  const first = await verifiedUser(service, mailer);

  const rotated = await service.refresh({ refreshToken: first.refreshToken });
  assert.equal(rotated.ok, true);
  if (!rotated.ok) return;
  assert.notEqual(rotated.refreshToken, first.refreshToken);

  const replay = await service.refresh({ refreshToken: first.refreshToken });
  assert.equal(replay.ok, false);
  assert.ok(
    store.audit.some((e) => e.action === "auth.refresh_reuse_detected"),
    "reuse is audited",
  );

  // Family revoked: even the legitimate successor is dead.
  const successor = await service.refresh({ refreshToken: rotated.refreshToken });
  assert.equal(successor.ok, false);

  // A fresh login still works and starts a new family.
  const relogin = await service.login({
    email: signupInput.email,
    password: PASSWORD,
  });
  assert.equal(relogin.ok, true);
});

test("logout revokes the family, is idempotent, and logoutAll revokes everything", async () => {
  const { service, mailer } = harness();
  const first = await verifiedUser(service, mailer);
  const second = await service.login({
    email: signupInput.email,
    password: PASSWORD,
  });
  assert.equal(second.ok, true);
  if (!second.ok) return;

  assert.deepEqual(await service.logout({ refreshToken: first.refreshToken }), {
    ok: true,
  });
  assert.equal(
    (await service.refresh({ refreshToken: first.refreshToken })).ok,
    false,
  );
  // Unknown tokens log out just as successfully.
  assert.deepEqual(await service.logout({ refreshToken: "nope" }), { ok: true });

  assert.deepEqual(await service.logoutAll({ userId: first.user.id }), { ok: true });
  assert.equal(
    (await service.refresh({ refreshToken: second.refreshToken })).ok,
    false,
  );
});

test("mail delivery failure stays generic and is audited", async () => {
  const { service, mailer, store, advance } = harness();
  mailer.failNext = true;
  const result = await service.signup(signupInput);
  assert.deepEqual(result, {
    ok: true,
    outcome: "accepted",
    message: GENERIC_SIGNUP_MESSAGE,
  });
  assert.equal(store.users.length, 1);
  assert.ok(store.audit.some((e) => e.action === "auth.mail_failed"));

  advance(61_000);
  await service.resendCode({ email: signupInput.email });
  assert.equal(mailer.sent.length, 1, "resend recovers after provider failure");
});

test("wrong client level still resolves the record level from the reg number", async () => {
  const { service, mailer, store } = harness();
  // Client claims 100L; the reg number belongs to the 200L row.
  const result = await service.signup({ ...signupInput, level: "100L" });
  assert.deepEqual(result, {
    ok: true,
    outcome: "accepted",
    message: GENERIC_SIGNUP_MESSAGE,
  });
  assert.equal(store.users.length, 1);
  assert.equal(store.users[0].level, "200L", "level comes from the record");
  assert.equal(mailer.sent.length, 1);
  const session = await service.verifyEmail({
    email: signupInput.email,
    code: mailer.lastCode,
  });
  assert.equal(session.ok, true);
  if (session.ok) assert.equal(session.user.level, "200L");
});

test("duplicate reg number disambiguates only by exact normalized full name", async () => {
  const { service, mailer, store } = harness();
  store.students.push(
    { id: 5, level: "200L", fullName: "DUP ONE", regNumber: "20259999999" },
    { id: 6, level: "300L", fullName: "DUP TWO", regNumber: "20259999999" },
  );
  // Name match (different case/spacing) picks the 300L row even though
  // the client claims 100L.
  await service.signup({
    level: "100L",
    regNumber: "20259999999",
    fullName: "  dup   two ",
    email: "dup2@example.com",
    password: PASSWORD,
  });
  assert.equal(store.users.length, 1);
  assert.equal(store.users[0].studentId, 6);
  assert.equal(store.users[0].level, "300L");
  assert.equal(mailer.sent.length, 1);

  // Same reg, name matching neither row: generic reply, no account.
  const noMatch = await service.signup({
    level: "300L",
    regNumber: "20259999999",
    fullName: "Stranger Three",
    email: "stranger@example.com",
    password: PASSWORD,
  });
  assert.deepEqual(noMatch, {
    ok: true,
    outcome: "accepted",
    message: GENERIC_SIGNUP_MESSAGE,
  });
  assert.equal(store.users.length, 1, "ambiguous reg creates no account");
  assert.equal(mailer.sent.length, 1);
  assert.ok(
    store.audit.some((e) => e.metadata.outcome === "ambiguous_reg_number"),
    "ambiguity is audited without the reg number",
  );
  assert.ok(!JSON.stringify(store.audit).includes("20259999999"));
});

test("duplicate reg number with a name matching two rows stays ambiguous", async () => {
  const { service, store, mailer } = harness();
  store.students.push(
    { id: 7, level: "200L", fullName: "SAME NAME", regNumber: "20258888888" },
    { id: 8, level: "300L", fullName: "Same Name", regNumber: "20258888888" },
  );
  await service.signup({
    regNumber: "20258888888",
    fullName: "Same Name",
    email: "same@example.com",
    password: PASSWORD,
  });
  assert.equal(store.users.length, 0);
  assert.equal(mailer.sent.length, 0);
});

test("400L record is gated by record level even when the client claims another", async () => {
  const closed = harness();
  const result = await closed.service.signup({
    level: "200L",
    regNumber: "20211498992",
    fullName: "Final With Reg",
    email: "final@example.com",
    password: PASSWORD,
  });
  assert.deepEqual(result, {
    ok: true,
    outcome: "accepted",
    message: GENERIC_SIGNUP_MESSAGE,
  });
  assert.equal(closed.store.users.length, 0, "client level cannot bypass the 400L gate");
  assert.equal(closed.mailer.sent.length, 0);

  // With the explicit flag the same signup opens, at the record level.
  const open = harness({ allow400LSignup: true });
  await open.service.signup({
    level: "200L",
    regNumber: "20211498992",
    fullName: "Final With Reg",
    email: "final@example.com",
    password: PASSWORD,
  });
  assert.equal(open.store.users.length, 1);
  assert.equal(open.store.users[0].level, "400L");
});

test("factory fails closed until env is complete AND deps are wired", () => {
  const fullEnv = {
    AUTH_SIGNUP_ENABLED: "true",
    DATABASE_URL: "postgres://example.invalid/db",
    AUTH_SESSION_SECRET: SECRET,
    EMAIL_PROVIDER_API_KEY: "test-key",
    EMAIL_FROM: "noreply@example.com",
  };
  // Nothing wired in this repo: null even with complete env.
  assert.equal(getAuthService(fullEnv), null);
  assert.equal(authServiceStatus(fullEnv).available, false);
  assert.ok(
    authServiceStatus(fullEnv).reasons.some((r) => r.includes("wired")),
  );

  const wired = { store: new FakeStore(), mailer: new FakeMailer() };
  // Wired but signup not enabled: still closed.
  assert.equal(getAuthService({ ...fullEnv, AUTH_SIGNUP_ENABLED: "false" }, wired), null);
  // Wired but a required var missing: still closed, named by status.
  const missing = { ...fullEnv, EMAIL_FROM: undefined };
  assert.equal(getAuthService(missing, wired), null);
  assert.ok(authServiceStatus(missing, wired).missing.includes("EMAIL_FROM"));

  // Only the full combination constructs a service.
  const service = getAuthService(fullEnv, wired);
  assert.ok(service);
  assert.equal(authServiceStatus(fullEnv, wired).available, true);
});
