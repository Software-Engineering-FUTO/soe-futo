/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Public contract of the auth core for the API slice (spec/auth.md).
 *
 * Enumeration rule: signup/resend always return the same generic success
 * for well-formed input whether or not an account was created or a code
 * sent; login/verify/refresh failures are likewise indistinguishable.
 * Only input-shape problems (malformed email, weak password) get specific
 * errors, because they reveal nothing about who exists.
 */

import type { AuditSink } from "../security/audit.ts";
import type { Role } from "../security/roles.ts";
import type { AuthMailer } from "./mailer.ts";
import type { AuthStore } from "./store.ts";

/** Per-request context from the API layer. Raw values are hashed before storage. */
export interface AuthContext {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface AuthConfig {
  /**
   * 400L signup stays closed until reg numbers land (spec/auth.md
   * section 6). Default false; flipping it is a deliberate config change,
   * never inferred from data.
   */
  allow400LSignup?: boolean;
  /** PBKDF2 iterations; default 600,000. Tests lower it. */
  passwordIterations?: number;
  /** Pepper for email-code HMACs; defaults to the session secret. */
  codePepper?: string;
}

export interface AuthServiceDeps {
  store: AuthStore;
  mailer: AuthMailer;
  /** At least 32 chars (AUTH_SESSION_SECRET); service construction throws otherwise. */
  sessionSecret: string;
  config?: AuthConfig;
  /** Defaults to the store's audit_log insert. */
  auditSink?: AuditSink;
  /** Injectable clock for tests. */
  now?: () => Date;
}

export interface SignupInput {
  /**
   * Accepted for API compatibility with older clients, but IGNORED for
   * lookup and level: the reg number selects the class-list record and
   * the level comes from that record. Optional so new clients may omit
   * it entirely.
   */
  level?: string;
  regNumber: string;
  fullName: string;
  email: string;
  phone?: string | null;
  password: string;
}

export interface VerifyEmailInput {
  email: string;
  code: string;
}

export interface ResendCodeInput {
  email: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface RefreshInput {
  refreshToken: string;
}

export interface LogoutInput {
  refreshToken: string;
}

export interface LogoutAllInput {
  userId: string;
}

/** Safe user summary for API responses; never carries hashes or secrets. */
export interface AuthUserSummary {
  id: string;
  email: string;
  displayName: string;
  level: string;
  role: Role;
}

export interface IssuedSession {
  user: AuthUserSummary;
  /** Short-lived signed session token (15 min) for the session cookie. */
  sessionToken: string;
  /** Rotating refresh token (30 days) for the refresh cookie. Store nowhere else. */
  refreshToken: string;
  sessionExpiresInSeconds: number;
  refreshExpiresAt: Date;
}

export type SignupResult =
  | { ok: true; outcome: "accepted"; message: string }
  | { ok: false; error: "invalid_input" | "weak_password"; message: string };

export type VerifyEmailResult =
  | ({ ok: true } & IssuedSession)
  | { ok: false; error: "invalid_code"; message: string };

export type ResendCodeResult = { ok: true; outcome: "accepted"; message: string };

export type LoginResult =
  | ({ ok: true } & IssuedSession)
  | { ok: false; error: "invalid_credentials"; message: string };

export type RefreshResult =
  | ({ ok: true } & IssuedSession)
  | { ok: false; error: "invalid_refresh_token"; message: string };

/** Logout is idempotent and always succeeds from the caller's view. */
export type LogoutResult = { ok: true };
export type LogoutAllResult = { ok: true };

export interface AuthService {
  signup(input: SignupInput, ctx?: AuthContext): Promise<SignupResult>;
  verifyEmail(input: VerifyEmailInput, ctx?: AuthContext): Promise<VerifyEmailResult>;
  resendCode(input: ResendCodeInput, ctx?: AuthContext): Promise<ResendCodeResult>;
  login(input: LoginInput, ctx?: AuthContext): Promise<LoginResult>;
  refresh(input: RefreshInput, ctx?: AuthContext): Promise<RefreshResult>;
  logout(input: LogoutInput, ctx?: AuthContext): Promise<LogoutResult>;
  logoutAll(input: LogoutAllInput, ctx?: AuthContext): Promise<LogoutAllResult>;
}
