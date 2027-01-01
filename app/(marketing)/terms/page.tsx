/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { pageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Terms of use — MyASES",
  description:
    "The terms for using the Department of Software Engineering, FUTO website (MyASES): what it is for, what it is not, and the rules that keep it trustworthy.",
  path: "/terms",
});

/**
 * Same honesty rule as the privacy page: describe the demo as it is
 * today, label account rules as applying when accounts open. These
 * terms need department/HOD review before the pilot (Phase 10);
 * nothing here invents a legal operator — that decision is still open
 * (docs/DECISIONS_NEEDED.md).
 */
const SECTIONS = [
  {
    id: "what-this-is",
    heading: "What MyASES is",
    body: [
      "MyASES is the website of the Department of Software Engineering, Federal University of Technology Owerri (FUTO). It publishes department notices, timetables, course information, project showcases, staff contacts and events, and — when student accounts open — a portal for notices, materials, dues, elections and submissions.",
      "Today this is a demo: the content shown is sample data, not official department records, and student accounts are switched off. Do not rely on demo content for lectures, deadlines or payments.",
    ],
  },
  {
    id: "what-this-is-not",
    heading: "What MyASES is not",
    body: [
      "MyASES does not publish official results or transcripts, does not collect university or School fees, and is not the university records system. Anything official in those areas stays with the university's own channels. Departmental dues, when they open here, are association dues only.",
    ],
  },
  {
    id: "accounts",
    heading: "Accounts (when they open)",
    body: [
      "Accounts are for students on the department class list, checked at sign-up. One account per student. Keep your password to yourself: actions taken from your account are treated as yours, including votes and dues payment records.",
      "You may delete your account at any time from Portal → Settings. Deletion removes your profile, sessions and notification choices; content you published for the department and the audit log remain without identifying you. See the privacy policy for detail.",
    ],
  },
  {
    id: "acceptable-use",
    heading: "Acceptable use",
    body: [
      "Post only content you have the right to share, and keep it accurate: notices, materials and project entries go through approval before they appear publicly. Do not impersonate another student or staff member, do not attempt to access another person's account, and do not interfere with elections — one vote per voter per office, enforced by the system and audited.",
      "Class reps, lecturers, dues officers and admins act in named roles; every approval, confirmation and publication is audit-logged with who did it and when.",
    ],
  },
  {
    id: "notices-and-sharing",
    heading: "Official notices and sharing",
    body: [
      "Official notices are posted on MyASES first. Shares to WhatsApp or elsewhere should carry the link back to the notice on this site, so readers always see the current version. If a shared copy and this site disagree, this site wins.",
    ],
  },
  {
    id: "availability",
    heading: "Availability and changes",
    body: [
      "We aim to keep the site up and accurate, but it is run for the department on a best-effort basis: pages may be unavailable during maintenance, and demo content may change without notice. These terms will be updated before student accounts and the pilot open, and the date above will change when they do.",
    ],
  },
];

export default function TermsPage() {
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 md:px-8 md:py-16">
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-medium">Terms of use</h1>
          <p className="text-sm text-muted-foreground">
            Last updated 1 January 2027
          </p>
          <p className="text-base text-muted-foreground">
            The short version: this is the department&apos;s site, today it
            is a demo with sample data, and when accounts open they are
            one-per-student with an audit trail. The{" "}
            <Link
              href="/privacy"
              className={cn(
                buttonVariants({ variant: "link" }),
                "h-auto p-0 text-base",
              )}
            >
              privacy policy
            </Link>{" "}
            explains how your information is handled.
          </p>
        </div>
        <nav aria-label="Terms of use sections">
          <h2 className="font-display text-lg font-medium">On this page</h2>
          <ul className="mt-2 flex flex-col gap-1">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="inline-flex min-h-11 items-center text-base text-accent underline-offset-4 hover:underline"
                >
                  {section.heading}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {SECTIONS.map((section) => (
          <section
            key={section.id}
            aria-labelledby={section.id}
            className="flex scroll-mt-24 flex-col gap-2"
          >
            <h2
              id={section.id}
              className="font-display text-xl font-medium text-primary"
            >
              {section.heading}
            </h2>
            {section.body.map((paragraph, i) => (
              <p key={i} className="text-base text-foreground">
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
