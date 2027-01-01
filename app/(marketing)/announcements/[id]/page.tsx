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
import { DemoBadge, SampleNote, formatDate } from "@/components/site-blocks";
import { announcements } from "@/lib/sample-data";

export function generateStaticParams() {
  return announcements.map((a) => ({ id: a.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const notice = announcements.find((a) => a.id === id);
  if (!notice) return { title: "Announcement not found — MyASES (demo)" };
  return {
    title: `${notice.title} — MyASES (demo)`,
    description: "Sample announcement on the MyASES demo site. Not an official department notice.",
  };
}

export default async function AnnouncementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const notice = announcements.find((a) => a.id === id);
  if (!notice) notFound();
  const others = announcements.filter((a) => a.id !== notice.id).slice(0, 3);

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
          <DemoBadge />
        </div>
        <h1 className="font-display text-2xl font-medium leading-tight">{notice.title}</h1>
        <p className="text-sm text-muted-foreground">
          <time dateTime={notice.date}>{formatDate(notice.date)}</time> · {notice.channel}
        </p>
        <SampleNote />
        <p className="text-base leading-relaxed">{notice.body}</p>
        <p className="text-sm text-muted-foreground">
          This is sample content showing how a notice will read. It is not an
          official department announcement — confirm real notices with your
          class rep until the pilot launches.
        </p>
      </article>
      <section aria-labelledby="more-notices" className="flex flex-col gap-4">
        <h2 id="more-notices" className="font-display text-xl font-medium">More sample notices</h2>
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
