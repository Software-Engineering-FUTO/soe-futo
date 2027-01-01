/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  FolderGit2,
  Megaphone,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import Image from "next/image";
import { pageMetadata } from "@/lib/site-metadata";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DotPattern } from "@/components/ui/dot-pattern";
import { TodayPanel } from "@/components/today-panel";
import {
  DemoBadge,
  PublicDataUnavailable,
  SampleNote,
  SectionHeading,
  formatDate,
} from "@/components/site-blocks";
import { selectPublicData } from "@/lib/public-data/factory";
import {
  landingStaffRoles,
  toLandingAnnouncements,
  toLandingCourses,
  toLandingEvents,
  toLandingProjects,
  toLandingTimetableRows,
} from "@/lib/landing-content";

export const metadata: Metadata = pageMetadata({
  title: "MyASES — Department of Software Engineering, FUTO (demo)",
  description:
    "Demo public site for the Department of Software Engineering, FUTO: sample announcements, timetables, courses, projects, staff and events.",
  path: "/",
});

const QUICK_LINKS = [
  { href: "/announcements", label: "Announcements", Icon: Megaphone },
  { href: "/timetable", label: "Timetable", Icon: CalendarDays },
  { href: "/courses", label: "Courses", Icon: BookOpen },
  { href: "/projects", label: "Projects", Icon: FolderGit2 },
  { href: "/staff", label: "Staff", Icon: Users },
  { href: "/events", label: "Events", Icon: Sparkles },
  { href: "/privacy", label: "Privacy", Icon: ShieldCheck },
];

// Runtime env decides demo-sample vs unavailable (see
// lib/public-data/load.ts), so this page must not be prerendered.
export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const selection = selectPublicData();
  if (selection.kind === "unavailable") {
    return <PublicDataUnavailable title="MyASES" reason={selection.reason} />;
  }
  const repository = selection.repository;
  const [notices, courses, projects, events, timetable] = await Promise.all([
    repository.listNotices({ pageSize: 3 }),
    repository.listCourses({ pageSize: 3 }),
    repository.listProjects({ pageSize: 2 }),
    repository.listEvents({ pageSize: 50 }),
    repository.listTimetable({ pageSize: 50 }),
  ]);
  const isDemo = selection.isDemo;
  const demoLabel = selection.demoLabel;
  const landingAnnouncements = toLandingAnnouncements(notices.items, isDemo);
  const landingCourses = toLandingCourses(courses.items, isDemo);
  const landingEvents = toLandingEvents(events.items, isDemo);
  const showcase = toLandingProjects(projects.items, isDemo);
  const leaders = landingStaffRoles.slice(0, 2);

  return (
    <>
      {/* Hero: deep logo-green band, dot grid behind, live "today" panel */}
      <section className="relative overflow-hidden bg-[#016e21]">
        <DotPattern
          width={16}
          height={16}
          cr={1}
          className="absolute inset-0 text-white/25"
          aria-hidden="true"
        />
        <div className="relative mx-auto flex max-w-[1200px] flex-col items-center gap-6 px-4 py-16 text-center md:px-8 md:py-24">
          <Image
            src="/logo.png"
            alt="Department of Software Engineering logo"
            width={80}
            height={80}
            sizes="80px"
            priority
            className="size-20 rounded-full object-cover"
          />
          <h1 className="max-w-[640px] font-display text-[36px] font-medium leading-[1.05] text-white md:text-display">
            MyASES
          </h1>
          <p className="max-w-[640px] text-lg font-medium text-white/90 md:text-xl">
            Department of Software Engineering, FUTO
          </p>
          {demoLabel ? (
            <p className="w-fit rounded-md border border-gold px-2.5 py-1 text-sm font-medium text-gold-on-dark">
              Demo site — everything below is sample data, not official notices
            </p>
          ) : null}
          <p className="max-w-[640px] text-lg text-white/85">
            One place for department notices, level timetables, courses and
            student builds.
          </p>
          <div className="flex w-full max-w-[640px] flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
            <Link href="/signup" className={cn(buttonVariants(), "h-11 border-gold bg-gold text-gold-foreground hover:bg-gold/90")}>Student portal</Link>
            <Link href="/login" className={cn(buttonVariants({ variant: "outline" }), "h-11 border-white/60 bg-transparent text-white hover:bg-white/10 hover:text-white")}>Log in</Link>
            <Link href="/projects" className={cn(buttonVariants({ variant: "outline" }), "h-11 border-gold bg-transparent text-white hover:bg-gold/15 hover:text-white")}>Explore projects</Link>
          </div>
          <TodayPanel
            rows={toLandingTimetableRows(timetable.items, isDemo)}
            latestNotice={landingAnnouncements[0] ?? null}
            demoLabel={demoLabel}
          />
        </div>
      </section>

      {/* Quick links: 2-col touch grid on mobile, one row on desktop */}
      <nav aria-label="Quick links" className="mx-auto max-w-[1200px] px-4 pt-10 md:px-8">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {QUICK_LINKS.map(({ href, label, Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex h-full min-h-16 flex-col items-start gap-2 rounded-xl border border-border p-3 text-sm font-medium hover:border-primary/40 hover:text-accent lg:items-center lg:text-center"
              >
                <Icon size={20} aria-hidden="true" className="text-accent" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {/* Latest announcements */}
      <section className="reveal mx-auto max-w-[1200px] px-4 py-16 md:px-8 md:py-24">
        <div className="flex flex-col gap-8">
          <SectionHeading
            title="Latest announcements"
            explanation="Sample notices for all levels, showing how official notices will read here."
          />
          {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
          <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 md:pb-0">
            {landingAnnouncements.map((a) => (
              <Card key={a.id} className="min-w-[85%] snap-start sm:min-w-[55%] md:min-w-0">
                <CardHeader>
                  <div className="flex flex-wrap gap-2">
                    <Badge className="w-fit rounded-md border-gold bg-gold text-gold-foreground">
                      {a.level}
                    </Badge>
                    {demoLabel ? <DemoBadge /> : null}
                  </div>
                  <CardTitle className="text-lg">
                    <Link href={`/announcements/${a.id}`} className="underline-offset-4 hover:underline">{a.title}</Link>
                  </CardTitle>
                  <CardDescription><time dateTime={a.date}>{formatDate(a.date)}</time></CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">{a.body}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <div>
            <Link href="/announcements" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
                All announcements <ArrowRight size={16} />
              </Link>
          </div>
        </div>
      </section>

      {/* About */}
      <section className="reveal bg-[#faf3e3]">
        <div className="mx-auto max-w-[1200px] px-4 py-16 md:px-8 md:py-24">
          <div className="flex flex-col gap-8">
            <SectionHeading
              title="About the department"
              explanation="An online identity for software engineers at FUTO."
            />
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="border-primary/25">
                <CardHeader>
                  <CardTitle className="text-lg">What this site is</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-base">
                    The department website and student portal. Notices,
                    timetables, course outlines, project builds and staff
                    contacts live here instead of scattered chat messages.
                  </p>
                </CardContent>
              </Card>
              <Card className="border-primary/25">
                <CardHeader>
                  <CardTitle className="text-lg">Who it serves</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-base">
                    Students from 100L to 500L checking notices and timetables,
                    staff publishing them, and visitors seeing what the
                    department builds.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* What we build and learn */}
      <section className="reveal bg-[#e8f5ec]">
        <div className="mx-auto max-w-[1200px] px-4 py-16 md:px-8 md:py-24">
        <div className="flex flex-col gap-8">
          <SectionHeading
            title="What we build and learn"
            explanation="Courses below, student builds further down the page."
          />
          {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
          <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 md:pb-0">
            {landingCourses.map((c) => (
              <Card key={c.code} className="min-w-[85%] snap-start border-primary/25 sm:min-w-[55%] md:min-w-0">
                <CardHeader>
                  <div className="flex flex-wrap gap-2">
                    <Badge className="w-fit rounded-md border-gold bg-gold text-gold-foreground">
                      {c.level}
                    </Badge>
                    {demoLabel ? <DemoBadge /> : null}
                  </div>
                  <CardTitle className="text-lg">
                    <Link href={`/courses/${c.code}`} className="underline-offset-4 hover:underline">{c.title}</Link>
                  </CardTitle>
                  <CardDescription>
                    <span className="font-mono">{c.code}</span> · {c.units}{" "}
                    units
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
          <div>
            <Link href="/courses" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
                All courses <ArrowRight size={16} />
              </Link>
          </div>
        </div>
        </div>
      </section>

      {/* Project showcase */}
      <section className="reveal mx-auto max-w-[1200px] px-4 py-16 md:px-8 md:py-24">
        <div className="flex flex-col gap-8">
          <SectionHeading
            title="Project showcase"
            explanation="Sample student builds, stack first."
          />
          {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
          <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 md:pb-0">
            {showcase.map((p) => (
              <Card key={p.id} className="min-w-[85%] snap-start sm:min-w-[55%] md:min-w-0">
                <CardHeader>
                  <div className="flex flex-wrap gap-2">
                    {p.stack.map((s) => (
                      <Badge
                        key={s}
                        variant="secondary"
                        className="rounded-md font-mono"
                      >
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-gold"
                        />
                        {s}
                      </Badge>
                    ))}
                  </div>
                  {demoLabel ? <DemoBadge /> : null}
                  <CardTitle className="text-lg">{p.title}</CardTitle>
                  <CardDescription>
                    Sample build by a sample student team
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">
                    {p.description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
          <div>
            <Link href="/projects" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
                All projects <ArrowRight size={16} />
              </Link>
          </div>
        </div>
      </section>

      {/* Staff preview */}
      <section className="reveal bg-[#faf3e3]">
        <div className="mx-auto max-w-[1200px] px-4 py-16 md:px-8 md:py-24">
          <div className="flex flex-col gap-8">
            <SectionHeading
              title="Staff and leadership"
              explanation="Sample role cards. Real names and contacts land with the pilot."
            />
            <div className="grid gap-4 md:grid-cols-2">
              {leaders.map((s) => (
                <Card key={s.id} className="border-primary/25">
                  <CardHeader>
                    {demoLabel ? <DemoBadge /> : null}
                <CardTitle className="text-lg">{s.role}</CardTitle>
                    <CardDescription>{s.line}</CardDescription>
                  </CardHeader>
                </Card>
              ))}
            </div>
            <div>
              <Link href="/staff" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
                  All staff contacts <ArrowRight size={16} />
                </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Events */}
      <section className="reveal bg-[#e8f5ec]">
        <div className="mx-auto max-w-[1200px] px-4 py-16 md:px-8 md:py-24">
          <div className="flex flex-col gap-8">
            <SectionHeading
              title="Events"
              explanation="Sample hackathons, demos and seminars. RSVP arrives in the pilot."
            />
            <div className="grid gap-4 md:grid-cols-2">
              {landingEvents.map((e) => (
                <Card key={e.id} className="border-primary/25">
                  <CardHeader>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="secondary" className="w-fit rounded-md">
                        {formatDate(e.date)}
                      </Badge>
                      {demoLabel ? <DemoBadge /> : null}
                    </div>
                    <CardTitle className="text-lg">{e.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">
                      {e.description}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
            <div>
              <Link href="/events" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
                All events <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
