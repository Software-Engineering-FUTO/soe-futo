/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import type { Metadata } from "next";
import { AuthClosed } from "@/components/auth-closed";

export const metadata: Metadata = {
  title: "Create your account — Software Engineering, FUTO",
  description:
    "Student accounts are not open yet. Sign-up will be checked against the department class list and verified by email.",
};

export default function SignupPage() {
  return <AuthClosed mode="signup" />;
}
