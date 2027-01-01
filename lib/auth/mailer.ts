/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Transactional email contract for the auth core.
 *
 * No provider is chosen or faked here: the factory returns no service
 * until a real mailer (provider API key + verified sending domain) is
 * wired in. Implementations must throw on delivery failure so the
 * service can audit it; the user-facing reply stays generic either way.
 */

export interface VerificationCodeEmail {
  to: string;
  /** The 6-digit code. This is the only place it leaves the service. */
  code: string;
  expiresInMinutes: number;
}

export interface AuthMailer {
  sendVerificationCode(email: VerificationCodeEmail): Promise<void>;
}
