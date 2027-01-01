/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import type { Metadata } from "next";
import { NOINDEX_METADATA } from "@/lib/site-metadata";
import { AuthShell, LoginForm } from "@/components/auth-forms";

export const metadata: Metadata = {
  ...NOINDEX_METADATA,
  title: "Student log in — Software Engineering, FUTO",
  description:
    "Log in to MyASES with your email and password. Accounts are checked against the department class list and verified by email.",
};

export default function LoginPage() {
  return (
    <AuthShell
      title="Student log in"
      description="Log in with the email and password you signed up with."
    >
      <LoginForm />
    </AuthShell>
  );
}
