"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SampleNote } from "@/components/site-blocks";
import {
  searchPortal,
  type PastQuestion,
  type PortalSearchLevelFilter,
} from "@/lib/portal-phase4";
import type { Material } from "@/lib/demo-portal-data";
import {
  LEVELS,
  type Announcement,
  type Course,
  type Level,
  type TimetableEntry,
} from "@/lib/sample-data";

function ResultGroup({
  title,
  emptyText,
  children,
}: {
  title: string;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-base font-medium">{title}</h3>
      {children ?? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      )}
    </div>
  );
}

export function PortalSearch({
  level,
  notices,
  courses,
  materials,
  pastQuestions,
  timetable,
}: {
  level: Level;
  notices: Announcement[];
  courses: Course[];
  materials: Material[];
  pastQuestions: PastQuestion[];
  timetable: TimetableEntry[];
}) {
  const [query, setQuery] = useState("");
  const [levelFilter, setLevelFilter] =
    useState<PortalSearchLevelFilter>("my-level");

  const results = useMemo(
    () =>
      searchPortal({
        query,
        levelFilter,
        currentLevel: level,
        notices,
        courses,
        materials,
        pastQuestions,
        timetable,
      }),
    [query, levelFilter, level, notices, courses, materials, pastQuestions, timetable],
  );

  const hasQuery = query.trim().length > 0;

  function clearSearch() {
    setQuery("");
    setLevelFilter("my-level");
  }

  return (
    <section id="search" className="flex scroll-mt-20 flex-col gap-4">
      <h2 className="font-display text-xl font-medium">
        Sample search
      </h2>
      <SampleNote>
        Demo — search covers sample notices, courses, materials, past
        questions and timetable only.
      </SampleNote>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-[240px] flex-1 flex-col gap-2 sm:max-w-[480px]">
          <Label htmlFor="portal-search">
            Search sample portal content
          </Label>
          <Input
            id="portal-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try SEN201, SIWES or data structures…"
            className="min-h-11"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="portal-search-level">Search level filter (sample)</Label>
          <Select
            value={levelFilter}
            onValueChange={(value) =>
              setLevelFilter(value as PortalSearchLevelFilter)
            }
            items={[
              { value: "my-level", label: `My level (${level})` },
              { value: "all-levels", label: "All levels" },
              ...LEVELS.map((l) => ({ value: l, label: l })),
            ]}
          >
            <SelectTrigger id="portal-search-level" className="min-h-11 w-[210px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem className="min-h-11" value="my-level">My level ({level})</SelectItem>
              <SelectItem className="min-h-11" value="all-levels">All levels</SelectItem>
              {LEVELS.map((l) => (
                <SelectItem className="min-h-11" key={l} value={l}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {hasQuery
          ? `${results.total} sample ${results.total === 1 ? "result" : "results"} for “${query.trim()}” (demo only).`
          : "Type to search sample portal content at this level."}
      </p>

      {hasQuery && results.total === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">
            Sample: no results for “{query.trim()}” at this level filter. Try a
            course code like SEN201, a shorter word, or all levels.
          </p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={clearSearch}
          >
            Clear search (demo)
          </Button>
        </div>
      ) : hasQuery ? (
        <div className="flex flex-col gap-6">
          <ResultGroup
            title={`Notices (${results.notices.length})`}
            emptyText="Sample: no matching notices."
          >
            {results.notices.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.notices.map((n) => (
                  <li key={n.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Notice
                    </Badge>
                    <Link href="#notices" className="inline-flex min-h-11 items-center text-accent underline">
                      {n.title}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · {n.date} · {n.level}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Courses (${results.courses.length})`}
            emptyText="Sample: no matching courses."
          >
            {results.courses.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.courses.map((c) => (
                  <li key={c.code} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Course
                    </Badge>
                    <Link
                      href={`/courses/${c.code}`}
                      className="inline-flex min-h-11 items-center text-accent underline"
                    >
                      <span className="font-mono">{c.code}</span> {c.title}
                    </Link>{" "}
                    <span className="text-muted-foreground">· {c.level}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Materials (${results.materials.length})`}
            emptyText="Sample: no matching materials."
          >
            {results.materials.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.materials.map((m) => (
                  <li key={m.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      {m.kind}
                    </Badge>
                    <Link href="#materials" className="inline-flex min-h-11 items-center text-accent underline">
                      {m.title}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · <span className="font-mono">{m.courseCode}</span> ·{" "}
                      {m.level}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Past questions (${results.pastQuestions.length})`}
            emptyText="Sample: no matching past questions."
          >
            {results.pastQuestions.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.pastQuestions.map((pq) => (
                  <li key={pq.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Past question
                    </Badge>
                    <Link
                      href="#past-questions"
                      className="inline-flex min-h-11 items-center text-accent underline"
                    >
                      <span className="font-mono">{pq.courseCode}</span>{" "}
                      {pq.courseTitle}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · {pq.session} {pq.semester} · {pq.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Timetable (${results.timetable.length})`}
            emptyText="Sample: no matching timetable rows."
          >
            {results.timetable.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.timetable.map((t) => (
                  <li key={t.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Timetable
                    </Badge>
                    <Link href="#timetable" className="inline-flex min-h-11 items-center text-accent underline">
                      {t.day} {t.start}–{t.end} ·{" "}
                      <span className="font-mono">{t.courseCode}</span>{" "}
                      {t.courseTitle}
                    </Link>{" "}
                    <span className="text-muted-foreground">· {t.venue}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>
        </div>
      ) : null}
    </section>
  );
}
