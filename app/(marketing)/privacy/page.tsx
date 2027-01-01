/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { pageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Privacy policy — MyASES",
  description:
    "How the Department of Software Engineering, FUTO website handles your information, written against the Nigeria Data Protection Act 2023 principles.",
  path: "/privacy",
});

/**
 * Honesty rule for this page: describe what the site does today first,
 * and label everything about future student accounts as planned. The
 * auth backend is built but fail-closed (no database or email provider
 * wired), so no account data is collected yet. Update this page before
 * accounts open, not after.
 */
const SECTIONS = [
  {
    id: "where-things-stand",
    heading: "Where things stand today",
    body: [
      "This is the demo public site for the Department of Software Engineering, FUTO. The announcements, timetables, courses, projects, staff contacts and events shown here are sample data, not official department records.",
      "Student accounts are not open yet. Log-in and sign-up pages exist so the flow can be reviewed, but the account backend is switched off: submitting those forms does not create an account and does not store the details you typed. Please do not type a password you use anywhere else into a demo form.",
      "Because so little is collected today, most of this policy is short. The section “When student accounts open” explains what will change, so you can judge the plan before it goes live.",
    ],
  },
  {
    id: "what-we-collect-now",
    heading: "What we collect now",
    body: [
      "Your cookie-banner choice. When you choose Accept or Decline, that single choice is stored in your own browser under the key “se-futo-consent”. Our servers do not receive or store it.",
      "A sign-up email prefill, only if you use the demo sign-up form. The email address you typed is kept in your browser's session storage under the key “myases-verify-email” so the verify-email page can prefill it without putting it in a web address. It is removed when verification finishes and cleared when the tab closes; it is not sent to us as a stored record while accounts are closed.",
      "Standard hosting logs. Like most websites, our hosting provider (Cloudflare) may keep technical logs — for example the pages requested, the time, and details your browser sends automatically — to keep the site running and secure. We do not combine these logs with personal identities, and we do not use them to profile you.",
    ],
  },
  {
    id: "cookies-and-local-storage",
    heading: "Cookies and browser storage",
    body: [
      "Today this site sets no tracking cookies and runs no analytics or advertising tools. The only browser storage it uses is the two items above: your banner choice in local storage, and the sign-up email prefill in session storage.",
      "Choosing Accept or Decline only records that choice so the banner stops asking. Neither option switches on tracking, because there is none to switch on.",
      "You can clear both items at any time in your browser settings (usually under privacy, cookies or site data: delete stored data for this site). After clearing, the banner will appear again on your next visit.",
    ],
  },
  {
    id: "what-we-do-not-collect",
    heading: "What we do not collect",
    body: [
      "We do not collect grades, results, transcripts, university or School fees, or official student records on this site. Those stay with the university's own systems.",
      "We build no advertising profiles, measure no browsing behaviour for marketing, and sell no information to anyone.",
    ],
  },
  {
    id: "when-accounts-open",
    heading: "When student accounts open (planned, not live)",
    body: [
      "When the student portal opens, sign-up will be checked against the department class list. The account record is designed to hold only what the portal needs: your name and level from the class list, your registration number for that check, the email address you sign up with, and a securely hashed password — never the password itself.",
      "Email verification codes will be stored only as hashes and will expire quickly. Staying signed in will use cookies that your browser sends back to us: a short-lived session cookie and a rotating refresh cookie (both “HttpOnly”, so page scripts cannot read them), plus a cross-site-request-forgery protection cookie. These are strictly necessary for sign-in; they are not advertising or analytics cookies.",
      "Actions that matter — for example posting a notice, approving content or changing a role — will be recorded in an audit log (who did what, and when) so mistakes and misuse can be traced and undone. The audit log is for accountability, not for monitoring students' reading habits.",
      "Before accounts open, this page will be updated with the actual database and email providers used and how long each kind of record is kept. We will not open accounts on a promise this page has not made yet.",
    ],
  },
  {
    id: "notification-emails",
    heading: "Notification emails (planned, not live)",
    body: [
      "When accounts open, MyASES will email you about level notices, dues deadlines, ballot open and close, and submission status changes. Each kind has its own switch in Portal → Settings, and turning one off stops that email — the notice itself still appears in the portal. Official notices are posted on MyASES first; email only links back to them.",
      "Queued emails are stored with the address they are going to until they are sent or finally fail, then kept as a delivery record. Deleting your account deletes queued and past notification records with it.",
    ],
  },
  {
    id: "deleting-your-account",
    heading: "Deleting your account (planned, not live)",
    body: [
      "You will be able to delete your account yourself from Portal → Settings, confirmed with your password. Deletion removes your profile, sign-in sessions, verification codes, notice read states, notification choices and queued emails, and replaces your email address and name with a deleted-account marker so you can no longer sign in.",
      "Two things stay, without identifying you: content you published for the department (for example a notice or material, now shown as from a deleted account) and the audit log of who did what, which keeps an opaque account number rather than your name or email. The department class-list row itself is a department record and is not deleted by deleting your account; ask the department office if that record is wrong.",
    ],
  },
  {
    id: "principles",
    heading: "The principles we follow (NDPA 2023)",
    body: [
      "We handle personal data under the Nigeria Data Protection Act 2023. In plain language, that means: we collect data lawfully, fairly and transparently, and tell you why; we use it only for the purpose it was collected for (purpose limitation); we collect the minimum needed (data minimisation); we keep it accurate and let you correct it; we keep it no longer than needed (storage limitation); we protect it with appropriate security (integrity and confidentiality); and we can account for how it was handled (accountability).",
      "Where we rely on your consent — for example the cookie banner choice — you can withdraw it as easily as you gave it, by clearing the site's stored data in your browser.",
    ],
  },
  {
    id: "how-information-is-used",
    heading: "How information is used",
    body: [
      "The limited technical information described above is used only to operate, maintain and secure the website — for example, to fix errors, prevent abuse and keep the service available.",
      "When accounts open, account data will be used only to run the portal for you: signing you in, showing your level's notices, timetable and materials, and the module features you choose to use. It will not be used for advertising.",
    ],
  },
  {
    id: "sharing",
    heading: "Sharing and service providers",
    body: [
      "We do not sell personal information. It is shared only with the providers needed to run the site — today, the hosting provider that serves these pages — or where disclosure is required by law.",
      "The database and email providers for student accounts have not been wired up yet. They will be named here before accounts open, and they will only ever receive the data their part of the service needs.",
    ],
  },
  {
    id: "your-rights",
    heading: "Your rights under the Nigeria Data Protection Act 2023",
    body: [
      "Under the Nigeria Data Protection Act 2023 you have rights over your personal data, including the right to be informed, to access information held about you, to ask for corrections, to ask for deletion, to restrict or object to some processing, to data portability where it applies, and to withdraw consent you previously gave.",
      "Today, because this demo site stores nothing about you on our servers, most requests will have a simple answer: there is nothing to show, correct or delete. Your banner choice and any sign-up prefill live only in your browser, and you can erase them yourself as described above.",
      "If you believe your data has been handled wrongly, you may also complain to the Nigeria Data Protection Commission (NDPC). We would rather hear from you first so we can put it right — contact the department as described below.",
    ],
  },
  {
    id: "changes",
    heading: "Changes to this policy",
    body: [
      "If this policy changes — most importantly when student accounts, a database or an email provider go live — we will update this page and revise the date above before the change takes effect. Please check back occasionally.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 md:px-8 md:py-16">
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-medium">Privacy policy</h1>
          <p className="text-sm text-muted-foreground">
            Last updated 1 January 2027
          </p>
          <p className="text-base text-muted-foreground">
            This policy explains how this website of the Department of
            Software Engineering, FUTO handles your information. The short
            version: today this demo site collects almost nothing about you,
            and this page says plainly what will change when student
            accounts open.
          </p>
        </div>
        <nav aria-label="Privacy policy sections">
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
            <li>
              <a
                href="#contact"
                className="inline-flex min-h-11 items-center text-base text-accent underline-offset-4 hover:underline"
              >
                Contact
              </a>
            </li>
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
        <section
          aria-labelledby="contact"
          className="flex scroll-mt-24 flex-col gap-2"
        >
          <h2
            id="contact"
            className="font-display text-xl font-medium text-primary"
          >
            Contact
          </h2>
          <p className="text-base text-foreground">
            If you have questions about this policy or wish to exercise your
            rights, reach the department through the{" "}
            <Link
              href="/staff"
              className={cn(
                buttonVariants({ variant: "link" }),
                "h-auto p-0 text-base",
              )}
            >
              staff contacts page
            </Link>
            . A named data-protection contact will be published here before
            student accounts open; until then, the department office is the
            route for privacy questions. See also the{" "}
            <Link
              href="/terms"
              className={cn(
                buttonVariants({ variant: "link" }),
                "h-auto p-0 text-base",
              )}
            >
              terms of use
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
