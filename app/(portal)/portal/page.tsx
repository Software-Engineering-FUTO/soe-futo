// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

// Demo student portal: today, notices, timetable, materials, search and
// profile, all scoped to the selected level and built on sample data.
// Nothing here is a real account or real department content.

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SampleNote } from "@/components/site-blocks";
import { usePortal } from "@/components/portal-shell";
import { materials } from "@/lib/demo-portal-data";
import { announcements, courses, timetable } from "@/lib/sample-data";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

function subscribe() {
  return () => {};
}

function getClientWeekday(): string {
  // Sunday/Saturday roll to Monday so the demo always shows a lecture day.
  const day = new Date().getDay();
  return WEEKDAYS[day === 0 || day === 6 ? 0 : day - 1];
}

function getServerWeekday(): string {
  return "Monday";
}

export default function PortalPage() {
  const { session, level, updateSession } = usePortal();
  const today = useSyncExternalStore(
    subscribe,
    getClientWeekday,
    getServerWeekday,
  );
  const [query, setQuery] = useState("");
  const [profileDraft, setProfileDraft] = useState<{
    phone: string;
    skills: string;
    link: string;
  } | null>(null);

  const notices = announcements.filter(
    (a) => a.level === "All levels" || a.level === level,
  );
  const rows = timetable.filter((t) => t.level === level);
  const todaysRows = rows.filter((t) => t.day === today);
  const levelCourses = courses.filter((c) => c.level === level);
  const levelMaterials = materials.filter((m) => m.level === level);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const hit = (...fields: string[]) =>
      fields.some((f) => f.toLowerCase().includes(q));
    return {
      notices: notices.filter((a) => hit(a.title, a.body)),
      courses: levelCourses.filter((c) =>
        hit(c.code, c.title, c.lecturer, ...c.outline),
      ),
      materials: levelMaterials.filter((m) =>
        hit(m.title, m.courseCode, m.kind),
      ),
      timetable: rows.filter((t) =>
        hit(t.courseCode, t.courseTitle, t.day, t.venue),
      ),
    };
    // notices/levelCourses/levelMaterials/rows derive from level only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, level]);

  const draft = profileDraft ?? {
    phone: session?.phone ?? "",
    skills: session?.skills ?? "",
    link: session?.link ?? "",
  };

  function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    updateSession(draft);
    setProfileDraft(null);
    toast.success("Sample profile saved in this browser.");
  }

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-12">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">
          {session ? `Hello, ${session.name}` : "Sample portal view"}
        </h1>
        <p className="text-base text-muted-foreground">
          Level {level} notices, timetable and materials from sample data.
        </p>
        {!session && (
          <p className="text-sm text-muted-foreground">
            Demo viewer —{" "}
            <Link href="/login" className="text-accent underline">
              log in
            </Link>{" "}
            or{" "}
            <Link href="/signup" className="text-accent underline">
              sign up with a sample reg number
            </Link>{" "}
            for the sample account.
          </p>
        )}
        <SampleNote>
          Demo portal: sample account, sample content, nothing stored on a
          server.
        </SampleNote>
      </div>

      <section id="today" className="flex scroll-mt-20 flex-col gap-4">
        <h2 className="font-display text-xl font-medium">
          Today for {level}{" "}
          <span className="rounded-md bg-gold px-2 py-0.5 font-mono text-sm font-normal text-gold-foreground">
            {today}
          </span>
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Today&apos;s lectures</CardTitle>
              <CardDescription>
                {today} lectures for {level}, with venues.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {todaysRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Sample: no {level} lectures on {today}. See the full
                  timetable below.
                </p>
              ) : (
                todaysRows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-baseline justify-between gap-4 border-b border-border pb-3 last:border-0 last:pb-0"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        <span className="font-mono">{row.courseCode}</span>{" "}
                        {row.courseTitle}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {row.venue}
                      </p>
                    </div>
                    <p className="shrink-0 font-mono text-sm">
                      {row.start}–{row.end}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Latest notices</CardTitle>
              <CardDescription>
                Department and {level} notices, newest first.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {notices.slice(0, 3).map((a) => (
                <div
                  key={a.id}
                  className="border-b border-border pb-3 last:border-0 last:pb-0"
                >
                  <p className="text-sm font-medium">{a.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {a.date} · {a.level}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      <section id="notices" className="flex scroll-mt-20 flex-col gap-4">
        <h2 className="font-display text-xl font-medium">
          Notices for {level}
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {notices.map((a) => (
            <Card key={a.id}>
              <CardHeader>
                <Badge variant="secondary" className="w-fit rounded-md">
                  {a.level}
                </Badge>
                <CardTitle className="text-lg">{a.title}</CardTitle>
                <CardDescription>
                  {a.date} · {a.channel}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm">{a.body}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="timetable" className="flex scroll-mt-20 flex-col gap-4">
        <h2 className="font-display text-xl font-medium">
          Timetable for {level}
        </h2>
        <Card>
          <CardContent className="pt-4">
            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Sample: no timetable rows for {level} yet.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Day</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Course</TableHead>
                    <TableHead>Venue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{row.day}</TableCell>
                      <TableCell className="font-mono text-sm">
                        {row.start}–{row.end}
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-sm">
                          {row.courseCode}
                        </span>{" "}
                        {row.courseTitle}
                      </TableCell>
                      <TableCell>{row.venue}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      <section id="materials" className="flex scroll-mt-20 flex-col gap-4">
        <h2 className="font-display text-xl font-medium">
          Materials for {level}
        </h2>
        {levelMaterials.length === 0 && levelCourses.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sample: no materials listed for {level} yet.
          </p>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              {levelMaterials.map((m) => (
                <Card key={m.id}>
                  <CardHeader>
                    <Badge variant="secondary" className="w-fit rounded-md">
                      {m.kind}
                    </Badge>
                    <CardTitle className="text-lg">{m.title}</CardTitle>
                    <CardDescription>
                      <span className="font-mono">{m.courseCode}</span> ·
                      updated {m.updated}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Button
                      variant="outline"
                      className="h-10"
                      onClick={() =>
                        toast.info(
                          "Sample material — no real file behind this yet.",
                        )
                      }
                    >
                      Open sample material
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
            {levelCourses.length > 0 && (
              <div className="grid gap-4 md:grid-cols-2">
                {levelCourses.map((c) => (
                  <Card key={c.code}>
                    <CardHeader>
                      <Badge variant="secondary" className="w-fit rounded-md">
                        {c.units} units
                      </Badge>
                      <CardTitle className="text-lg">{c.title}</CardTitle>
                      <CardDescription>
                        <span className="font-mono">{c.code}</span> ·{" "}
                        {c.lecturer}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                      <p className="text-sm text-muted-foreground">
                        Resources: {c.resources.join(" · ")}
                      </p>
                      <Link
                        href={`/courses/${c.code}`}
                        className={buttonVariants({ variant: "outline" })}
                      >
                        View outline
                      </Link>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <section id="search" className="flex scroll-mt-20 flex-col gap-4">
        <h2 className="font-display text-xl font-medium">Search</h2>
        <div className="flex max-w-[640px] flex-col gap-2">
          <Label htmlFor="portal-search">
            Search {level} notices, courses, materials and timetable
          </Label>
          <Input
            id="portal-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try SEN201, SIWES, past questions…"
            className="h-10"
          />
        </div>
        {searchResults && (
          <div className="flex flex-col gap-4" aria-live="polite">
            {searchResults.notices.length === 0 &&
            searchResults.courses.length === 0 &&
            searchResults.materials.length === 0 &&
            searchResults.timetable.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No sample results for “{query.trim()}” at {level}. Try a
                course code or a shorter word.
              </p>
            ) : (
              <>
                {searchResults.notices.map((a) => (
                  <p key={a.id} className="text-sm">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Notice
                    </Badge>
                    {a.title}{" "}
                    <span className="text-muted-foreground">· {a.date}</span>
                  </p>
                ))}
                {searchResults.courses.map((c) => (
                  <p key={c.code} className="text-sm">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Course
                    </Badge>
                    <Link
                      href={`/courses/${c.code}`}
                      className="text-accent underline"
                    >
                      <span className="font-mono">{c.code}</span> {c.title}
                    </Link>
                  </p>
                ))}
                {searchResults.materials.map((m) => (
                  <p key={m.id} className="text-sm">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      {m.kind}
                    </Badge>
                    {m.title}{" "}
                    <span className="text-muted-foreground">
                      · <span className="font-mono">{m.courseCode}</span>
                    </span>
                  </p>
                ))}
                {searchResults.timetable.map((t) => (
                  <p key={t.id} className="text-sm">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Timetable
                    </Badge>
                    {t.day} {t.start}–{t.end} ·{" "}
                    <span className="font-mono">{t.courseCode}</span>{" "}
                    {t.courseTitle}{" "}
                    <span className="text-muted-foreground">· {t.venue}</span>
                  </p>
                ))}
              </>
            )}
          </div>
        )}
      </section>

      <section id="profile" className="flex scroll-mt-20 flex-col gap-4">
        <h2 className="font-display text-xl font-medium">Profile</h2>
        <Card className="max-w-[640px]">
          <CardHeader className="flex-row items-center gap-3">
            <Avatar className="bg-surface-2">
              <AvatarFallback>
                {(session?.name ?? "SV")
                  .split(" ")
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div>
              <CardTitle className="text-lg">
                {session?.name ?? "Sample viewer"}
              </CardTitle>
              <CardDescription>
                Level {level}
                {session?.regNumber ? (
                  <>
                    {" "}
                    · <span className="font-mono">{session.regNumber}</span>
                  </>
                ) : null}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 text-sm">
              <p>{session?.email ?? "Not signed in"}</p>
              <p className="text-muted-foreground">
                {session
                  ? "Demo profile — edits save in this browser only."
                  : "Log in to attach a sample profile."}
              </p>
            </div>
            {session && (
              <form className="flex flex-col gap-4" onSubmit={saveProfile}>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="profile-phone">Phone</Label>
                  <Input
                    id="profile-phone"
                    type="tel"
                    value={draft.phone}
                    onChange={(e) =>
                      setProfileDraft({ ...draft, phone: e.target.value })
                    }
                    placeholder="0800 000 0000"
                    autoComplete="tel"
                    className="h-10"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="profile-skills">Skills</Label>
                  <Input
                    id="profile-skills"
                    value={draft.skills}
                    onChange={(e) =>
                      setProfileDraft({ ...draft, skills: e.target.value })
                    }
                    placeholder="TypeScript, Python, UI design…"
                    className="h-10"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="profile-link">GitHub or portfolio link</Label>
                  <Input
                    id="profile-link"
                    type="url"
                    value={draft.link}
                    onChange={(e) =>
                      setProfileDraft({ ...draft, link: e.target.value })
                    }
                    placeholder="https://github.com/you"
                    className="h-10"
                  />
                </div>
                <Button type="submit" className="h-10 w-fit">
                  Save sample profile
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
