// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

// Demo login, shaped like spec/auth.md section 4 (email + password). This
// is not real authentication: there is no server to check against, the
// password is never stored or sent, and any email signs in a sample
// student so the portal can be reviewed. The page says so plainly.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WeekMark } from "@/components/week-mark";
import { getSession, saveSession } from "@/lib/demo-session";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  function signIn(event: React.FormEvent) {
    event.preventDefault();
    if (!email.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Enter your password (at least 8 characters in this demo).");
      return;
    }
    setError("");
    // Reuse the demo profile created at signup when the email matches, so
    // the name/level carry over; otherwise sign in the sample student.
    const existing = getSession();
    if (!existing || existing.email !== email.trim()) {
      saveSession({
        name: "Sample student",
        email: email.trim(),
        phone: "",
        level: "200L",
      });
    }
    router.push("/portal");
  }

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
            Demo only — no real accounts
          </Badge>
          <CardTitle className="text-xl">Student log in</CardTitle>
          <CardDescription>
            Demo login: any email and password signs in a sample student.
            Nothing is checked against a server and your password is never
            stored — it stays in this browser tab only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={signIn}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="h-10"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className="h-10"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="h-10">
              Sign in with sample account
            </Button>
          </form>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="text-accent underline">
          Create an account with your reg number
        </Link>
        . Pick your level inside the portal — notices and the timetable
        re-scope to it.
      </p>
    </div>
  );
}
