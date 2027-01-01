// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// Admin shell behind the Phase 0 gate (proxy.ts + admin layout verify an
// admin session server-side). Content is still sample data, and the
// header badge says so on every admin screen.

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { WeekMark } from "./week-mark";

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex h-16 items-center gap-3 border-b border-border px-4 md:px-8">
        <Link href="/" className="flex items-center gap-2" aria-label="Home">
          <WeekMark />
          <span className="font-display text-base font-medium whitespace-nowrap">
            SE — FUTO admin
          </span>
        </Link>
        <Badge variant="secondary" className="hidden rounded-md sm:inline-flex">
          Demo — sample data
        </Badge>
        <div className="ml-auto flex items-center gap-1">
          <Link
            href="/portal"
            className={cn(buttonVariants({ variant: "ghost" }), "whitespace-nowrap")}
          >
            Student portal
          </Link>
          <Link
            href="/"
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "hidden sm:inline-flex",
            )}
          >
            View site
          </Link>
        </div>
      </header>
      <p
        role="note"
        className="border-b border-border bg-muted/50 px-4 py-2 text-sm text-muted-foreground md:px-8"
      >
        Demo admin behind the Phase 0 gate — sample data only. Access
        requires a verified admin session, and nothing here reads or
        changes real accounts or records.
      </p>
      <main className="flex-1 px-4 py-8 md:px-8">{children}</main>
    </div>
  );
}
