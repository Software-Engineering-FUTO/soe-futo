/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Signed download links for private-bucket resources (Phase 4).
 *
 * Abstraction only: no R2/S3 client is wired in this repo and no real
 * credentials, endpoints, or fake signed URLs exist here. The default
 * signer fails closed (`SignedLinkUnavailableError`) whenever storage
 * is unconfigured or configured-but-unwired, mirroring the auth and
 * public-data factories. A future wiring supplies a real signer built
 * on the deployment's S3-compatible client; `validatingSigner` wraps
 * it to enforce bucket/key shape, the TTL cap, and an https result.
 *
 * Signed URLs are bearer secrets: they are returned to the caller
 * exactly once, never logged, never audited, and never cached (the
 * HTTP layer sends Cache-Control: no-store).
 */

export const DEFAULT_SIGNED_LINK_TTL_SECONDS = 300;
/** Hard cap: five minutes, regardless of what a caller requests. */
export const MAX_SIGNED_LINK_TTL_SECONDS = 300;

export interface SignedLinkRequest {
  bucket: string;
  objectKey: string;
  /** Seconds until expiry; validated and capped by validatingSigner. */
  expiresInSeconds?: number;
}

export interface SignedLink {
  url: string;
  expiresAt: Date;
}

export interface SignedLinkSigner {
  createSignedUrl(request: SignedLinkRequest): Promise<SignedLink>;
}

export class SignedLinkUnavailableError extends Error {
  constructor(message = "Signed downloads are not available yet.") {
    super(message);
    this.name = "SignedLinkUnavailableError";
  }
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

const BUCKET_PATTERN = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/**
 * Opaque storage keys only: no leading slash, no traversal, no
 * whitespace/control characters, no query/fragment, no `@` (which
 * invites email-shaped keys), and no percent-encoded traversal.
 * Keys must never embed reg numbers or emails; generation is
 * server-side when upload wiring lands.
 */
export function isValidObjectKey(key: unknown): key is string {
  if (typeof key !== "string" || key.length === 0 || key.length > 512) return false;
  if (key.startsWith("/") || key.endsWith("/")) return false;
  if (key.includes("\\") || key.includes("@") || key.includes("?") || key.includes("#")) {
    return false;
  }
  if (/[\s\u0000-\u001f\u007f]/.test(key)) return false;
  if (/%2e/i.test(key) || key.includes("://")) return false;
  const segments = key.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return false;
  return true;
}

export function isValidBucket(bucket: unknown): bucket is string {
  return typeof bucket === "string" && BUCKET_PATTERN.test(bucket);
}

export function normalizeTtlSeconds(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SIGNED_LINK_TTL_SECONDS;
  if (!Number.isInteger(value) || value < 1) {
    throw new SignedLinkUnavailableError("Signed link lifetime is out of range.");
  }
  // Hard cap: over-long requests are clamped, never honoured.
  return Math.min(value, MAX_SIGNED_LINK_TTL_SECONDS);
}

/**
 * Wrap a real signer with validation: bucket/key/TTL are checked and
 * the TTL capped before delegation, and the result must be an https
 * URL expiring in the future within the cap. The URL itself is never
 * logged or included in errors.
 */
export function validatingSigner(inner: SignedLinkSigner): SignedLinkSigner {
  return {
    async createSignedUrl(request) {
      if (!isValidBucket(request.bucket)) {
        throw new SignedLinkUnavailableError("Signed downloads are not available yet.");
      }
      if (!isValidObjectKey(request.objectKey)) {
        throw new SignedLinkUnavailableError("Signed downloads are not available yet.");
      }
      const ttl = normalizeTtlSeconds(request.expiresInSeconds);
      const signed = await inner.createSignedUrl({ ...request, expiresInSeconds: ttl });
      let parsed: URL;
      try {
        parsed = new URL(signed.url);
      } catch {
        throw new SignedLinkUnavailableError("Signed downloads are not available yet.");
      }
      if (parsed.protocol !== "https:" || !(signed.expiresAt instanceof Date)) {
        throw new SignedLinkUnavailableError("Signed downloads are not available yet.");
      }
      const now = Date.now();
      const ttlMs = signed.expiresAt.getTime() - now;
      if (!(ttlMs > 0) || ttlMs > MAX_SIGNED_LINK_TTL_SECONDS * 1000 + 30_000) {
        throw new SignedLinkUnavailableError("Signed downloads are not available yet.");
      }
      return signed;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Fail-closed default + selection                                     */
/* ------------------------------------------------------------------ */

/** The default signer: always unavailable, never a fake URL. */
export const unavailableSignedLinkSigner: SignedLinkSigner = {
  async createSignedUrl() {
    throw new SignedLinkUnavailableError();
  },
};

export interface SignedLinkEnv {
  R2_ENDPOINT?: string;
  R2_BUCKET?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
}

const REQUIRED = [
  "R2_ENDPOINT",
  "R2_BUCKET",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
] as const;

export function readSignedLinkEnv(
  source: Record<string, string | undefined> = process.env,
): SignedLinkEnv {
  return {
    R2_ENDPOINT: source.R2_ENDPOINT,
    R2_BUCKET: source.R2_BUCKET,
    R2_ACCESS_KEY_ID: source.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: source.R2_SECRET_ACCESS_KEY,
  };
}

export interface SignedLinkStatus {
  available: boolean;
  /** Names of missing env vars. Never values. */
  missing: string[];
  reasons: string[];
}

export function signedLinkStatus(
  env: SignedLinkEnv = readSignedLinkEnv(),
  wiredSigner?: SignedLinkSigner,
): SignedLinkStatus {
  const missing = REQUIRED.filter((name) => !env[name]?.trim());
  const reasons: string[] = missing.map((name) => `${name} is not configured`);
  if (!wiredSigner) {
    reasons.push("no storage signer is wired yet");
  }
  return { available: reasons.length === 0, missing, reasons };
}

/**
 * Fail-closed selection, mirroring selectPublicData: storage config
 * alone opens nothing — a real signer must also be wired in. A
 * configured-but-unwired deployment stays unavailable rather than
 * handing out unsigned or fabricated URLs.
 */
export function selectSignedLinkSigner(
  env: SignedLinkEnv = readSignedLinkEnv(),
  wiredSigner?: SignedLinkSigner,
): SignedLinkSigner {
  if (!signedLinkStatus(env, wiredSigner).available || !wiredSigner) {
    return unavailableSignedLinkSigner;
  }
  return validatingSigner(wiredSigner);
}
