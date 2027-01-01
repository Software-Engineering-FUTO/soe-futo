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
import { LEVELS, announcements, type Level } from "@/lib/sample-data";
import { paginate } from "@/lib/pagination";

type Filter = Level | "All levels";

const PAGE_SIZE = 4;

export default function AnnouncementsPage() {
  const [level, setLevel] = useState<Filter>("All levels");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return announcements.filter(
      (a) =>
        (level === "All levels" || a.level === level || a.level === "All levels") &&
        (!q ||
          a.title.toLowerCase().includes(q) ||
          a.body.toLowerCase().includes(q)),
    );
  }, [level, query]);

  // paginate() clamps the effective page, so a stale page number can never
  // render an out-of-range slice when the filtered rows shrink.
  const pagination = paginate(rows, page, PAGE_SIZE);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 md:px-8 md:py-16">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Announcements</h1>
        <p className="text-base text-muted-foreground">
          Posted here first, then shared to class chats. Filter by your level.
        </p>
        <SampleNote />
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
          {pagination.pageItems.map((a) => (
            <Card key={a.id} className="flex flex-col">
              <CardHeader>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" className="w-fit rounded-md">{a.level}</Badge>
                  <DemoBadge />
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
                  <Link href={`/announcements/${a.id}`} className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
                    Read notice
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <nav aria-label="Announcements pagination" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={cn(buttonVariants({ variant: "outline" }), "h-10 px-3")}
            aria-label="Go to previous page"
            disabled={!pagination.hasPreviousPage}
            onClick={() => setPage(pagination.page - 1)}
          >
            Previous
          </button>
          {pagination.pageNumbers.map((n) => (
            <button
              key={n}
              type="button"
              className={cn(
                buttonVariants({ variant: n === pagination.page ? "default" : "outline" }),
                "h-10 min-w-10 px-3",
              )}
              aria-label={`Go to page ${n}`}
              aria-current={n === pagination.page ? "page" : undefined}
              onClick={() => setPage(n)}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            className={cn(buttonVariants({ variant: "outline" }), "h-10 px-3")}
            aria-label="Go to next page"
            disabled={!pagination.hasNextPage}
            onClick={() => setPage(pagination.page + 1)}
          >
            Next
          </button>
          <p aria-live="polite" className="text-sm text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages}
          </p>
        </nav>
        </>
      )}
    </div>
  );
}
