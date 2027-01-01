/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import type { Metadata } from "next";
import { NOINDEX_METADATA } from "@/lib/site-metadata";
import { AuthShell, SignupForm } from "@/components/auth-forms";

export const metadata: Metadata = {
  ...NOINDEX_METADATA,
  title: "Create your account — Software Engineering, FUTO",
  description:
    "Create a MyASES account. Sign-up is checked against the department class list and verified by email.",
};

export default function SignupPage() {
  return (
    <AuthShell
      title="Create your account"
      description="Enter your registration number to create your account. Your name and level come from the department class list."
    >
      <SignupForm />
    </AuthShell>
  );
}
