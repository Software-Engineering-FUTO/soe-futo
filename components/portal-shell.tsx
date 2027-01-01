"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { Menu } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { WeekMark } from "./week-mark";
import { LEVELS, type Level } from "@/lib/sample-data";

/**
 * The signed-in viewer, resolved and verified on the server by the portal
 * layout (lib/server/auth.ts). The client never invents or stores a session;
 * there is no localStorage demo session anymore.
 */
export interface PortalViewer {
  name: string;
  role: string;
  level?: string;
}

interface PortalState {
  viewer: PortalViewer;
  level: Level;
  setLevel: (level: Level) => void;
}

const PortalContext = createContext<PortalState>({
  viewer: { name: "", role: "student" },
  level: "100L",
  setLevel: () => {},
});

export function usePortal() {
  return useContext(PortalContext);
}

const NAV = [
  { href: "#today", label: "Today" },
  { href: "#notices", label: "Notices" },
  { href: "#timetable", label: "Timetable" },
  { href: "#materials", label: "Materials" },
  { href: "#search", label: "Search" },
  { href: "#profile", label: "Profile" },
];

/* Slice C demo module routes (UI shells only — see docs/BUILD_PLAN.md). */
const MODULE_NAV = [
  { href: "/portal/voting", label: "Voting" },
  { href: "/portal/dues", label: "Dues" },
  { href: "/portal/siwes", label: "SIWES & projects" },
  { href: "/portal/events", label: "Events" },
];

export function PortalShell({
  viewer,
  children,
}: {
  viewer: PortalViewer;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // Level is a view filter only; the account's real level comes from the
  // class-list row on the server once Phase 2 accounts exist.
  const initialLevel = LEVELS.includes(viewer.level as Level)
    ? (viewer.level as Level)
    : "100L";
  const [level, setLevel] = useState<Level>(initialLevel);
  const [open, setOpen] = useState(false);

  return (
    <PortalContext.Provider value={{ viewer, level, setLevel }}>
      <div className="flex min-h-full flex-1">
        <aside className="hidden w-[240px] shrink-0 flex-col gap-1 border-r border-border p-4 md:flex">
          <p className="flex items-center gap-2 px-2 py-2 font-display text-sm font-medium">
            <WeekMark />
            SE — FUTO portal
          </p>
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={`/portal${item.href}`}
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "justify-start",
              )}
            >
              {item.label}
            </Link>
          ))}
          {MODULE_NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  buttonVariants({ variant: active ? "secondary" : "ghost" }),
                  "justify-start",
                )}
              >
                {item.label}
              </Link>
            );
          })}
          <div className="mt-auto flex flex-col gap-2 px-2 pt-4">
            <p className="text-sm text-muted-foreground">
              Signed in as {viewer.name}
            </p>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "ghost" }), "h-10")}
            >
              View public site
            </Link>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 items-center gap-3 border-b border-border px-4 md:px-8">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger
                className={cn(
                  buttonVariants({ variant: "ghost", size: "icon" }),
                  "md:hidden",
                )}
                aria-label="Open portal menu"
              >
                <Menu size={20} />
              </SheetTrigger>
              <SheetContent side="left">
                <SheetHeader>
                  <SheetTitle>Portal menu</SheetTitle>
                </SheetHeader>
                <nav className="flex flex-col gap-1 p-4" aria-label="Portal">
                  {NAV.map((item) => (
                    <Link
                      key={item.href}
                      href={`/portal${item.href}`}
                      onClick={() => setOpen(false)}
                      className={cn(
                        buttonVariants({ variant: "ghost" }),
                        "justify-start",
                      )}
                    >
                      {item.label}
                    </Link>
                  ))}
                  {MODULE_NAV.map((item) => {
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={cn(
                          buttonVariants({
                            variant: active ? "secondary" : "ghost",
                          }),
                          "justify-start",
                        )}
                      >
                        {item.label}
                      </Link>
                    );
                  })}
                </nav>
              </SheetContent>
            </Sheet>
            <p className="font-display text-base font-medium whitespace-nowrap">Student portal</p>
            <Badge variant="secondary" className="hidden rounded-md min-[480px]:inline-flex">
              Demo — sample data
            </Badge>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-sm text-muted-foreground sm:inline">
                Sample level
              </span>
              <Select value={level} onValueChange={(v) => setLevel(v as Level)}>
                <SelectTrigger aria-label="Sample study level (demo)" className="h-10 w-[96px] sm:w-[110px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEVELS.map((l) => (
                    <SelectItem key={l} value={l}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </header>
          <p
            role="note"
            className="border-b border-border bg-muted/50 px-4 py-2 text-sm text-muted-foreground md:px-8"
          >
            Demo portal behind the Phase 0 gate — sample data only. Access
            requires a verified session, and nothing here is recorded on a
            server or changes real records.
          </p>
          <main className="flex-1 px-4 py-8 md:px-8">{children}</main>
        </div>
      </div>
    </PortalContext.Provider>
  );
}
