/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Honest closed state for login/signup (Phase 0/1). Real accounts need the
 * class-list-gated signup, email verification, and cookie sessions from
 * spec/auth.md (Phase 2); until the database and email provider are
 * configured there is no form here and nothing collects credentials.
 */

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { WeekMark } from "./week-mark";

export function AuthClosed({ mode }: { mode: "login" | "signup" }) {
  const title = mode === "login" ? "Student log in" : "Create your account";
  return (
    <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center gap-6 px-4 py-16">
      <Link href="/" className="flex items-center gap-2" aria-label="Home">
        <WeekMark />
        <span className="font-display text-base font-medium">
          Software Engineering — FUTO
        </span>
      </Link>
      <Card>
        <CardHeader>
          <Badge variant="secondary" className="w-fit rounded-md">
            Accounts not open yet
          </Badge>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>
            Student accounts are not open yet. When they launch, sign-up will
            be checked against the department class list and verified by
            email — there is no demo sign-in, and this page does not collect
            your email, phone number, or password.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Link href="/announcements" className={cn(buttonVariants(), "h-10")}>
            Read announcements
          </Link>
          <Link
            href="/"
            className={cn(buttonVariants({ variant: "outline" }), "h-10")}
          >
            Back to home
          </Link>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        The portal and admin areas stay closed until real accounts are live.
      </p>
    </div>
  );
}
