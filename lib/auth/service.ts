/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Auth core service (spec/auth.md sections 2-6; build plan Phase 2).
 *
 * Class-list-gated signup, email-code verification, email+password login,
 * rotating refresh tokens with family replay revocation, logout /
 * log-out-everywhere, and audit events. Transport concerns (cookies,
 * CSRF, rate limits, HTTP status) belong to the API slice; this service
 * returns typed results and never throws on attacker-controlled input.
 * Store/mailer infrastructure failures do propagate (except mail
 * delivery, which is audited and answered generically) so the API layer
 * can return a 500 instead of pretending success.
 *
 * Known limits, stated plainly:
 * - Session tokens are stateless HMAC tokens (15 min). Logout revokes the
 *   refresh family and the API clears cookies, but an already-issued
 *   session token stays valid until expiry; there is no denylist.
 * - Mail is sent after the code is stored. If delivery fails the stored
 *   code is undelivered and the user recovers via resend after 60s.
 * - Timing: password hashing is paid on every signup/login path, but a
 *   real mail send still takes longer than no send. The API slice should
 *   rate-limit these endpoints (lib/security/rate-limit.ts) regardless.
 */

import { recordAudit, type AuditSink } from "../security/audit.ts";
import {
  base64UrlEncode,
  hmacSha256,
  randomToken,
  timingSafeEqual,
} from "../security/crypto-utils.ts";
import {
  createSessionToken,
  isSessionSecretConfigured,
  SESSION_TTL_SECONDS,
} from "../security/session.ts";
import {
  dummyPasswordHash,
  hashPassword,
  PASSWORD_DEFAULT_ITERATIONS,
  passwordNeedsRehash,
  validatePassword,
  verifyPassword,
} from "./password.ts";
import {
  AuthStoreConflictError,
  type NewEmailCode,
  type NewRefreshToken,
  type UserRecord,
} from "./store.ts";
import type {
  AuthContext,
  AuthService,
  AuthServiceDeps,
  IssuedSession,
  LoginInput,
  LoginResult,
  LogoutAllInput,
  LogoutAllResult,
  LogoutInput,
  LogoutResult,
  RefreshInput,
  RefreshResult,
  ResendCodeInput,
  ResendCodeResult,
  SignupInput,
  SignupResult,
  VerifyEmailInput,
  VerifyEmailResult,
} from "./types.ts";

export type * from "./types.ts";

/** spec/auth.md section 2: the one generic signup reply. */
export const GENERIC_SIGNUP_MESSAGE =
  "If these details are on the class list, a verification code is on its way to the email provided.";
export const GENERIC_RESEND_MESSAGE =
  "If an unverified account exists for that email, a new verification code is on its way.";
export const GENERIC_LOGIN_MESSAGE = "Invalid email or password.";
export const GENERIC_CODE_MESSAGE =
  "That code is invalid or has expired. Request a new code.";
export const GENERIC_REFRESH_MESSAGE = "Your session has expired. Log in again.";

export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
export const EMAIL_CODE_RESEND_COOLDOWN_MS = 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return null;
  }
  return email;
}

function normalizeRegNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const reg = value.replace(/[\s-]/g, "").toUpperCase();
  return reg.length >= 4 && reg.length <= 32 ? reg : null;
}

/** Whitespace-collapsed uppercase form for exact full-name matching. */
function normalizeFullName(value: unknown): string {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").toUpperCase()
    : "";
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return base64UrlEncode(new Uint8Array(digest));
}

/** 6-digit code from a CSPRNG, rejection-sampled to avoid modulo bias. */
function generateEmailCode(): string {
  const buffer = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return String(buffer[0] % 1_000_000).padStart(6, "0");
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  if (!isSessionSecretConfigured(deps.sessionSecret)) {
    throw new Error("AUTH_SESSION_SECRET is not configured (min 32 characters)");
  }
  const { store, mailer } = deps;
  const iterations =
    deps.config?.passwordIterations ?? PASSWORD_DEFAULT_ITERATIONS;
  const codePepper = deps.config?.codePepper ?? deps.sessionSecret;
  const allow400LSignup = deps.config?.allow400LSignup === true;
  const now = deps.now ?? (() => new Date());
  const auditSink: AuditSink =
    deps.auditSink ?? { write: (event) => store.insertAudit(event) };

  async function audit(
    actor: string,
    action: string,
    ctx: AuthContext | undefined,
    metadata: Record<string, unknown> = {},
    targetId?: string,
  ): Promise<void> {
    await recordAudit(auditSink, {
      actor,
      action,
      targetType: "user",
      ...(targetId ? { targetId } : {}),
      metadata: {
        ...metadata,
        ...(ctx?.requestId ? { requestId: ctx.requestId } : {}),
      },
      at: now(),
    });
  }

  async function hashCode(email: string, salt: string, code: string): Promise<string> {
    return hmacSha256(codePepper, `signup_verify:${salt}:${email}:${code}`);
  }

  async function buildCode(email: string): Promise<{ code: string; record: NewEmailCode }> {
    const code = generateEmailCode();
    const salt = randomToken(16);
    const createdAt = now();
    return {
      code,
      record: {
        id: crypto.randomUUID(),
        purpose: "signup_verify",
        codeHash: await hashCode(email, salt, code),
        codeSalt: salt,
        expiresAt: new Date(createdAt.getTime() + EMAIL_CODE_TTL_MS),
        maxAttempts: EMAIL_CODE_MAX_ATTEMPTS,
        createdAt,
      },
    };
  }

  async function sendCode(
    userId: string,
    email: string,
    code: string,
    ctx: AuthContext | undefined,
  ): Promise<void> {
    try {
      await mailer.sendVerificationCode({
        to: email,
        code,
        expiresInMinutes: EMAIL_CODE_TTL_MS / 60_000,
      });
    } catch {
      // Audited, not surfaced: the reply must stay generic, and resend
      // after the cooldown is the recovery path.
      await audit(userId, "auth.mail_failed", ctx, { purpose: "signup_verify" }, userId);
    }
  }

  async function contextHashes(ctx: AuthContext | undefined) {
    return {
      ipHash: ctx?.ip ? await sha256Base64Url(ctx.ip) : null,
      userAgentHash: ctx?.userAgent ? await sha256Base64Url(ctx.userAgent) : null,
    };
  }

  function summarize(user: UserRecord): IssuedSession["user"] {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      level: user.level,
      role: user.role,
    };
  }

  async function issueSession(
    user: UserRecord,
    ctx: AuthContext | undefined,
    familyId: string,
    persist: (token: NewRefreshToken) => Promise<boolean>,
  ): Promise<IssuedSession | null> {
    const refreshToken = randomToken(32);
    const createdAt = now();
    const record: NewRefreshToken = {
      id: crypto.randomUUID(),
      userId: user.id,
      familyId,
      tokenHash: await sha256Base64Url(refreshToken),
      supersededById: null,
      revokedAt: null,
      expiresAt: new Date(createdAt.getTime() + REFRESH_TOKEN_TTL_MS),
      createdAt,
      lastUsedAt: null,
      ...(await contextHashes(ctx)),
    };
    if (!(await persist(record))) return null;
    const sessionToken = await createSessionToken(
      {
        id: user.id,
        role: user.role,
        status: "active",
        name: user.displayName,
        level: user.level,
      },
      deps.sessionSecret,
      Math.floor(createdAt.getTime() / 1000),
    );
    return {
      user: summarize(user),
      sessionToken,
      refreshToken,
      sessionExpiresInSeconds: SESSION_TTL_SECONDS,
      refreshExpiresAt: record.expiresAt,
    };
  }

  async function signup(input: SignupInput, ctx?: AuthContext): Promise<SignupResult> {
    const email = normalizeEmail(input?.email);
    const regNumber = normalizeRegNumber(input?.regNumber);
    // Client-supplied `level` is accepted for API compatibility but
    // deliberately ignored: it never selects the class-list row and
    // never sets the account level. The reg number alone selects the
    // candidate record(s); the level comes from the record.
    const fullName = typeof input?.fullName === "string" ? input.fullName.trim() : "";
    const phone =
      typeof input?.phone === "string" && input.phone.trim().length > 0
        ? input.phone.trim()
        : null;
    if (
      !email ||
      !regNumber ||
      fullName.length < 2 ||
      fullName.length > 120 ||
      (phone !== null && phone.length > 32)
    ) {
      return { ok: false, error: "invalid_input", message: "Check the details and try again." };
    }
    const policy = validatePassword(input.password);
    if (!policy.ok) return policy;

    // Pay the hashing cost on every path so timing does not reveal
    // whether the class-list row exists or is already linked.
    const passwordHash = await hashPassword(input.password, iterations);
    const accepted: SignupResult = {
      ok: true,
      outcome: "accepted",
      message: GENERIC_SIGNUP_MESSAGE,
    };

    const candidates = (
      await store.findStudentsByRegNumber(regNumber)
    ).filter((row) => row.regNumber);
    // Dedupe defensively by row id; adapters should not repeat rows.
    const distinct = [...new Map(candidates.map((row) => [row.id, row])).values()];
    let student: (typeof distinct)[number] | undefined;
    if (distinct.length === 1) {
      student = distinct[0];
    } else if (distinct.length > 1) {
      // Duplicated reg number: only an exact normalized full-name
      // match against exactly one candidate disambiguates. Anything
      // else stays ambiguous and gets the same generic reply.
      const wanted = normalizeFullName(fullName);
      const named = distinct.filter((row) => normalizeFullName(row.fullName) === wanted);
      if (named.length === 1) {
        student = named[0];
      } else {
        await audit("anonymous", "auth.signup_started", ctx, {
          outcome: "ambiguous_reg_number",
        });
        return accepted;
      }
    }
    if (!student) {
      // Audit carries no reg number, email, or client level.
      await audit("anonymous", "auth.signup_started", ctx, {
        outcome: "no_class_list_match",
      });
      return accepted;
    }
    const level = student.level;
    if (level === "400L" && !allow400LSignup) {
      await audit("anonymous", "auth.signup_started", ctx, {
        outcome: "level_closed",
        level,
      });
      return accepted;
    }
    const [linkedUser, emailUser] = await Promise.all([
      store.findUserByStudentId(student.id),
      store.findUserByEmail(email),
    ]);
    if (linkedUser || emailUser) {
      await audit("anonymous", "auth.signup_started", ctx, {
        outcome: linkedUser ? "student_already_linked" : "email_already_registered",
        level,
      });
      return accepted;
    }

    const { code, record } = await buildCode(email);
    let user: UserRecord;
    try {
      user = await store.createUserWithCode(
        { studentId: student.id, email, phone, signupName: fullName, passwordHash },
        record,
      );
    } catch (error) {
      if (error instanceof AuthStoreConflictError) {
        await audit("anonymous", "auth.signup_started", ctx, {
          outcome: "conflict_race",
          level,
        });
        return accepted;
      }
      throw error;
    }
    await audit(user.id, "auth.signup_started", ctx, { outcome: "code_sent", level }, user.id);
    await sendCode(user.id, email, code, ctx);
    return accepted;
  }

  async function verifyEmail(
    input: VerifyEmailInput,
    ctx?: AuthContext,
  ): Promise<VerifyEmailResult> {
    const failure: VerifyEmailResult = {
      ok: false,
      error: "invalid_code",
      message: GENERIC_CODE_MESSAGE,
    };
    const email = normalizeEmail(input?.email);
    const code = typeof input?.code === "string" ? input.code.trim() : "";
    if (!email || !/^\d{6}$/.test(code)) return failure;

    const user = await store.findUserByEmail(email);
    if (!user || user.status !== "email_unverified") {
      // Same HMAC work as the real path; result discarded.
      await hashCode(email, "dummy-salt", code);
      await audit(user?.id ?? "anonymous", "auth.verify_failed", ctx, {
        reason: !user ? "unknown_email" : "not_unverified",
      });
      return failure;
    }

    const active = await store.getActiveEmailCode(user.id);
    if (!active || active.expiresAt.getTime() <= now().getTime()) {
      await hashCode(email, active?.codeSalt ?? "dummy-salt", code);
      await audit(user.id, "auth.verify_failed", ctx, {
        reason: !active ? "no_active_code" : "expired",
      }, user.id);
      return failure;
    }
    if (active.attempts >= active.maxAttempts) {
      await audit(user.id, "auth.verify_failed", ctx, { reason: "attempts_exhausted" }, user.id);
      return failure;
    }

    const candidate = await hashCode(email, active.codeSalt, code);
    if (!timingSafeEqual(candidate, active.codeHash)) {
      const attempts = await store.recordEmailCodeAttempt(active.id);
      await audit(user.id, "auth.verify_failed", ctx, {
        reason: "wrong_code",
        attempts,
      }, user.id);
      return failure;
    }

    if (!(await store.markEmailVerified(user.id, active.id, now()))) {
      await audit(user.id, "auth.verify_failed", ctx, { reason: "code_consumed_race" }, user.id);
      return failure;
    }
    await audit(user.id, "auth.verified", ctx, { level: user.level }, user.id);
    const session = await issueSession(user, ctx, crypto.randomUUID(), async (token) => {
      await store.createRefreshToken(token);
      return true;
    });
    // issueSession only returns null when persist declines; create never does.
    return session ? { ok: true, ...session } : failure;
  }

  async function resendCode(
    input: ResendCodeInput,
    ctx?: AuthContext,
  ): Promise<ResendCodeResult> {
    const accepted: ResendCodeResult = {
      ok: true,
      outcome: "accepted",
      message: GENERIC_RESEND_MESSAGE,
    };
    const email = normalizeEmail(input?.email);
    if (!email) return accepted;

    const user = await store.findUserByEmail(email);
    if (!user || user.status !== "email_unverified") {
      await audit(user?.id ?? "anonymous", "auth.code_resent", ctx, {
        outcome: !user ? "unknown_email" : "not_unverified",
      });
      return accepted;
    }
    const latest = await store.getLatestEmailCode(user.id);
    if (
      latest &&
      now().getTime() - latest.createdAt.getTime() < EMAIL_CODE_RESEND_COOLDOWN_MS
    ) {
      await audit(user.id, "auth.code_resent", ctx, { outcome: "cooldown" }, user.id);
      return accepted;
    }
    const { code, record } = await buildCode(email);
    await store.replaceEmailCode(user.id, record);
    await audit(user.id, "auth.code_resent", ctx, { outcome: "code_sent" }, user.id);
    await sendCode(user.id, email, code, ctx);
    return accepted;
  }

  async function login(input: LoginInput, ctx?: AuthContext): Promise<LoginResult> {
    const failure: LoginResult = {
      ok: false,
      error: "invalid_credentials",
      message: GENERIC_LOGIN_MESSAGE,
    };
    const email = normalizeEmail(input?.email);
    const rawPassword = typeof input?.password === "string" ? input.password : "";
    // Cap hashing input; over-long passwords can never match (policy max).
    const password = rawPassword.slice(0, 256);
    const user = email ? await store.findUserByEmail(email) : null;

    // Verify against a dummy hash for unknown emails so both failures
    // cost one PBKDF2 derivation.
    const passwordOk = await verifyPassword(
      password,
      user?.passwordHash ?? dummyPasswordHash(iterations),
      iterations,
    );
    if (!user || !passwordOk || rawPassword.length > 256 || user.status !== "active") {
      await audit(user?.id ?? "anonymous", "auth.login_failed", ctx, {
        reason: !user
          ? "unknown_email"
          : !passwordOk
            ? "wrong_password"
            : user.status === "email_unverified"
              ? "email_unverified"
              : "suspended",
      }, user?.id);
      return failure;
    }

    if (passwordNeedsRehash(user.passwordHash, iterations)) {
      await store.updatePasswordHash(user.id, await hashPassword(password, iterations));
    }
    const session = await issueSession(user, ctx, crypto.randomUUID(), async (token) => {
      await store.createRefreshToken(token);
      return true;
    });
    if (!session) return failure;
    await audit(user.id, "auth.login", ctx, { level: user.level }, user.id);
    return { ok: true, ...session };
  }

  async function refresh(input: RefreshInput, ctx?: AuthContext): Promise<RefreshResult> {
    const failure: RefreshResult = {
      ok: false,
      error: "invalid_refresh_token",
      message: GENERIC_REFRESH_MESSAGE,
    };
    const token = typeof input?.refreshToken === "string" ? input.refreshToken : "";
    if (!token) return failure;

    const stored = await store.findRefreshTokenByHash(await sha256Base64Url(token));
    if (!stored) {
      await audit("anonymous", "auth.refresh_failed", ctx, {
        reason: "unknown_token",
      });
      return failure;
    }

    // Replay of a superseded or revoked token is the theft signal
    // (spec/auth.md section 5): kill the whole family, force re-login.
    if (stored.supersededById || stored.revokedAt) {
      await store.revokeRefreshFamily(stored.familyId, now());
      await audit(stored.userId, "auth.refresh_reuse_detected", ctx, {
        reason: stored.supersededById ? "superseded_token_reused" : "revoked_token_reused",
      }, stored.userId);
      return failure;
    }
    if (stored.expiresAt.getTime() <= now().getTime()) {
      await audit(stored.userId, "auth.refresh_failed", ctx, {
        reason: "expired_token",
      }, stored.userId);
      return failure;
    }

    const user = await store.findUserById(stored.userId);
    if (!user || user.status !== "active") {
      await store.revokeRefreshFamily(stored.familyId, now());
      await audit(stored.userId, "auth.refresh_reuse_detected", ctx, {
        reason: !user ? "user_missing" : "user_not_active",
      }, stored.userId);
      return failure;
    }

    const session = await issueSession(user, ctx, stored.familyId, (successor) =>
      store.rotateRefreshToken(stored.id, successor, now()),
    );
    if (!session) {
      // Lost a concurrent rotation: the presented token is now
      // superseded, which is indistinguishable from replay.
      await store.revokeRefreshFamily(stored.familyId, now());
      await audit(user.id, "auth.refresh_reuse_detected", ctx, {
        reason: "concurrent_rotation",
      }, user.id);
      return failure;
    }
    await audit(user.id, "auth.refresh", ctx, { level: user.level }, user.id);
    return { ok: true, ...session };
  }

  async function logout(input: LogoutInput, ctx?: AuthContext): Promise<LogoutResult> {
    const token = typeof input?.refreshToken === "string" ? input.refreshToken : "";
    if (token) {
      const stored = await store.findRefreshTokenByHash(await sha256Base64Url(token));
      if (stored) {
        await store.revokeRefreshFamily(stored.familyId, now());
        await audit(stored.userId, "auth.logout", ctx, {}, stored.userId);
      }
    }
    return { ok: true };
  }

  async function logoutAll(
    input: LogoutAllInput,
    ctx?: AuthContext,
  ): Promise<LogoutAllResult> {
    const userId = typeof input?.userId === "string" ? input.userId : "";
    if (userId) {
      await store.revokeAllRefreshTokens(userId, now());
      await audit(userId, "auth.logout_all", ctx, {}, userId);
    }
    return { ok: true };
  }

  return { signup, verifyEmail, resendCode, login, refresh, logout, logoutAll };
}
