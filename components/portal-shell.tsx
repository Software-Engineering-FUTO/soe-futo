"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { Menu, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { WeekMark } from "./week-mark";
import { LEVELS, type Level } from "@/lib/sample-data";
import {
  isPortalNavActive,
  portalNavForViewer,
  type PortalNavItem,
} from "@/lib/portal-nav";

/**
 * The signed-in viewer, resolved and verified on the server by the portal
 * layout (lib/server/auth.ts). The client never invents or stores a session.
 * The level comes from the viewer's class-list row — there is no level
 * switcher; it is read-only here.
 */
export interface PortalViewer {
  name: string;
  role: string;
  level?: string;
}

interface PortalState {
  viewer: PortalViewer;
  level: Level;
}

const PortalContext = createContext<PortalState>({
  viewer: { name: "", role: "student" },
  level: "100L",
});

export function usePortal() {
  return useContext(PortalContext);
}

/* Mobile bottom bar: the five everyday sections; the rest live in the
 * hamburger sheet so the bar stays tappable at 390px. */
const BOTTOM_HREFS = [
  "/portal",
  "/portal/notices",
  "/portal/timetable",
  "/portal/materials",
  "/portal/past-questions",
];

function NavLinks({
  items,
  pathname,
  onNavigate,
}: {
  items: PortalNavItem[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      {items.map((item) => {
        const active = isPortalNavActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={cn(
              buttonVariants({ variant: active ? "secondary" : "ghost" }),
              "min-h-11 justify-start",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </>
  );
}

export function PortalShell({
  viewer,
  children,
}: {
  viewer: PortalViewer;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  // Read-only level from the verified session. Unknown/missing falls back
  // to 100L for sample-content scoping, which also keeps SIWES hidden
  // (lib/portal-nav.ts fails closed on the viewer's real level).
  const level: Level = LEVELS.includes(viewer.level as Level)
    ? (viewer.level as Level)
    : "100L";
  const nav = portalNavForViewer(viewer);
  const bottomNav = nav.filter((item) => BOTTOM_HREFS.includes(item.href));

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const q = query.trim();
    router.push(q ? `/portal/search?q=${encodeURIComponent(q)}` : "/portal/search");
  }

  return (
    <PortalContext.Provider value={{ viewer, level }}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-background focus:px-4 focus:py-2 focus:text-base focus:font-medium"
      >
        Skip to content
      </a>
      <div className="flex min-h-full flex-1">
        {/* Desktop sidebar: sticky, full height, never scrolls away. */}
        <aside className="sticky top-0 hidden h-dvh w-[240px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-border p-4 md:flex">
          <p className="flex items-center gap-2 px-2 py-2 font-display text-sm font-medium">
            <WeekMark />
            SE — FUTO portal
          </p>
          <nav className="flex flex-col gap-1" aria-label="Portal">
            <NavLinks items={nav} pathname={pathname} />
          </nav>
          <div className="mt-auto flex flex-col gap-2 px-2 pt-4">
            <p className="text-sm text-muted-foreground">
              Signed in as {viewer.name}
              {viewer.level ? ` · ${viewer.level}` : ""}
            </p>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "ghost" }), "min-h-11")}
            >
              View public site
            </Link>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top bar: hamburger (mobile), title, general portal search.
              On narrow screens search wraps to its own full-width row. */}
          <header className="sticky top-0 z-40 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-background px-4 py-2 md:px-8">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger
                className={cn(
                  buttonVariants({ variant: "ghost", size: "icon" }),
                  "size-11 md:hidden",
                )}
                aria-label="Open portal menu"
              >
                <Menu size={20} />
              </SheetTrigger>
              <SheetContent side="left" className="w-[280px] max-w-[85vw]">
                <SheetHeader>
                  <SheetTitle>Portal menu</SheetTitle>
                </SheetHeader>
                <nav className="flex flex-col gap-1 overflow-y-auto p-4" aria-label="Portal">
                  <NavLinks
                    items={nav}
                    pathname={pathname}
                    onNavigate={() => setOpen(false)}
                  />
                  <p className="px-2 pt-4 text-sm text-muted-foreground">
                    Signed in as {viewer.name}
                    {viewer.level ? ` · ${viewer.level}` : ""}
                  </p>
                  <Link
                    href="/"
                    onClick={() => setOpen(false)}
                    className={cn(
                      buttonVariants({ variant: "ghost" }),
                      "min-h-11 justify-start",
                    )}
                  >
                    View public site
                  </Link>
                </nav>
              </SheetContent>
            </Sheet>
            <p className="font-display text-base font-medium whitespace-nowrap">
              Student portal
            </p>
            <Badge
              variant="secondary"
              className="hidden rounded-md min-[640px]:inline-flex"
            >
              Demo — sample data
            </Badge>
            {viewer.level ? (
              <Badge variant="outline" className="rounded-md">
                {viewer.level}
              </Badge>
            ) : null}
            <form
              role="search"
              onSubmit={submitSearch}
              className="order-3 w-full min-w-0 pb-1 sm:order-none sm:ml-auto sm:w-auto sm:flex-1 sm:max-w-[420px] sm:pb-0"
            >
              <label htmlFor="portal-top-search" className="sr-only">
                Search portal content
              </label>
              <div className="relative">
                <Search
                  size={16}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="portal-top-search"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search notices, courses, materials…"
                  className="min-h-11 pl-9"
                />
              </div>
            </form>
          </header>
          <p
            role="note"
            className="border-b border-border bg-muted/50 px-4 py-2 text-sm text-muted-foreground md:px-8"
          >
            Demo portal behind the Phase 0 gate — sample data only. Access
            requires a verified session, and nothing here is recorded on a
            server or changes real records.
          </p>
          <main
            id="main"
            tabIndex={-1}
            className="flex-1 px-4 pt-8 pb-28 outline-none md:px-8 md:pb-8"
          >
            {children}
          </main>
        </div>
      </div>
      <nav
        aria-label="Portal sections"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="flex">
          {bottomNav.map((item) => {
            const active = isPortalNavActive(pathname, item.href);
            return (
              <li key={item.href} className="min-w-0 flex-1">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center justify-center px-1 text-center text-sm font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    active && "bg-muted",
                  )}
                >
                  {item.shortLabel ?? item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </PortalContext.Provider>
  );
}
