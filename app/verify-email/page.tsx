/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import type { Metadata } from "next";
import { NOINDEX_METADATA } from "@/lib/site-metadata";
import { AuthShell, VerifyEmailForm } from "@/components/auth-forms";

export const metadata: Metadata = {
  ...NOINDEX_METADATA,
  title: "Verify your email — Software Engineering, FUTO",
  description:
    "Enter the 6-digit code sent to your email to finish creating your MyASES account.",
};

export default function VerifyEmailPage() {
  return (
    <AuthShell
      title="Verify your email"
      description="Enter the code we sent to your email to activate your account."
    >
      <VerifyEmailForm />
    </AuthShell>
  );
}
