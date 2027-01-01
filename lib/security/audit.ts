/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Audit-log primitive (build plan Phase 1; spec/auth.md section 7).
 *
 * Every state change and auth event should produce one AuditEvent. Phase 2
 * adds the append-only `audit_log` table and a database sink; until then the
 * only sink is in-memory (tests) — callers must not pretend events persist.
 *
 * Metadata is sanitized by allowlist shape: only primitive values survive,
 * sensitive-looking keys are redacted, and strings are truncated, so a
 * careless caller cannot write passwords, tokens, codes, or emails to the log.
 */

export type AuditAction =
  | "auth.signup_started"
  | "auth.verified"
  | "auth.login"
  | "auth.login_failed"
  | "auth.refresh_reuse_detected"
  | "auth.logout"
  | "auth.password_changed"
  | "authz.denied"
  | "content.created"
  | "content.updated"
  | "content.deleted"
  | "content.approved"
  | "content.published"
  | (string & {});

export interface AuditEvent {
  /** ISO-8601 UTC timestamp. */
  at: string;
  /** Principal id, or "anonymous" / "system". Never an email. */
  actor: string;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface AuditSink {
  write(event: AuditEvent): Promise<void> | void;
}

const SENSITIVE_KEY =
  /pass(word)?|token|secret|code|cookie|authorization|email|phone|reg_?number/i;
const MAX_METADATA_KEYS = 20;
const MAX_VALUE_LENGTH = 200;

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined,
): AuditEvent["metadata"] {
  const clean: AuditEvent["metadata"] = {};
  if (!metadata) return clean;
  for (const [key, value] of Object.entries(metadata).slice(0, MAX_METADATA_KEYS)) {
    if (SENSITIVE_KEY.test(key)) {
      clean[key] = "[redacted]";
    } else if (typeof value === "string") {
      clean[key] = value.slice(0, MAX_VALUE_LENGTH);
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      clean[key] = value;
    }
    // Objects/arrays/functions are dropped rather than serialized.
  }
  return clean;
}

export function createAuditEvent(input: {
  actor: string;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  at?: Date;
}): AuditEvent {
  return {
    at: (input.at ?? new Date()).toISOString(),
    actor: input.actor || "anonymous",
    action: input.action,
    ...(input.targetType ? { targetType: input.targetType } : {}),
    ...(input.targetId ? { targetId: input.targetId } : {}),
    metadata: sanitizeAuditMetadata(input.metadata),
  };
}

/** Test/dev sink. Not durable — see module comment. */
export class InMemoryAuditSink implements AuditSink {
  readonly events: AuditEvent[] = [];
  write(event: AuditEvent): void {
    this.events.push(event);
  }
}

/**
 * Record an event. Sink failures propagate by default so security-relevant
 * actions can fail closed; pass `bestEffort` only for non-critical events.
 */
export async function recordAudit(
  sink: AuditSink,
  input: Parameters<typeof createAuditEvent>[0],
  options: { bestEffort?: boolean } = {},
): Promise<AuditEvent> {
  const event = createAuditEvent(input);
  try {
    await sink.write(event);
  } catch (error) {
    if (!options.bestEffort) throw error;
  }
  return event;
}
