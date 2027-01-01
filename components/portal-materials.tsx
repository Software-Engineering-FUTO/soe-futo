"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import Link from "next/link";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SampleNote } from "@/components/site-blocks";
import { cn } from "@/lib/utils";
import type { Material } from "@/lib/demo-portal-data";
import type { Course, Level } from "@/lib/sample-data";

export function PortalMaterials({
  level,
  courses,
  materials,
}: {
  level: Level;
  courses: Course[];
  materials: Material[];
}) {
  return (
    <section id="materials" className="flex scroll-mt-20 flex-col gap-4">
      <h2 className="font-display text-xl font-medium">
        Sample materials for {level}
      </h2>
      <SampleNote>
        Demo — sample materials grouped by course. No real files behind these
        buttons.
      </SampleNote>
      {courses.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Sample: no courses or materials listed for {level} yet.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {courses.map((course) => {
            const courseMaterials = materials.filter(
              (m) => m.courseCode === course.code,
            );
            return (
              <Card key={course.code}>
                <CardHeader>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="secondary" className="h-auto rounded-md px-2 py-1">
                      {course.units} units (sample)
                    </Badge>
                    <span className="font-mono text-sm font-medium">
                      {course.code}
                    </span>
                  </div>
                  <CardTitle className="text-lg break-words">
                    {course.title}
                  </CardTitle>
                  <CardDescription>
                    Lecturer: {course.lecturer} (sample) · Resources:{" "}
                    {course.resources.join(" · ")}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col items-start gap-3">
                  <Link
                    href={`/courses/${course.code}`}
                    className={cn(
                      buttonVariants({ variant: "outline" }),
                      "min-h-11",
                    )}
                  >
                    View sample outline
                  </Link>
                  {courseMaterials.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Sample: no materials listed for {course.code} yet.
                    </p>
                  ) : (
                    <ul className="flex w-full flex-col gap-3">
                      {courseMaterials.map((material) => (
                        <li
                          key={material.id}
                          className="flex flex-col gap-2 border-t border-border pt-3"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant="outline"
                              className="h-auto rounded-md px-2 py-1"
                            >
                              {material.kind}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              Updated {material.updated} (sample)
                            </span>
                          </div>
                          <p className="text-sm font-medium break-words">
                            {material.title}
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11 w-fit"
                            onClick={() =>
                              toast.info(
                                "Sample material — no real file behind this button in this demo.",
                              )
                            }
                          >
                            Open sample file
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
