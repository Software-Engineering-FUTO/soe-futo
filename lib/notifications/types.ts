/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Notification contract (Phase 9 / FR-10, migration 0009).
 *
 * One job = one email to one user. Producers (notices, dues, elections,
 * submissions) enqueue through lib/notifications/queue.ts; they never
 * send directly, so a provider outage can never fail the user action
 * that triggered the notice. Web push is out of scope until after the
 * pilot (build plan Phase 9).
 */

export const NOTIFICATION_KINDS = [
  "level_notice",
  "dues_deadline",
  "ballot_open",
  "ballot_close",
  "submission_status",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export function isNotificationKind(value: unknown): value is NotificationKind {
  return (
    typeof value === "string" &&
    (NOTIFICATION_KINDS as readonly string[]).includes(value)
  );
}

/** Per-user opt-outs. Every kind defaults on; absence of a row = defaults. */
export interface NotificationPreferences {
  levelNotices: boolean;
  duesDeadlines: boolean;
  ballotUpdates: boolean;
  submissionUpdates: boolean;
}

export const DEFAULT_PREFERENCES: NotificationPreferences = {
  levelNotices: true,
  duesDeadlines: true,
  ballotUpdates: true,
  submissionUpdates: true,
};

/** Which preference gates which kind. Ballot open and close share one switch. */
export const PREFERENCE_FOR_KIND: Record<
  NotificationKind,
  keyof NotificationPreferences
> = {
  level_notice: "levelNotices",
  dues_deadline: "duesDeadlines",
  ballot_open: "ballotUpdates",
  ballot_close: "ballotUpdates",
  submission_status: "submissionUpdates",
};

/**
 * Template variables. All values are plain display strings prepared by
 * the producer (dates already formatted for Africa/Lagos). `path` is the
 * canonical in-app path (e.g. "/announcements/<id>"); the absolute link
 * is built at render time from APP_ORIGIN, never stored with a host, so
 * a domain change cannot strand queued jobs on the old host.
 * Never put passwords, codes, tokens or reg numbers in a payload.
 */
export interface NotificationPayload {
  /** Headline of the underlying item (notice title, dues item, election). */
  title: string;
  /** Optional one-paragraph detail. */
  detail?: string;
  /** Level tag where relevant, e.g. "200L". */
  level?: string;
  /** Pre-formatted deadline / window text, Africa/Lagos. */
  whenText?: string;
  /** Submission status label, e.g. "Needs changes". */
  statusText?: string;
  /** Canonical in-app path the email links to. Must start with "/". */
  path: string;
}

export type NotificationJobStatus = "queued" | "sending" | "sent" | "dead";

export interface NotificationJob {
  id: string;
  userId: string;
  recipientEmail: string;
  kind: NotificationKind;
  payload: NotificationPayload;
  dedupeKey: string;
  status: NotificationJobStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lockedAt: Date | null;
  lastError: string | null;
  sentAt: Date | null;
  createdAt: Date;
}

/** What a producer hands to enqueue; the store fills id/timestamps. */
export interface NewNotificationJob {
  userId: string;
  recipientEmail: string;
  kind: NotificationKind;
  payload: NotificationPayload;
  /**
   * Stable per (event, user), e.g. "notice:<noticeId>:<userId>".
   * Re-enqueueing the same key is a no-op, so producers may retry safely.
   */
  dedupeKey: string;
  maxAttempts?: number;
  /** Earliest send time; defaults to now. Used for deadline reminders. */
  notBefore?: Date;
}

/** A rendered email, ready for a provider adapter. */
export interface RenderedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Provider adapter contract. Implementations must throw on delivery
 * failure (the queue retries); returning normally means the provider
 * accepted the message. No provider is wired in this repo yet — see
 * factory.ts, which stays fail-closed until one is.
 */
export interface NotificationSender {
  send(email: RenderedEmail): Promise<void>;
}
