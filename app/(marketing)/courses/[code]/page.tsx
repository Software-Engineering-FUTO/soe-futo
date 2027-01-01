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
import { SampleNote } from "@/components/site-blocks";
import { courses } from "@/lib/sample-data";
import { CourseDetail } from "./course-detail";

export function generateStaticParams() {
  return courses.map((c) => ({ code: c.code }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const course = courses.find((c) => c.code === code);
  if (!course) return { title: "Course not found — MyASES (demo)" };
  return {
    title: `${course.code} ${course.title} — MyASES (demo)`,
    description: "Sample course outline on the MyASES demo site. Not the official course outline.",
  };
}

export default async function CoursePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const course = courses.find((c) => c.code === code);
  if (!course) notFound();
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-10 md:px-8 md:py-16">
      <div>
        <Link href="/courses" className={cn(buttonVariants({ variant: "ghost" }), "h-10 px-2")}>
          <ArrowLeft size={16} aria-hidden="true" /> All courses
        </Link>
      </div>
      <CourseDetail course={course} />
      <SampleNote />
    </div>
  );
}
