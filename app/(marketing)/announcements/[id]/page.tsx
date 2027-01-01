/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DemoBadge,
  PublicDataUnavailable,
  SampleNote,
  formatDate,
} from "@/components/site-blocks";
import { selectPublicData } from "@/lib/public-data/factory";

// Runtime env decides demo-sample vs unavailable (see
// lib/public-data/load.ts), so this page must not be prerendered.
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const selection = selectPublicData();
  if (selection.kind === "unavailable") {
    return { title: "Announcement unavailable — MyASES" };
  }
  const { item: notice, isDemo } = await selection.repository.getNotice(id);
  if (!notice) return { title: "Announcement not found — MyASES (demo)" };
  return {
    title: isDemo ? `${notice.title} — MyASES (demo)` : `${notice.title} — MyASES`,
    description: isDemo
      ? "Sample announcement on the MyASES demo site. Not an official department notice."
      : "Department announcement on MyASES.",
  };
}

export default async function AnnouncementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const selection = selectPublicData();
  if (selection.kind === "unavailable") {
    return (
      <PublicDataUnavailable title="Announcements" reason={selection.reason} />
    );
  }
  const { item: notice, demoLabel } =
    await selection.repository.getNotice(id);
  if (!notice) notFound();
  const { items: recent } = await selection.repository.listNotices({
    pageSize: 4,
  });
  const others = recent.filter((a) => a.id !== notice.id).slice(0, 3);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 md:px-8 md:py-16">
      <div>
        <Link href="/announcements" className={cn(buttonVariants({ variant: "ghost" }), "h-10 px-2")}>
          <ArrowLeft size={16} aria-hidden="true" /> All announcements
        </Link>
      </div>
      <article className="flex max-w-[760px] flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary" className="w-fit rounded-md">{notice.level}</Badge>
          {demoLabel ? <DemoBadge /> : null}
        </div>
        <h1 className="font-display text-2xl font-medium leading-tight">{notice.title}</h1>
        <p className="text-sm text-muted-foreground">
          <time dateTime={notice.date}>{formatDate(notice.date)}</time> · {notice.channel}
        </p>
        {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
        <p className="text-base leading-relaxed">{notice.body}</p>
        {demoLabel ? (
          <p className="text-sm text-muted-foreground">
            This is sample content showing how a notice will read. It is not an
            official department announcement — confirm real notices with your
            class rep until the pilot launches.
          </p>
        ) : null}
      </article>
      <section aria-labelledby="more-notices" className="flex flex-col gap-4">
        <h2 id="more-notices" className="font-display text-xl font-medium">
          {demoLabel ? "More sample notices" : "More notices"}
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {others.map((a) => (
            <Card key={a.id}>
              <CardHeader>
                <Badge variant="secondary" className="w-fit rounded-md">{a.level}</Badge>
                <CardTitle className="text-lg">
                  <Link href={`/announcements/${a.id}`} className="underline-offset-4 hover:underline">{a.title}</Link>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  <time dateTime={a.date}>{formatDate(a.date)}</time>
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
