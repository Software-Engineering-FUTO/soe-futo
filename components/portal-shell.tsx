// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

// Demo portal shell. The "session" is a sample profile in localStorage
// (lib/demo-session.ts), not real authentication — the header badge says
// so on every portal screen.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { Menu } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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
import {
  clearSession,
  getSession,
  saveSession,
  type DemoSession,
} from "@/lib/demo-session";
import { LEVELS, type Level } from "@/lib/sample-data";

interface PortalState {
  session: DemoSession | null;
  level: Level;
  setLevel: (level: Level) => void;
  updateSession: (patch: Partial<DemoSession>) => void;
}

const PortalContext = createContext<PortalState>({
  session: null,
  level: "200L",
  setLevel: () => {},
  updateSession: () => {},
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

export function PortalShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [stored] = useState(() => {
    const s = getSession();
    return { session: s, level: s?.level ?? ("200L" as Level) };
  });
  const [session, setSession] = useState<DemoSession | null>(stored.session);
  const [level, setLevelState] = useState<Level>(stored.level);
  const [open, setOpen] = useState(false);

  function setLevel(next: Level) {
    setLevelState(next);
    if (session) {
      const updated = { ...session, level: next };
      setSession(updated);
      saveSession(updated);
    }
  }

  function updateSession(patch: Partial<DemoSession>) {
    if (!session) return;
    const updated = { ...session, ...patch };
    setSession(updated);
    saveSession(updated);
  }

  function signOut() {
    clearSession();
    setSession(null);
    router.push("/login");
  }

  const navLinks = (onNavigate?: () => void) => (
    <>
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={`/portal${item.href}`}
          onClick={onNavigate}
          className={cn(buttonVariants({ variant: "ghost" }), "justify-start")}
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
            onClick={onNavigate}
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
    </>
  );

  return (
    <PortalContext.Provider value={{ session, level, setLevel, updateSession }}>
      <div className="flex min-h-full flex-1">
        <aside className="hidden w-[240px] shrink-0 flex-col gap-1 border-r border-border p-4 md:flex">
          <p className="flex items-center gap-2 px-2 py-2 font-display text-sm font-medium">
            <WeekMark />
            SE — FUTO portal
          </p>
          <nav className="flex flex-col gap-1" aria-label="Portal">
            {navLinks()}
          </nav>
          <div className="mt-auto flex flex-col gap-2 px-2 pt-4">
            <p className="text-sm text-muted-foreground">
              {session
                ? `Signed in as ${session.name} (demo)`
                : "Sample viewer (demo)"}
            </p>
            {session ? (
              <Button variant="outline" className="h-10" onClick={signOut}>
                Sign out
              </Button>
            ) : (
              <Link href="/login" className={cn(buttonVariants(), "h-10")}>
                Log in
              </Link>
            )}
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
                  {navLinks(() => setOpen(false))}
                  {session ? (
                    <Button
                      variant="outline"
                      className="mt-4 h-10"
                      onClick={signOut}
                    >
                      Sign out
                    </Button>
                  ) : (
                    <Link
                      href="/login"
                      onClick={() => setOpen(false)}
                      className={cn(buttonVariants(), "mt-4 h-10")}
                    >
                      Log in
                    </Link>
                  )}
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
            Demo portal — sample account and sample data only. This is not
            real login or authentication, and nothing here is recorded on a
            server or changes real records.
          </p>
          <main className="flex-1 px-4 py-8 md:px-8">{children}</main>
        </div>
      </div>
    </PortalContext.Provider>
  );
}
