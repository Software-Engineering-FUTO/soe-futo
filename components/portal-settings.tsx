"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Portal settings (Phase 9 notifications + Phase 10 right-to-delete).
 *
 * Honest-state rule, same as the rest of the portal: the preferences
 * and deletion APIs are fail-closed (503) until the database and email
 * provider are wired, so this page loads the real endpoint, shows
 * "not available yet" when it answers 503, and never pretends a choice
 * was saved. Switches render at their defaults, disabled, so the final
 * layout is reviewable today without faking persistence.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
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

interface Preferences {
  levelNotices: boolean;
  duesDeadlines: boolean;
  ballotUpdates: boolean;
  submissionUpdates: boolean;
}

const DEFAULTS: Preferences = {
  levelNotices: true,
  duesDeadlines: true,
  ballotUpdates: true,
  submissionUpdates: true,
};

const SWITCHES: { key: keyof Preferences; label: string; help: string }[] = [
  {
    key: "levelNotices",
    label: "Level notices",
    help: "Email when a new notice is posted for your level.",
  },
  {
    key: "duesDeadlines",
    label: "Dues deadlines",
    help: "Email reminders before a departmental dues deadline.",
  },
  {
    key: "ballotUpdates",
    label: "Ballot open and close",
    help: "Email when voting opens and when it closes.",
  },
  {
    key: "submissionUpdates",
    label: "Submission status",
    help: "Email when a SIWES or project submission changes status.",
  },
];

function csrfHeader(): Record<string, string> {
  const match = document.cookie.match(/(?:^|;\s*)myases-csrf=([^;]+)/);
  return match ? { "x-myases-csrf": decodeURIComponent(match[1]) } : {};
}

export function PortalSettings() {
  const router = useRouter();
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [status, setStatus] = useState<string>("");
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/portal/notification-preferences", { cache: "no-store" })
      .then(async (res) => {
        if (cancelled) return;
        if (res.ok) {
          const body = (await res.json()) as { preferences?: Preferences };
          if (body.preferences) setPrefs(body.preferences);
          setAvailable(true);
        } else {
          setAvailable(false);
        }
      })
      .catch(() => {
        if (!cancelled) setAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(next: Preferences) {
    setPrefs(next);
    setStatus("Saving…");
    try {
      const res = await fetch("/api/portal/notification-preferences", {
        method: "POST",
        headers: { "content-type": "application/json", ...csrfHeader() },
        body: JSON.stringify(next),
      });
      setStatus(
        res.ok
          ? "Notification choices saved."
          : "Could not save. Your choices were not changed on the server.",
      );
      if (!res.ok) setAvailable(false);
    } catch {
      setStatus("Could not save. Check your connection and try again.");
    }
  }

  async function deleteAccount() {
    setDeleting(true);
    setStatus("");
    try {
      const res = await fetch("/api/portal/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json", ...csrfHeader() },
        body: JSON.stringify({ confirm, password }),
      });
      if (res.ok) {
        setStatus("Your account has been deleted. You will be signed out.");
        router.push("/");
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setStatus(
        body?.message ??
          "Account deletion is not available yet. Nothing was deleted.",
      );
    } catch {
      setStatus("Could not reach the server. Nothing was deleted.");
    } finally {
      setDeleting(false);
      setPassword("");
    }
  }

  const disabled = available !== true;

  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Settings</h1>
        <p className="text-base text-muted-foreground">
          Choose which emails MyASES sends you, and manage your account.
        </p>
      </div>

      {available === false && (
        <p
          role="note"
          className="rounded-md border border-border bg-muted/50 px-4 py-3 text-base"
        >
          Notification settings are not available yet — the account backend
          is still switched off, so choices cannot be saved. The switches
          below show the defaults that will apply when accounts open.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Email notifications</CardTitle>
          <CardDescription>
            Official notices are posted on MyASES first; email only points
            you back here. Turning a switch off stops that email — the
            notice itself still appears in the portal.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Email notification choices</legend>
            {SWITCHES.map((item) => (
              <div
                key={item.key}
                className="flex min-h-11 items-center justify-between gap-4 py-2"
              >
                <div className="flex flex-col">
                  <Label htmlFor={`pref-${item.key}`} className="text-base">
                    {item.label}
                  </Label>
                  <p
                    id={`pref-${item.key}-help`}
                    className="text-sm text-muted-foreground"
                  >
                    {item.help}
                  </p>
                </div>
                <input
                  id={`pref-${item.key}`}
                  type="checkbox"
                  role="switch"
                  aria-describedby={`pref-${item.key}-help`}
                  className="size-6 shrink-0 accent-[#016e21] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
                  checked={prefs[item.key]}
                  disabled={disabled}
                  onChange={(e) =>
                    void save({ ...prefs, [item.key]: e.target.checked })
                  }
                />
              </div>
            ))}
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Delete account</CardTitle>
          <CardDescription>
            Deleting removes your profile, sessions, notification choices
            and queued emails, and replaces your email and name with a
            deleted-account marker. Content you published for the
            department and the audit log stay, without identifying you.
            This cannot be undone.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="delete-password">Your password</Label>
            <Input
              id="delete-password"
              type="password"
              autoComplete="current-password"
              className="min-h-11"
              value={password}
              disabled={disabled}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="delete-confirm">
              Type DELETE to confirm
            </Label>
            <Input
              id="delete-confirm"
              type="text"
              autoComplete="off"
              className="min-h-11"
              value={confirm}
              disabled={disabled}
              onChange={(e) => setConfirm(e.target.value)}
              aria-describedby="delete-confirm-help"
            />
            <p id="delete-confirm-help" className="text-sm text-muted-foreground">
              The delete button stays off until the word matches exactly.
            </p>
          </div>
          <Button
            type="button"
            variant="destructive"
            className="min-h-11 self-start"
            disabled={disabled || deleting || confirm !== "DELETE" || !password}
            onClick={() => void deleteAccount()}
          >
            {deleting ? "Deleting…" : "Delete my account"}
          </Button>
        </CardContent>
      </Card>

      <p role="status" aria-live="polite" className="min-h-6 text-base">
        {status}
      </p>
    </div>
  );
}
