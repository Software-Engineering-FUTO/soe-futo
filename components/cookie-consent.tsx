/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "se-futo-consent";

export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const readStoredChoice = () => {
      try {
        if (window.localStorage.getItem(STORAGE_KEY) === null) {
          setVisible(true);
        }
      } catch {
        setVisible(true);
      }
    };

    readStoredChoice();
  }, []);

  function choose(value: "accepted" | "declined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Storage unavailable (private mode): hide for this visit only.
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Cookie consent"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto w-auto max-w-[640px] md:inset-x-8 md:bottom-8"
    >
      <Card className="border-primary/25 bg-card">
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center md:p-6">
          <p className="flex-1 text-sm text-foreground">
            This site uses no tracking or analytics. We only remember your choice here, in your own browser.{" "}
            <Link
              href="/privacy"
              className={cn(buttonVariants({ variant: "link" }), "h-auto p-0 text-sm")}
            >
              Privacy policy
            </Link>
          </p>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 px-4"
              onClick={() => choose("declined")}
            >
              Decline
            </Button>
            <Button type="button" className="h-11 px-4" onClick={() => choose("accepted")}>
              Accept
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
