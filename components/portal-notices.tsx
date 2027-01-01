"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  countUnreadNotices,
  filterNoticesByScope,
  type NoticeScopeFilter,
} from "@/lib/portal-phase4";
import type { Announcement, Level } from "@/lib/sample-data";

export function PortalNotices({
  level,
  notices,
  readIds,
  onToggleRead,
  onMarkAllRead,
}: {
  level: Level;
  notices: Announcement[];
  readIds: readonly string[];
  onToggleRead: (id: string) => void;
  onMarkAllRead: (ids: string[]) => void;
}) {
  const [scope, setScope] = useState<NoticeScopeFilter>("all");
  const filtered = filterNoticesByScope(notices, scope, level);
  const unread = countUnreadNotices(notices, readIds);
  const filteredUnread = countUnreadNotices(filtered, readIds);

  return (
    <section id="notices" className="flex scroll-mt-20 flex-col gap-4">
      <h2 className="font-display text-xl font-medium">
        Sample notices for {level}
      </h2>
      <SampleNote>
        Demo — sample notices. Read or unread stays on this page only; nothing
        is stored on a server.
      </SampleNote>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="notice-scope">Notice scope (sample)</Label>
          <Select
            value={scope}
            onValueChange={(value) => setScope(value as NoticeScopeFilter)}
            items={{
              all: "All notices",
              department: "Department (All levels)",
              "my-level": `My level (${level})`,
            }}
          >
            <SelectTrigger id="notice-scope" className="min-h-11 w-[220px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem className="min-h-11" value="all">All notices</SelectItem>
              <SelectItem className="min-h-11" value="department">Department (All levels)</SelectItem>
              <SelectItem className="min-h-11" value="my-level">My level ({level})</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={filteredUnread === 0}
          onClick={() => onMarkAllRead(filtered.map((n) => n.id))}
        >
          Mark visible as read (demo)
        </Button>
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Sample: {unread} unread {unread === 1 ? "notice" : "notices"} for{" "}
        {level} (local page state only).
      </p>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">
            Sample: no notices in this scope for {level} yet.
          </p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setScope("all")}
          >
            Show all sample notices
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((a) => {
            const isRead = readIds.includes(a.id);
            const isDepartment = a.level === "All levels";
            return (
              <Card key={a.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="h-auto rounded-md px-2 py-1">
                      {isDepartment ? "Department · All levels" : `My level · ${a.level}`}
                    </Badge>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                      <span
                        aria-hidden="true"
                        className={
                          isRead
                            ? "inline-block size-2.5 rounded-full border border-foreground bg-background"
                            : "inline-block size-2.5 rounded-full bg-primary"
                        }
                      />
                      {isRead ? "Read (sample)" : "Unread (sample)"}
                    </span>
                  </div>
                  <CardTitle className="text-lg">{a.title}</CardTitle>
                  <CardDescription>
                    {a.date} · {a.channel}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col items-start gap-3">
                  <p className="text-sm">{a.body}</p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    aria-pressed={isRead}
                    aria-label={`${isRead ? "Mark as unread" : "Mark as read"}: ${a.title}`}
                    onClick={() => onToggleRead(a.id)}
                  >
                    {isRead ? "Mark as unread (demo)" : "Mark as read (demo)"}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
