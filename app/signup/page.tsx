// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

// Demo signup, shaped like spec/auth.md section 2: level + reg number are
// checked against a class list, then a 6-digit email code confirms the
// address. This page is a labelled demo of that flow only — the class
// list is sample data in the browser, no email is sent, the code is shown
// on screen, and the password is never stored or checked anywhere.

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WeekMark } from "@/components/week-mark";
import {
  DEMO_SIGNUP_CODE,
  SIGNUP_LEVELS,
  findClassListEntry,
} from "@/lib/demo-portal-data";
import { saveSession } from "@/lib/demo-session";
import type { Level } from "@/lib/sample-data";

type Step = "details" | "code";

export default function SignupPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("details");
  const [level, setLevel] = useState<Level>("200L");
  const [regNumber, setRegNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  // Whether the sample class list matched. Kept internal: the message on
  // screen is the same generic reply either way, as spec/auth.md requires,
  // so the demo does not teach an enumeration leak.
  const [matchedName, setMatchedName] = useState<string | null>(null);

  function submitDetails(event: React.FormEvent) {
    event.preventDefault();
    if (!regNumber.trim()) return setError("Enter your reg number.");
    if (!fullName.trim()) return setError("Enter your full name.");
    if (!email.includes("@")) return setError("Enter a valid email address.");
    if (password.length < 8)
      return setError("Use a password of at least 8 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    setError("");
    const entry = findClassListEntry(level, regNumber);
    setMatchedName(entry ? entry.fullName : null);
    setStep("code");
  }

  function submitCode(event: React.FormEvent) {
    event.preventDefault();
    if (!matchedName || code.trim() !== DEMO_SIGNUP_CODE) {
      setError(
        "That code did not work. Check the code and try again, or go back and re-enter your details.",
      );
      return;
    }
    setError("");
    saveSession({
      // Display name comes from the class list, per spec/auth.md section 6.
      name: matchedName,
      email: email.trim(),
      phone: phone.trim(),
      level,
      regNumber: regNumber.trim().toUpperCase(),
    });
    router.push("/portal");
  }

  return (
    <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center gap-6 px-4 py-16">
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
          <CardTitle className="text-xl">Create your student account</CardTitle>
          <CardDescription>
            Demo of the class-list signup: only a level and reg number on the
            class list can sign up, then an email code confirms the address.
            Here the class list is sample data, no email is sent, and your
            password is never stored.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {step === "details" ? (
            <form className="flex flex-col gap-4" onSubmit={submitDetails}>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="level">Level</Label>
                  <Select
                    value={level}
                    onValueChange={(v) => setLevel(v as Level)}
                  >
                    <SelectTrigger id="level" className="h-10 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SIGNUP_LEVELS.map((l) => (
                        <SelectItem key={l} value={l}>
                          {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="reg">Reg number</Label>
                  <Input
                    id="reg"
                    value={regNumber}
                    onChange={(e) => setRegNumber(e.target.value)}
                    placeholder="2024/200001"
                    autoComplete="off"
                    className="h-10 font-mono"
                  />
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                Only levels with a complete class list are listed. Demo hint:
                try reg number{" "}
                <span className="font-mono">2024/200001</span> at 200L.
              </p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="name">Full name</Label>
                <Input
                  id="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                  className="h-10"
                />
              </div>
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
                <Label htmlFor="phone">Phone (optional)</Label>
                <Input
                  id="phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0800 000 0000"
                  autoComplete="tel"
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
                  autoComplete="new-password"
                  className="h-10"
                />
                <p className="text-sm text-muted-foreground">
                  At least 8 characters. In this demo it is not stored or
                  sent anywhere.
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="confirm">Confirm password</Label>
                <Input
                  id="confirm"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  className="h-10"
                />
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="h-10">
                Continue to email code
              </Button>
            </form>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={submitCode}>
              <p className="text-sm">
                If these details are on the class list, a verification code
                is on its way to the email provided.
              </p>
              <p className="rounded-md bg-secondary px-3 py-2 text-sm text-muted-foreground">
                Demo shortcut: no email is sent, so the sample code is{" "}
                <span className="font-mono font-medium text-foreground">
                  {DEMO_SIGNUP_CODE}
                </span>
                . In the real system the code arrives by email, expires in
                10 minutes and allows 5 attempts.
              </p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="code">6-digit code</Label>
                <Input
                  id="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  className="h-10 font-mono tracking-widest"
                />
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="h-10">
                Verify and open the portal
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-10"
                onClick={() => {
                  setStep("details");
                  setError("");
                  setCode("");
                }}
              >
                Back to details
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="text-accent underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
