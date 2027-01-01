"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { SampleNote } from "@/components/site-blocks";
import {
  validateProfile,
  type ProfileErrors,
  type ProfileField,
  type ProfileFormValues,
} from "@/lib/portal-phase4";
import type { Level } from "@/lib/sample-data";
import type { PortalViewer } from "@/components/portal-shell";

const EMPTY: ProfileFormValues = {
  email: "",
  phone: "",
  skills: "",
  github: "",
  portfolio: "",
};

const FIELD_META: {
  field: ProfileField;
  label: string;
  placeholder: string;
  type: string;
  autoComplete?: string;
  inputMode?: "email" | "tel" | "url";
}[] = [
  { field: "email", label: "Contact email (sample)", placeholder: "you@example.com", type: "email", autoComplete: "email", inputMode: "email" },
  { field: "phone", label: "Phone (sample)", placeholder: "0800 000 0000", type: "tel", autoComplete: "tel", inputMode: "tel" },
  { field: "skills", label: "Skills (sample)", placeholder: "TypeScript, Python, UI design…", type: "text" },
  { field: "github", label: "GitHub link (sample)", placeholder: "https://github.com/you", type: "url", autoComplete: "url", inputMode: "url" },
  { field: "portfolio", label: "Portfolio link (sample)", placeholder: "https://you.example.com", type: "url", autoComplete: "url", inputMode: "url" },
];

export function PortalProfile({
  viewer,
  level,
}: {
  viewer: PortalViewer;
  level: Level;
}) {
  const [saved, setSaved] = useState<ProfileFormValues>(EMPTY);
  const [draft, setDraft] = useState<ProfileFormValues>(EMPTY);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [status, setStatus] = useState<"idle" | "pending" | "saved">("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(saved) && status !== "pending";

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  function setField(field: ProfileField, value: string) {
    setDraft((prev) => ({ ...prev, [field]: value }));
    setStatus((prev) => (prev === "saved" ? "idle" : prev));
    setStatusMessage("");
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const nextErrors = validateProfile(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setStatus("idle");
      setStatusMessage("Sample profile not saved — fix the errors below.");
      requestAnimationFrame(() => errorSummaryRef.current?.focus());
      return;
    }
    setStatus("pending");
    setStatusMessage("Saving sample profile on this page only…");
    timerRef.current = setTimeout(() => {
      setSaved(draft);
      setStatus("saved");
      setStatusMessage(
        "Sample profile kept on this page only — nothing saved on a server.",
      );
      toast.success("Sample profile kept on this page only — nothing stored.");
    }, 450);
  }

  function cancelDraft() {
    setDraft(saved);
    setErrors({});
    setStatus("idle");
    setStatusMessage("Sample draft reset on this page. Nothing was saved.");
  }

  const initials = viewer.name
    .split(" ")
    .map((word) => word[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <section id="profile" className="flex scroll-mt-20 flex-col gap-4">
      <h2 className="font-display text-xl font-medium">Sample profile</h2>
      <SampleNote>
        Demo profile — edits stay on this page only and are not stored on a
        server.
      </SampleNote>
      <Card className="max-w-[640px]">
        <CardHeader className="flex-row items-center gap-3">
          <Avatar className="bg-surface-2">
            <AvatarFallback>{initials || "?"}</AvatarFallback>
          </Avatar>
          <div>
            <CardTitle className="text-lg">{viewer.name}</CardTitle>
            <CardDescription>
              Signed-in viewer from the server session (sample level switcher
              below does not change this).
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-[140px_1fr]">
            <dt className="font-medium">Name (read-only)</dt>
            <dd>
              {viewer.name}{" "}
              <span className="text-muted-foreground">
                — from your signed-in session, not editable here.
              </span>
            </dd>
            <dt className="font-medium">Level (read-only)</dt>
            <dd>
              {viewer.level ? (
                <>
                  {viewer.level}{" "}
                  <span className="text-muted-foreground">
                    — from class list.
                  </span>
                </>
              ) : (
                <>
                  Class-list level is not on this session.{" "}
                  <span className="text-muted-foreground">
                    The header sample-level switcher is currently {level} and
                    is demo-only — it does not set your real level.
                  </span>
                </>
              )}
            </dd>
            <dt className="font-medium">Role (read-only)</dt>
            <dd>
              <span className="capitalize">
                {viewer.role.replaceAll("_", " ")}
              </span>{" "}
              <span className="text-muted-foreground">
                — from your signed-in session.
              </span>
            </dd>
          </dl>

          <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
            {Object.keys(errors).length > 0 ? (
              <div
                ref={errorSummaryRef}
                tabIndex={-1}
                role="alert"
                className="rounded-md border border-destructive bg-background p-3 outline-none"
              >
                <p className="text-sm font-medium text-destructive">
                  Fix these sample profile errors:
                </p>
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {(Object.entries(errors) as [ProfileField, string][]).map(
                    ([field, message]) => (
                      <li key={field}>
                        <a href={`#profile-${field}`} className="underline">
                          {message}
                        </a>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            ) : null}

            {FIELD_META.map((meta) => {
              const errorId = `profile-${meta.field}-error`;
              const message = errors[meta.field];
              return (
                <div key={meta.field} className="flex flex-col gap-2">
                  <Label htmlFor={`profile-${meta.field}`}>{meta.label}</Label>
                  <Input
                    id={`profile-${meta.field}`}
                    type={meta.type}
                    value={draft[meta.field]}
                    onChange={(e) => setField(meta.field, e.target.value)}
                    placeholder={meta.placeholder}
                    autoComplete={meta.autoComplete}
                    inputMode={meta.inputMode}
                    aria-invalid={Boolean(message)}
                    aria-describedby={message ? errorId : undefined}
                    disabled={status === "pending"}
                    className="min-h-11"
                  />
                  {message ? (
                    <p id={errorId} className="text-sm font-medium text-destructive">
                      {message}
                    </p>
                  ) : null}
                </div>
              );
            })}

            <p className="text-sm text-muted-foreground" aria-live="polite">
              {isDirty
                ? "You have unsaved sample changes on this page only."
                : statusMessage}
            </p>

            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                className="min-h-11"
                disabled={status === "pending"}
                aria-busy={status === "pending"}
              >
                {status === "pending"
                  ? "Saving sample profile…"
                  : "Save sample profile (demo)"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={status === "pending"}
                onClick={cancelDraft}
              >
                Reset draft (demo)
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
