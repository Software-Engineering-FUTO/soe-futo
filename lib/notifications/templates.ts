/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Email templates + canonical-link sharing (Phase 9 / FR-10).
 *
 * Official notices post to MyASES first; WhatsApp shares carry the
 * canonical source link back to the site (build plan Phase 9).
 * `canonicalUrl` is the single place absolute links are built: it needs
 * APP_ORIGIN and returns null without one rather than inventing a host
 * (the production domain is still an open decision). Callers that must
 * send email fail closed on null; share helpers fall back to the path.
 *
 * Every payload value is HTML-escaped before it reaches the html body;
 * subjects are single-line (newlines stripped) so a notice title can
 * never inject extra headers.
 */

import { appOrigin } from "../site-metadata.ts";
import type {
  NotificationKind,
  NotificationPayload,
  RenderedEmail,
} from "./types.ts";

const SITE_LABEL = "MyASES — Software Engineering, FUTO";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/** A payload path is safe only as a same-site absolute path. */
export function isSafeCanonicalPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !/[\s\x00-\x1f\x7f]/.test(path)
  );
}

/**
 * Absolute canonical URL for an in-app path, or null when APP_ORIGIN is
 * unset/invalid or the path is unsafe. Origin comes from the same
 * appOrigin() the metadata layer uses, so links and SEO never disagree.
 */
export function canonicalUrl(
  path: string,
  originValue: string | undefined = process.env.APP_ORIGIN,
): string | null {
  if (!isSafeCanonicalPath(path)) return null;
  const origin = appOrigin(originValue);
  if (!origin) return null;
  return new URL(path, origin).toString();
}

/**
 * WhatsApp share text for an official notice: title first, canonical
 * source link last. Without a configured origin the path is included
 * as-is and `hasAbsoluteLink` is false so the UI can warn instead of
 * silently sharing a broken link.
 */
export function whatsappShare(input: {
  title: string;
  path: string;
  originValue?: string;
}): { text: string; url: string; hasAbsoluteLink: boolean } {
  const link = canonicalUrl(input.path, input.originValue);
  const shown = link ?? input.path;
  const text = `${singleLine(input.title)}\n\nRead it on MyASES: ${shown}`;
  return {
    text,
    url: `https://wa.me/?text=${encodeURIComponent(text)}`,
    hasAbsoluteLink: link !== null,
  };
}

interface TemplateCopy {
  subject: (p: NotificationPayload) => string;
  heading: (p: NotificationPayload) => string;
  intro: (p: NotificationPayload) => string;
  cta: string;
}

const TEMPLATES: Record<NotificationKind, TemplateCopy> = {
  level_notice: {
    subject: (p) =>
      `New ${p.level ? `${singleLine(p.level)} ` : ""}notice: ${singleLine(p.title)}`,
    heading: (p) => singleLine(p.title),
    intro: (p) =>
      `A new notice${p.level ? ` for ${singleLine(p.level)}` : ""} has been posted on MyASES.`,
    cta: "Read the notice",
  },
  dues_deadline: {
    subject: (p) => `Dues deadline reminder: ${singleLine(p.title)}`,
    heading: (p) => singleLine(p.title),
    intro: (p) =>
      `This is a reminder about departmental dues${p.whenText ? ` — ${singleLine(p.whenText)}` : ""}. Check your balance and payment status on MyASES before the deadline.`,
    cta: "View dues",
  },
  ballot_open: {
    subject: (p) => `Voting is open: ${singleLine(p.title)}`,
    heading: (p) => singleLine(p.title),
    intro: (p) =>
      `Voting has opened${p.whenText ? ` (${singleLine(p.whenText)})` : ""}. Your ballot is secret; MyASES records only that you voted, never how.`,
    cta: "Cast your vote",
  },
  ballot_close: {
    subject: (p) => `Voting has closed: ${singleLine(p.title)}`,
    heading: (p) => singleLine(p.title),
    intro: () =>
      "Voting has closed. Results are published on MyASES once they are confirmed.",
    cta: "View election",
  },
  submission_status: {
    subject: (p) =>
      `Submission update${p.statusText ? `: ${singleLine(p.statusText)}` : ""} — ${singleLine(p.title)}`,
    heading: (p) => singleLine(p.title),
    intro: (p) =>
      `The status of your submission changed${p.statusText ? ` to “${singleLine(p.statusText)}”` : ""}. Open MyASES to see reviewer comments and next steps.`,
    cta: "View submission",
  },
};

/**
 * Render one job to an email. Returns null when the canonical link
 * cannot be built (no APP_ORIGIN / unsafe path): the queue treats that
 * as a configuration failure and keeps the job queued, never sends a
 * link-less or wrong-host email.
 */
export function renderNotificationEmail(input: {
  kind: NotificationKind;
  payload: NotificationPayload;
  recipientEmail: string;
  originValue?: string;
}): RenderedEmail | null {
  const link = canonicalUrl(input.payload.path, input.originValue);
  if (!link) return null;
  const copy = TEMPLATES[input.kind];
  const subject = singleLine(copy.subject(input.payload)).slice(0, 200);
  const detail = input.payload.detail?.trim();

  const textLines = [
    copy.heading(input.payload),
    "",
    copy.intro(input.payload),
    ...(detail ? ["", detail] : []),
    "",
    `${copy.cta}: ${link}`,
    "",
    `— ${SITE_LABEL}`,
    "You are receiving this because notifications are on for your MyASES account. Manage them in Portal → Settings.",
  ];

  const html = [
    `<!doctype html><html lang="en"><body style="font-family:system-ui,sans-serif;color:#111;line-height:1.6">`,
    `<h1 style="font-size:20px">${escapeHtml(copy.heading(input.payload))}</h1>`,
    `<p>${escapeHtml(copy.intro(input.payload))}</p>`,
    ...(detail ? [`<p>${escapeHtml(detail)}</p>`] : []),
    `<p><a href="${escapeHtml(link)}" style="color:#016e21;font-weight:600">${escapeHtml(copy.cta)}</a></p>`,
    `<p style="color:#555;font-size:13px">— ${escapeHtml(SITE_LABEL)}<br>`,
    `You are receiving this because notifications are on for your MyASES account. Manage them in Portal → Settings.</p>`,
    `</body></html>`,
  ].join("\n");

  return { to: input.recipientEmail, subject, text: textLines.join("\n"), html };
}
