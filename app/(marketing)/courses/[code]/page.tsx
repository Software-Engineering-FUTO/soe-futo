/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PublicDataUnavailable, SampleNote } from "@/components/site-blocks";
import { selectPublicData } from "@/lib/public-data/factory";
import { CourseDetail } from "./course-detail";

// Runtime env decides demo-sample vs unavailable (see
// lib/public-data/load.ts), so this page must not be prerendered.
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const selection = selectPublicData();
  if (selection.kind === "unavailable") {
    return { title: "Course unavailable — MyASES" };
  }
  const { item: course, isDemo } =
    await selection.repository.getCourseByCode(code);
  if (!course) return { title: "Course not found — MyASES (demo)" };
  return {
    title: isDemo
      ? `${course.code} ${course.title} — MyASES (demo)`
      : `${course.code} ${course.title} — MyASES`,
    description: isDemo
      ? "Sample course outline on the MyASES demo site. Not the official course outline."
      : "Course outline on MyASES.",
  };
}

export default async function CoursePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const selection = selectPublicData();
  if (selection.kind === "unavailable") {
    return <PublicDataUnavailable title="Courses" reason={selection.reason} />;
  }
  const { item: course, demoLabel } =
    await selection.repository.getCourseByCode(code);
  if (!course) notFound();
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-10 md:px-8 md:py-16">
      <div>
        <Link href="/courses" className={cn(buttonVariants({ variant: "ghost" }), "h-10 px-2")}>
          <ArrowLeft size={16} aria-hidden="true" /> All courses
        </Link>
      </div>
      <CourseDetail course={course} demoLabel={demoLabel} />
      {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
    </div>
  );
}
