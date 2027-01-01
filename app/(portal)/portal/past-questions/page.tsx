"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// /portal/past-questions — past questions on their own page.
import { useState } from "react";
import { PortalPastQuestions } from "@/components/portal-past-questions";
import { usePortal } from "@/components/portal-shell";
import { samplePastQuestions, type PastQuestion } from "@/lib/portal-phase4";
import { courses } from "@/lib/sample-data";

export default function PortalPastQuestionsPage() {
  const { level } = usePortal();
  const [pastQuestions, setPastQuestions] = useState<PastQuestion[]>(samplePastQuestions);
  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <h1 className="sr-only">Past questions</h1>
      <PortalPastQuestions
        level={level}
        items={pastQuestions}
        courses={courses}
        onAdd={(item) => setPastQuestions((prev) => [item, ...prev])}
      />
    </div>
  );
}
