/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Password hashing for MyASES accounts (spec/auth.md sections 3-4).
 *
 * DEVIATION, stated honestly: argon2id is the preferred password hash, but
 * it needs a native or WASM dependency, and no database/email provider (and
 * therefore no runtime target confirmation) exists yet. This slice uses
 * PBKDF2-HMAC-SHA256 via WebCrypto instead — available identically on
 * Cloudflare Workers, Bun, and Node, with no new dependency — at the OWASP
 * recommended 600,000 iterations. The stored format is self-describing
 * (`pbkdf2-sha256$<iterations>$<salt>$<hash>`, base64url parts) so a later
 * argon2id migration can detect old hashes and rehash on next login, the
 * same way `passwordNeedsRehash` already handles iteration-count bumps.
 * Revisit before production launch; do not silently treat PBKDF2 as the
 * settled long-term choice.
 */

import {
  base64UrlDecode,
  base64UrlEncode,
  timingSafeEqual,
} from "../security/crypto-utils.ts";

/** Proposed floor from docs/DECISIONS_NEEDED.md: minimum 10, no composition rules. */
export const PASSWORD_MIN_LENGTH = 10;
/** Upper bound so hashing cost cannot be abused with megabyte passwords. */
export const PASSWORD_MAX_LENGTH = 256;
/** OWASP recommendation for PBKDF2-HMAC-SHA256. */
export const PASSWORD_DEFAULT_ITERATIONS = 600_000;

const ALGORITHM = "pbkdf2-sha256";
const SALT_BYTES = 16;
const HASH_BYTES = 32;

export type PasswordPolicyResult =
  | { ok: true }
  | { ok: false; error: "weak_password"; message: string };

export function validatePassword(password: unknown): PasswordPolicyResult {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    return {
      ok: false,
      error: "weak_password",
      message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return {
      ok: false,
      error: "weak_password",
      message: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true };
}

async function derive(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    HASH_BYTES * 8,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(
  password: string,
  iterations: number = PASSWORD_DEFAULT_ITERATIONS,
): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const hash = await derive(password, salt, iterations);
  return [ALGORITHM, String(iterations), base64UrlEncode(salt), base64UrlEncode(hash)].join("$");
}

interface ParsedHash {
  iterations: number;
  salt: Uint8Array;
  hash: string;
}

function parsePasswordHash(stored: string): ParsedHash | null {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== ALGORITHM) return null;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10_000_000) {
    return null;
  }
  const salt = base64UrlDecode(parts[2]);
  const hashBytes = base64UrlDecode(parts[3]);
  if (!salt || salt.length === 0 || !hashBytes || hashBytes.length !== HASH_BYTES) {
    return null;
  }
  return { iterations, salt, hash: parts[3] };
}

/**
 * Constant-time verification. Malformed stored hashes fail closed (false)
 * but still pay a derivation so timing does not reveal store corruption.
 */
export async function verifyPassword(
  password: string,
  stored: string,
  fallbackIterations: number = PASSWORD_DEFAULT_ITERATIONS,
): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  if (!parsed) {
    await derive(password, new Uint8Array(SALT_BYTES), fallbackIterations);
    return false;
  }
  const candidate = await derive(password, parsed.salt, parsed.iterations);
  return timingSafeEqual(base64UrlEncode(candidate), parsed.hash);
}

/**
 * A syntactically valid hash of no password, at the configured cost.
 * Login verifies against this when the email is unknown so unknown-email
 * and wrong-password failures take the same time (enumeration defence).
 */
export function dummyPasswordHash(
  iterations: number = PASSWORD_DEFAULT_ITERATIONS,
): string {
  return [
    ALGORITHM,
    String(iterations),
    base64UrlEncode(new Uint8Array(SALT_BYTES)),
    base64UrlEncode(new Uint8Array(HASH_BYTES)),
  ].join("$");
}

/** True when the stored hash should be upgraded at next successful login. */
export function passwordNeedsRehash(
  stored: string,
  iterations: number = PASSWORD_DEFAULT_ITERATIONS,
): boolean {
  const parsed = parsePasswordHash(stored);
  return !parsed || parsed.iterations < iterations;
}
