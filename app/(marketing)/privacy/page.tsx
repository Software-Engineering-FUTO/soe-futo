import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "How the Department of Software Engineering, FUTO website handles your information.",
};

const SECTIONS = [
  {
    id: "what-we-collect",
    heading: "What we collect",
    body: [
      "This landing site has no accounts, no sign-up and no forms, so we do not ask you for your name, email address, phone number or any other personal detail.",
      "When you choose an option in the cookie consent banner, your choice (accepted or declined) is stored in your own browser. Our servers do not receive or store that choice.",
      "Like most websites, our hosting provider may keep standard server logs (for example, the pages requested and technical details your browser sends automatically) to keep the site running and secure. We do not combine these logs with personal identities.",
    ],
  },
  {
    id: "cookies-and-local-storage",
    heading: "Cookies and local storage",
    body: [
      "We use your browser's local storage — not tracking cookies — to remember a single thing: your cookie consent choice, kept under the key “se-futo-consent”.",
      "Choosing Accept records your consent so the banner does not ask you again. Choosing Decline records that you declined, so the banner does not ask you again either. Neither choice enables advertising, analytics or cross-site tracking, because this site uses none of those.",
      "You can clear this record at any time in your browser settings (usually under privacy, cookies or site data: delete stored data for this site). After clearing it, the banner will appear again on your next visit.",
    ],
  },
  {
    id: "what-we-do-not-collect",
    heading: "What we do not collect",
    body: [
      "We do not collect grades, fees, ID numbers or any other official student records on this site. The full department system is designed to store only what is needed — such as name, level, email and phone number — and this landing site collects none of that.",
      "This site uses no analytics or tracking tools, so no advertising profiles are built and no browsing behaviour is measured or sold.",
    ],
  },
  {
    id: "how-information-is-used",
    heading: "How information is used",
    body: [
      "The limited technical information described above (such as server logs) is used only to operate, maintain and secure the website — for example, to fix errors and keep the service available.",
    ],
  },
  {
    id: "sharing",
    heading: "Sharing",
    body: [
      "We do not sell any information. Information is shared only as required — for example, with the hosting provider that serves the site, or where disclosure is required by law.",
    ],
  },
  {
    id: "your-rights",
    heading: "Your rights under the Nigeria Data Protection Act 2023",
    body: [
      "Under the Nigeria Data Protection Act 2023, you have rights over your personal data, including the right to access information held about you, to ask for corrections, to ask for deletion, and to withdraw consent you previously gave.",
      "Because this landing site stores nothing about you on our servers, most requests will have a simple answer: there is nothing to show, correct or delete. Your consent choice lives only in your browser, and withdrawing it is as simple as clearing the site's stored data in your browser settings, as described above.",
      "To exercise any of these rights or ask a question about this policy, contact the department as described below.",
    ],
  },
  {
    id: "changes",
    heading: "Changes to this policy",
    body: [
      "If this policy changes — for example, when the student portal with accounts launches — we will update this page and revise the date above. Please check back occasionally.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-16 md:px-8">
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-medium">Privacy policy</h1>
          <p className="text-sm text-muted-foreground">
            Last updated 26 November 2026
          </p>
          <p className="text-base text-muted-foreground">
            This policy explains how this website of the Department of Software
            Engineering, FUTO handles your information. It is written in plain
            language: the short version is that this landing site collects
            almost nothing about you.
          </p>
        </div>
        {SECTIONS.map((section) => (
          <section
            key={section.id}
            aria-labelledby={section.id}
            className="flex flex-col gap-2"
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
        <section aria-labelledby="contact" className="flex flex-col gap-2">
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
              className={cn(buttonVariants({ variant: "link" }), "h-auto p-0 text-base")}
            >
              staff contacts page
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
