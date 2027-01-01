/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DemoBadge, EmptyState, SampleNote, formatDate } from "@/components/site-blocks";
import { PaginationNav } from "@/components/pagination-nav";
import { paginate } from "@/lib/pagination";
import { LEVELS, type Level, type PublicNotice } from "@/lib/public-data/types";

type Filter = Level | "All levels";

const PAGE_SIZE = 4;

export function AnnouncementsClient({
  notices,
  demoLabel,
}: {
  notices: PublicNotice[];
  demoLabel: string | null;
}) {
  const [level, setLevel] = useState<Filter>("All levels");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notices.filter(
      (a) =>
        (level === "All levels" || a.level === level || a.level === "All levels") &&
        (!q ||
          a.title.toLowerCase().includes(q) ||
          a.body.toLowerCase().includes(q)),
    );
  }, [notices, level, query]);

  // One page of cards at a time keeps this list light on slow
  // connections as real notices replace the sample set. paginate()
  // clamps the effective page, so a stale page number can never render
  // an out-of-range slice when the filtered rows shrink.
  const paged = paginate(rows, page, PAGE_SIZE);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 md:px-8 md:py-16">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Announcements</h1>
        <p className="text-base text-muted-foreground">
          Posted here first, then shared to class chats. Filter by your level.
        </p>
        {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
      </div>

      <Tabs value={level} onValueChange={(v) => { setLevel(v as Filter); setPage(1); }} className="w-full">
        <TabsList aria-label="Filter announcements by level" className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="All levels" className="min-h-10">All levels</TabsTrigger>
          {LEVELS.map((l) => (
            <TabsTrigger key={l} value={l} className="min-h-10">{l}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="relative max-w-[640px]">
        <Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setPage(1); }}
          placeholder="Search sample notices"
          aria-label="Search notices"
          className="h-11 pl-9"
        />
      </div>

      <p aria-live="polite" className="text-sm text-muted-foreground">
        {rows.length} sample {rows.length === 1 ? "notice" : "notices"}
        {level !== "All levels" ? ` for ${level} (including all-levels notices)` : ""}
      </p>

      {rows.length === 0 ? (
        <EmptyState
          line="Sample: no notices match this filter."
          actionLabel="Clear search"
          actionHref="/announcements"
          onAction={() => { setQuery(""); setLevel("All levels"); setPage(1); }}
        />
      ) : (
        <>
        <div className="grid gap-4 md:grid-cols-2">
          {paged.items.map((a) => (
            <Card key={a.id} className="flex flex-col">
              <CardHeader>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" className="w-fit rounded-md">{a.level}</Badge>
                  {demoLabel ? <DemoBadge /> : null}
                </div>
                <CardTitle className="text-lg">
                  <Link href={`/announcements/${a.id}`} className="underline-offset-4 hover:underline">
                    {a.title}
                  </Link>
                </CardTitle>
                <CardDescription>
                  <time dateTime={a.date}>{formatDate(a.date)}</time>
                </CardDescription>
              </CardHeader>
              <CardContent className="mt-auto flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">{a.body}</p>
                <div>
                  <Link
                    href={`/announcements/${a.id}`}
                    aria-label={`Read notice: ${a.title}`}
                    className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}
                  >
                    Read notice
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <PaginationNav page={paged} label="Announcements" onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
