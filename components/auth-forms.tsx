/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 2 auth forms (spec/auth.md): class-list-gated signup, email-code
 * verification, and email + password login.
 *
 * Privacy rules baked in here:
 * - Server messages are shown verbatim; fallbacks are the spec's generic
 *   strings, so the UI never reveals whether a reg number or email is on
 *   the class list.
 * - No tokens or session data in localStorage/sessionStorage. Sessions are
 *   HTTP-only cookies set by the API. The only stored value is the email
 *   the student just typed, kept in sessionStorage so the verify page can
 *   prefill it without putting PII in a URL.
 * - 400L is not offered: signup stays closed for 400L until registration
 *   numbers are backfilled onto the class list (spec/auth.md section 6).
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  CircleCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { WeekMark } from "./week-mark";

/* Generic messages — exactly as spec/auth.md words them. */
const SIGNUP_GENERIC =
  "If these details are on the class list, a verification code is on its way to the email provided.";
const LOGIN_GENERIC = "Invalid email or password.";
const VERIFY_GENERIC =
  "That code did not work. It may have expired — request a new code and try again.";
const RESEND_GENERIC =
  "If that email is waiting for verification, a new code is on its way.";
const NOT_OPEN =
  "Accounts are not open yet. When sign-up opens, it will be announced — please check back soon.";
const NETWORK_ERROR =
  "Could not reach the server. Check your connection and try again.";
const RATE_LIMITED = "Too many attempts. Wait a little, then try again.";

const VERIFY_EMAIL_KEY = "myases-verify-email";
const LEVELS = ["100L", "200L", "300L"] as const;

type ApiResult = {
  status: number;
  message?: string;
  redirectTo?: string;
};

async function postJson(
  path: string,
  body: Record<string, string>,
): Promise<ApiResult> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* Non-JSON response: fall back to generic messages. */
  }
  const message =
    typeof data.message === "string"
      ? data.message
      : typeof data.error === "string"
        ? data.error
        : undefined;
  const redirectTo =
    typeof data.redirectTo === "string" && data.redirectTo.startsWith("/")
      ? data.redirectTo
      : undefined;
  return { status: res.status, message, redirectTo };
}

const isOk = (status: number) => status >= 200 && status < 300;

type Notice = { kind: "error" | "success" | "info"; text: string };

function NoticeBox({ notice }: { notice: Notice }) {
  return (
    <div
      role={notice.kind === "error" ? "alert" : "status"}
      className={cn(
        "rounded-lg border px-3.5 py-3 text-sm",
        notice.kind === "error" &&
          "border-destructive/40 bg-destructive/5 text-destructive",
        notice.kind === "success" &&
          "border-success/40 bg-success/5 text-success",
        notice.kind === "info" &&
          "border-border bg-secondary text-foreground",
      )}
    >
      {notice.text}
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** aria-describedby wiring for a field with an optional hint/error. */
function describedBy(id: string, hint?: string, error?: string) {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

const inputClass = "h-11 px-3";

function PasswordField({
  id,
  label,
  autoComplete,
  value,
  onChange,
  hint,
  error,
  disabled,
}: {
  id: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  disabled: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <div className="relative">
        <Input
          id={id}
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className={cn(inputClass, "pr-11")}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          disabled={disabled}
          aria-pressed={shown}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
        >
          {shown ? (
            <EyeOff className="size-4.5" aria-hidden="true" />
          ) : (
            <Eye className="size-4.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </Field>
  );
}

function SubmitButton({
  pending,
  pendingLabel,
  children,
}: {
  pending: boolean;
  pendingLabel: string;
  children: ReactNode;
}) {
  return (
    <Button type="submit" disabled={pending} className="h-11 w-full text-base">
      {pending ? (
        <>
          <LoaderCircle className="size-4.5 animate-spin" aria-hidden="true" />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

function SuccessPanel({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <div className="flex flex-col items-start gap-4">
      <CircleCheck className="size-10 text-success" aria-hidden="true" />
      <div className="flex flex-col gap-1.5">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-xl font-medium outline-none"
        >
          {title}
        </h2>
        <p role="status" className="text-sm text-muted-foreground">
          {text}
        </p>
      </div>
      <div className="flex w-full flex-col gap-3">{children}</div>
    </div>
  );
}

/**
 * Page shell shared by login/signup/verify. Mobile: single column card.
 * Desktop (lg+): the card splits — a tinted explainer panel on the left,
 * the form on the right — so the wide layout is genuinely different, not
 * a stretched phone page.
 */
export function AuthShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center gap-5 px-4 py-10 sm:py-14 lg:max-w-[980px]">
      <Link
        href="/"
        className="flex w-fit min-w-0 items-center gap-2.5 rounded-md"
        aria-label="MyASES home"
      >
        <WeekMark />
        <span className="min-w-0 leading-tight">
          <span className="block font-display text-base font-medium">
            MyASES
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            Software Engineering — FUTO
          </span>
        </span>
      </Link>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="grid lg:grid-cols-[1fr_440px]">
          <aside className="dot-fallback hidden flex-col justify-between gap-10 bg-secondary p-8 lg:flex">
            <div className="flex flex-col gap-3">
              <ShieldCheck className="size-8 text-accent" aria-hidden="true" />
              <p className="font-display text-2xl leading-snug font-medium">
                One account, checked against the class list.
              </p>
              <p className="max-w-[38ch] text-sm text-muted-foreground">
                MyASES accounts belong to Software Engineering students only.
                Sign-up is matched to the department class list, then your
                email is verified once with a code.
              </p>
            </div>
            <ol className="flex flex-col gap-3 text-sm">
              {[
                "Sign up with your level and registration number",
                "Enter the 6-digit code sent to your email",
                "Log in with your email and password",
              ].map((step, i) => (
                <li key={step} className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
                  >
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
          </aside>

          <div className="flex min-w-0 flex-col gap-6 p-5 sm:p-8">
            <div className="flex flex-col gap-1.5">
              <h1 className="font-display text-2xl font-medium">{title}</h1>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>
            {children}
          </div>
        </div>
      </Card>
    </div>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailError(email: string): string | undefined {
  if (!email.trim()) return "Enter your email address.";
  if (!EMAIL_RE.test(email.trim()))
    return "Enter a valid email address, like name@example.com.";
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Log in                                                              */
/* ------------------------------------------------------------------ */

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>(
    {},
  );
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const next = {
      email: emailError(email),
      password: password ? undefined : "Enter your password.",
    };
    setErrors(next);
    if (next.email || next.password) return;

    setPending(true);
    setNotice(null);
    try {
      const res = await postJson("/api/auth/login", {
        email: email.trim(),
        password,
      });
      if (isOk(res.status)) {
        setNotice({
          kind: "success",
          text: "Logged in. Taking you to your portal…",
        });
        router.push(res.redirectTo ?? "/portal");
        router.refresh();
        return;
      }
      if (res.status === 503) setNotice({ kind: "info", text: NOT_OPEN });
      else if (res.status === 429)
        setNotice({ kind: "error", text: RATE_LIMITED });
      else
        setNotice({ kind: "error", text: res.message ?? LOGIN_GENERIC });
    } catch {
      setNotice({ kind: "error", text: NETWORK_ERROR });
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {notice ? <NoticeBox notice={notice} /> : null}

      <Field id="login-email" label="Email" error={errors.email}>
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={pending}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={describedBy("login-email", undefined, errors.email)}
          className={inputClass}
        />
      </Field>

      <PasswordField
        id="login-password"
        label="Password"
        autoComplete="current-password"
        value={password}
        onChange={setPassword}
        error={errors.password}
        disabled={pending}
      />

      <SubmitButton pending={pending} pendingLabel="Logging in…">
        Log in
      </SubmitButton>

      <div className="flex flex-col gap-2 text-sm">
        <p className="text-muted-foreground">
          New to MyASES?{" "}
          <Link
            href="/signup"
            className="font-medium text-accent underline-offset-4 hover:underline"
          >
            Create your account
          </Link>
        </p>
        <p className="text-muted-foreground">
          Signed up but not verified yet?{" "}
          <Link
            href="/verify-email"
            className="font-medium text-accent underline-offset-4 hover:underline"
          >
            Enter your verification code
          </Link>
        </p>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Sign up                                                             */
/* ------------------------------------------------------------------ */

type SignupErrors = Partial<
  Record<"level" | "regNumber" | "fullName" | "email" | "phone" | "password", string>
>;

export function SignupForm() {
  const [level, setLevel] = useState("");
  const [regNumber, setRegNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<SignupErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const next: SignupErrors = {
      level: level ? undefined : "Select your level.",
      regNumber: regNumber.trim()
        ? undefined
        : "Enter your registration number.",
      fullName: fullName.trim() ? undefined : "Enter your full name.",
      email: emailError(email),
      password:
        password.length >= 10
          ? undefined
          : "Use at least 10 characters for your password.",
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;

    setPending(true);
    setNotice(null);
    try {
      const body: Record<string, string> = {
        level,
        regNumber: regNumber.trim(),
        fullName: fullName.trim(),
        email: email.trim(),
        password,
      };
      if (phone.trim()) body.phone = phone.trim();
      const res = await postJson("/api/auth/signup", body);
      if (isOk(res.status)) {
        try {
          sessionStorage.setItem(VERIFY_EMAIL_KEY, email.trim());
        } catch {
          /* Prefill is a convenience only. */
        }
        setDone(res.message ?? SIGNUP_GENERIC);
        return;
      }
      if (res.status === 503) setNotice({ kind: "info", text: NOT_OPEN });
      else if (res.status === 429)
        setNotice({ kind: "error", text: RATE_LIMITED });
      else
        setNotice({
          kind: "error",
          text: res.message ?? "Check your details and try again.",
        });
    } catch {
      setNotice({ kind: "error", text: NETWORK_ERROR });
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <SuccessPanel title="Check your email" text={done}>
        <Link
          href="/verify-email"
          className={cn(buttonVariants(), "h-11 w-full text-base")}
        >
          Enter verification code
        </Link>
        <Link
          href="/login"
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-11 w-full text-base",
          )}
        >
          Back to log in
        </Link>
      </SuccessPanel>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {notice ? <NoticeBox notice={notice} /> : null}

      <p className="text-sm text-muted-foreground">
        Sign-up only works if your level and registration number are on the
        department class list. 400L sign-up is closed for now — it opens once
        400L registration numbers are on the list.
      </p>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="signup-level" label="Level" error={errors.level}>
          <div className="relative">
            <select
              id="signup-level"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              disabled={pending}
              aria-invalid={errors.level ? true : undefined}
              aria-describedby={describedBy(
                "signup-level",
                undefined,
                errors.level,
              )}
              className="h-11 w-full min-w-0 appearance-none rounded-lg border border-input bg-transparent px-3 pr-10 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20"
            >
              <option value="" disabled>
                Select level
              </option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-3 size-4.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
        </Field>

        <Field
          id="signup-reg"
          label="Registration number"
          error={errors.regNumber}
        >
          <Input
            id="signup-reg"
            type="text"
            autoComplete="off"
            inputMode="numeric"
            value={regNumber}
            onChange={(e) => setRegNumber(e.target.value)}
            disabled={pending}
            aria-invalid={errors.regNumber ? true : undefined}
            aria-describedby={describedBy(
              "signup-reg",
              undefined,
              errors.regNumber,
            )}
            className={inputClass}
          />
        </Field>
      </div>

      <Field id="signup-name" label="Full name" error={errors.fullName}>
        <Input
          id="signup-name"
          type="text"
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={pending}
          aria-invalid={errors.fullName ? true : undefined}
          aria-describedby={describedBy(
            "signup-name",
            undefined,
            errors.fullName,
          )}
          className={inputClass}
        />
      </Field>

      <Field
        id="signup-email"
        label="Email"
        hint="Your verification code will be sent here."
        error={errors.email}
      >
        <Input
          id="signup-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={pending}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={describedBy(
            "signup-email",
            "hint",
            errors.email,
          )}
          className={inputClass}
        />
      </Field>

      <Field
        id="signup-phone"
        label="Phone (optional)"
        error={errors.phone}
      >
        <Input
          id="signup-phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          disabled={pending}
          className={inputClass}
        />
      </Field>

      <PasswordField
        id="signup-password"
        label="Password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        hint="At least 10 characters."
        error={errors.password}
        disabled={pending}
      />

      <SubmitButton pending={pending} pendingLabel="Creating account…">
        Create account
      </SubmitButton>

      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-accent underline-offset-4 hover:underline"
        >
          Log in
        </Link>
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Verify email                                                        */
/* ------------------------------------------------------------------ */

export function VerifyEmailForm() {
  /* Prefill from signup without putting the email in a URL. */
  const savedEmail = useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return sessionStorage.getItem(VERIFY_EMAIL_KEY) ?? "";
      } catch {
        return "";
      }
    },
    () => "",
  );
  const [emailInput, setEmail] = useState<string | null>(null);
  const email = emailInput ?? savedEmail;
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<{ email?: string; code?: string }>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const next = {
      email: emailError(email),
      code: /^\d{6}$/.test(code.trim())
        ? undefined
        : "Enter the 6-digit code from your email.",
    };
    setErrors(next);
    if (next.email || next.code) return;

    setPending(true);
    setNotice(null);
    try {
      const res = await postJson("/api/auth/verify", {
        email: email.trim(),
        code: code.trim(),
      });
      if (isOk(res.status)) {
        try {
          sessionStorage.removeItem(VERIFY_EMAIL_KEY);
        } catch {
          /* Nothing to clean up. */
        }
        setDone(true);
        return;
      }
      if (res.status === 503) setNotice({ kind: "info", text: NOT_OPEN });
      else if (res.status === 429)
        setNotice({ kind: "error", text: RATE_LIMITED });
      else
        setNotice({ kind: "error", text: res.message ?? VERIFY_GENERIC });
    } catch {
      setNotice({ kind: "error", text: NETWORK_ERROR });
    } finally {
      setPending(false);
    }
  }

  async function onResend() {
    if (resending || cooldown > 0) return;
    const err = emailError(email);
    if (err) {
      setErrors((prev) => ({ ...prev, email: err }));
      return;
    }
    setResending(true);
    setNotice(null);
    try {
      const res = await postJson("/api/auth/resend", { email: email.trim() });
      if (res.status === 503) {
        setNotice({ kind: "info", text: NOT_OPEN });
      } else if (res.status === 429) {
        setNotice({ kind: "error", text: RATE_LIMITED });
        setCooldown(60);
      } else {
        /* Generic either way — never confirm the email is pending. */
        setNotice({ kind: "success", text: res.message ?? RESEND_GENERIC });
        setCooldown(60);
      }
    } catch {
      setNotice({ kind: "error", text: NETWORK_ERROR });
    } finally {
      setResending(false);
    }
  }

  if (done) {
    return (
      <SuccessPanel
        title="Email verified"
        text="Your account is active. Log in with your email and password to open your portal."
      >
        <Link
          href="/login"
          className={cn(buttonVariants(), "h-11 w-full text-base")}
        >
          Log in
        </Link>
      </SuccessPanel>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {notice ? <NoticeBox notice={notice} /> : null}

      <Field id="verify-email" label="Email" error={errors.email}>
        <Input
          id="verify-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={pending}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={describedBy(
            "verify-email",
            undefined,
            errors.email,
          )}
          className={inputClass}
        />
      </Field>

      <Field
        id="verify-code"
        label="Verification code"
        hint="The 6-digit code from your email. It expires after 10 minutes."
        error={errors.code}
      >
        <Input
          id="verify-code"
          type="text"
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          disabled={pending}
          aria-invalid={errors.code ? true : undefined}
          aria-describedby={describedBy("verify-code", "hint", errors.code)}
          className={cn(
            inputClass,
            "font-mono text-lg tracking-[0.35em] placeholder:tracking-normal",
          )}
          placeholder="123456"
        />
      </Field>

      <SubmitButton pending={pending} pendingLabel="Verifying…">
        Verify email
      </SubmitButton>

      <div className="flex flex-col gap-2 text-sm">
        <p className="text-muted-foreground">
          Did not get a code?{" "}
          <button
            type="button"
            onClick={onResend}
            disabled={resending || cooldown > 0 || pending}
            className="font-medium text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
          >
            {resending
              ? "Sending…"
              : cooldown > 0
                ? `Resend code (${cooldown}s)`
                : "Resend code"}
          </button>
        </p>
        <p className="text-muted-foreground">
          Already verified?{" "}
          <Link
            href="/login"
            className="font-medium text-accent underline-offset-4 hover:underline"
          >
            Log in
          </Link>
          {" · "}
          No account yet?{" "}
          <Link
            href="/signup"
            className="font-medium text-accent underline-offset-4 hover:underline"
          >
            Create one
          </Link>
        </p>
      </div>
    </form>
  );
}
