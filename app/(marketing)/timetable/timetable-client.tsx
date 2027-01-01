/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */
"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import Link from "next/link";
import { EmptyState, SampleNote } from "@/components/site-blocks";
import {
  LEVELS,
  type Level,
  type PublicTimetableEntry,
} from "@/lib/public-data/types";

type Day = PublicTimetableEntry["day"];
type DayFilter = Day | "All days";

const DAYS: Day[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export function TimetableClient({
  entries,
  demoLabel,
}: {
  entries: PublicTimetableEntry[];
  demoLabel: string | null;
}) {
  const [level, setLevel] = useState<Level>("100L");
  const [day, setDay] = useState<DayFilter>("All days");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<PublicTimetableEntry | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter(
      (t) =>
        t.level === level &&
        (day === "All days" || t.day === day) &&
        (!q ||
          t.courseCode.toLowerCase().includes(q) ||
          t.courseTitle.toLowerCase().includes(q)),
      )
      .sort(
        (a, b) =>
          DAYS.indexOf(a.day) - DAYS.indexOf(b.day) ||
          a.start.localeCompare(b.start),
      );
  }, [entries, level, day, query]);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 md:px-8 md:py-16">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Timetable</h1>
        <p className="text-base text-muted-foreground">
          Weekly lectures by level, from sample data.
        </p>
        {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
      </div>

      <Tabs
        value={level}
        onValueChange={(v) => setLevel(v as Level)}
        className="w-full"
      >
        <TabsList aria-label="Filter timetable by level" className="flex h-auto flex-wrap justify-start">
          {LEVELS.map((l) => (
            <TabsTrigger key={l} value={l} className="min-h-10">
              {l}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Tabs
        value={day}
        onValueChange={(v) => setDay(v as DayFilter)}
        className="w-full"
      >
        <TabsList aria-label="Filter timetable by day" className="grid h-auto w-full grid-cols-3 justify-start group-data-horizontal/tabs:h-auto sm:flex sm:w-fit sm:flex-wrap">
          <TabsTrigger value="All days" className="min-h-10">All days</TabsTrigger>
          {DAYS.map((d) => (
            <TabsTrigger key={d} value={d} className="min-h-10">
              {d}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="relative max-w-[640px]">
        <Search
          size={16}
          aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by course code or title"
          aria-label="Search timetable"
          className="h-11 pl-9"
        />
      </div>

      <p aria-live="polite" className="text-sm text-muted-foreground">{rows.length} sample {rows.length === 1 ? "lecture" : "lectures"} for {level} on {day === "All days" ? "all days" : day}</p>

      {rows.length === 0 ? (
        <EmptyState
          line="Sample: no lectures match this filter."
          actionLabel="Clear search"
          actionHref="/timetable"
          onAction={() => {
            setQuery("");
            setLevel("100L");
            setDay("All days");
          }}
        />
      ) : (
        <>
        {/* Mobile: day-grouped touch cards, no sideways table scroll */}
        <div className="flex flex-col gap-6 md:hidden">
          {[...new Set(rows.map((r) => r.day))].map((day) => (
            <section key={day} aria-label={`${day} lectures`}>
              <h2 className="mb-2 font-display text-lg font-medium text-[#016e21]">
                {day}
              </h2>
              <ul className="flex flex-col gap-3">
                {rows
                  .filter((r) => r.day === day)
                  .map((row) => (
                    <li
                      key={row.id}
                      className="rounded-xl border border-border p-4"
                    >
                      <p className="font-mono text-sm text-muted-foreground">
                        <time dateTime={row.start}>{row.start}</time>–
                        <time dateTime={row.end}>{row.end}</time> · {row.venue}
                      </p>
                      <p className="mt-1 text-base font-medium">
                        <Link
                          href={`/courses/${row.courseCode}`}
                          className="font-mono text-accent underline-offset-4 hover:underline"
                        >
                          {row.courseCode}
                        </Link>{" "}
                        {row.courseTitle}
                      </p>
                      <Button
                        variant="outline"
                        className="mt-3 h-11 px-4"
                        aria-label={`Details for ${row.courseCode} on ${row.day}`}
                        onClick={() => setSelected(row)}
                      >
                        Details
                      </Button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
        {/* Desktop: full week table */}
        <div className="hidden overflow-x-auto border border-border md:block">
          <Table>
            <caption className="sr-only">
              Sample weekly lectures for {level}
            </caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Day</TableHead>
                <TableHead scope="col">Time</TableHead>
                <TableHead scope="col">Course</TableHead>
                <TableHead scope="col" className="hidden md:table-cell">Venue</TableHead>
                <TableHead scope="col">
                  <span className="sr-only">Details</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.day}</TableCell>
                  <TableCell className="font-mono text-sm">
                    <time dateTime={row.start}>{row.start}</time>–
                    <time dateTime={row.end}>{row.end}</time>
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`/courses/${row.courseCode}`}
                      className="font-mono text-sm text-accent underline-offset-4 hover:underline"
                    >
                      {row.courseCode}
                    </Link>{" "}
                    {row.courseTitle}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {row.venue}
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="outline"
                      className="h-11 px-4"
                      aria-label={`Details for ${row.courseCode} on ${row.day}`}
                      onClick={() => setSelected(row)}
                    >
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </>
      )}

      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent>
          {selected && (
            <>
              <SheetHeader>
                <Badge variant="secondary" className="w-fit rounded-md">
                  {selected.level}
                </Badge>
                <SheetTitle>
                  <span className="font-mono">{selected.courseCode}</span>{" "}
                  {selected.courseTitle}
                </SheetTitle>
                <SheetDescription>
                  {selected.day} · {selected.start}–{selected.end}
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-3 p-4">
                <p className="text-base">Venue: {selected.venue}</p>
                <p className="text-sm text-muted-foreground">
                  Sample row. Confirm changes with your class rep.
                </p>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
