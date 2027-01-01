/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import Image from "next/image";

const NAV = [
  { href: "/announcements", label: "Announcements" },
  { href: "/timetable", label: "Timetable" },
  { href: "/courses", label: "Courses" },
  { href: "/projects", label: "Projects" },
  { href: "/staff", label: "Staff" },
  { href: "/events", label: "Events" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 h-16 border-b-2 border-primary bg-background">
      <div className="mx-auto flex h-full max-w-[1200px] items-center gap-4 px-4 md:px-8">
        <Link href="/" className="flex min-w-0 items-center gap-2" aria-label="MyASES home">
          <Image
            src="/logo.png"
            alt=""
            width={32}
            height={32}
            sizes="32px"
            priority
            className="size-8 shrink-0 rounded-full object-cover"
          />
          <span className="min-w-0 leading-tight">
            <span className="block font-display text-base font-medium">MyASES</span>
            <span className="hidden truncate text-xs text-muted-foreground sm:block">
              Software Engineering — FUTO
            </span>
          </span>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Site">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                buttonVariants({ variant: "ghost" }),
                pathname === item.href || pathname.startsWith(`${item.href}/`)
                  ? "text-accent"
                  : "text-muted-foreground",
              )}
              aria-current={
                pathname === item.href || pathname.startsWith(`${item.href}/`)
                  ? "page"
                  : undefined
              }
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <Link
            href="/login"
            className={cn(buttonVariants({ variant: "ghost" }), "h-10 px-2 sm:px-3")}
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className={cn(buttonVariants(), "hidden h-10 md:inline-flex")}
          >
            Student portal
          </Link>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "lg:hidden",
              )}
              aria-label="Open menu"
            >
              <Menu size={20} />
            </SheetTrigger>
            <SheetContent side="right">
              <SheetHeader>
                <SheetTitle>Menu</SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col gap-1 p-4" aria-label="Site">
                {NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      buttonVariants({ variant: "ghost" }),
                      "justify-start",
                    )}
                    aria-current={
                      pathname === item.href ||
                      pathname.startsWith(`${item.href}/`)
                        ? "page"
                        : undefined
                    }
                  >
                    {item.label}
                  </Link>
                ))}
                <Link
                  href="/signup"
                  onClick={() => setOpen(false)}
                  className={cn(buttonVariants(), "mt-2 h-11 justify-start")}
                >
                  Student portal
                </Link>
                <Link
                  href="/login"
                  onClick={() => setOpen(false)}
                  className={cn(
                    buttonVariants({ variant: "outline" }),
                    "h-11 justify-start",
                  )}
                >
                  Log in
                </Link>
                <Link
                  href="/privacy"
                  onClick={() => setOpen(false)}
                  className={cn(
                    buttonVariants({ variant: "ghost" }),
                    "justify-start",
                  )}
                >
                  Privacy policy
                </Link>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="bg-[#016e21] text-white">
      <div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-12 md:grid-cols-3 md:px-8">
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 font-display text-base font-medium text-white">
            <Image
              src="/logo.png"
              alt=""
              width={28}
              height={28}
              sizes="28px"
              className="size-7 shrink-0 rounded-full object-cover"
            />
            Dept. of Software Engineering, FUTO
          </p>
          <p className="text-sm text-white/85">
            Notices, timetables, courses, projects and staff contacts in one
            place.
          </p>
          <p className="w-fit rounded-md border border-gold px-2 py-0.5 text-xs font-medium text-gold-on-dark">
            Demo site — sample data, not official notices
          </p>
        </div>
        <nav className="flex flex-col gap-2" aria-label="Footer">
          <p className="text-sm font-medium text-white">Pages</p>
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex min-h-11 items-center text-sm text-white/85 hover:text-gold-on-dark focus-visible:outline-2 focus-visible:outline-gold"
            >
              {item.label}
            </Link>
          ))}
          <Link href="/privacy" className="flex min-h-11 items-center text-sm text-white/85 hover:text-gold-on-dark focus-visible:outline-2 focus-visible:outline-gold">
            Privacy policy
          </Link>
          <Link href="/signup" className="flex min-h-11 items-center text-sm font-medium text-gold-on-dark hover:underline focus-visible:outline-2 focus-visible:outline-gold">
            Student portal — create account
          </Link>
          <Link href="/login" className="flex min-h-11 items-center text-sm font-medium text-gold-on-dark hover:underline focus-visible:outline-2 focus-visible:outline-gold">
            Log in
          </Link>
        </nav>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-white">Contact</p>
          <p className="text-sm text-white/85">
            Department of Software Engineering, Federal University of
            Technology Owerri.
          </p>
          <Link href="/staff" className="flex min-h-11 items-center text-sm text-white/85 hover:text-gold-on-dark focus-visible:outline-2 focus-visible:outline-gold">
            Staff contacts and consultation hours
          </Link>
        </div>
      </div>
    </footer>
  );
}
