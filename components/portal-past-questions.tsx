"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { cn } from "@/lib/utils";
import {
  createPastQuestionFromUpload,
  filterPastQuestions,
  isPastQuestionDownloadable,
  validatePastQuestionUpload,
  type PastQuestion,
  type PastQuestionUploadErrors,
} from "@/lib/portal-phase4";
import { LEVELS, type Course, type Level } from "@/lib/sample-data";

type LevelChoice = "my-level" | "all" | Level;

function statusChipClassName(status: PastQuestion["status"]): string {
  return status === "Approved sample"
    ? "border-[#14532d] bg-[#e9f4ec] text-[#14532d]"
    : "border-gold bg-[#faf3e3] text-foreground";
}

export function PortalPastQuestions({
  level,
  items,
  courses,
  onAdd,
}: {
  level: Level;
  items: PastQuestion[];
  courses: Course[];
  onAdd: (item: PastQuestion) => void;
}) {
  const [query, setQuery] = useState("");
  const [levelChoice, setLevelChoice] = useState<LevelChoice>("my-level");
  const [courseCode, setCourseCode] = useState("");
  const [session, setSession] = useState("2025/2026");
  const [semester, setSemester] = useState("Harmattan");
  const [examType, setExamType] = useState("Exam");
  const [fileName, setFileName] = useState("");
  const [errors, setErrors] = useState<PastQuestionUploadErrors>({});
  const [success, setSuccess] = useState("");
  const errorSummaryRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(
    () =>
      filterPastQuestions(items, {
        query,
        level: levelChoice,
        currentLevel: level,
      }),
    [items, query, levelChoice, level],
  );

  function resetSearch() {
    setQuery("");
    setLevelChoice("my-level");
  }

  function handleUpload(event: React.FormEvent) {
    event.preventDefault();
    const input = { courseCode, session, semester, examType, fileName };
    const nextErrors = validatePastQuestionUpload(input);
    setErrors(nextErrors);
    setSuccess("");
    if (Object.keys(nextErrors).length > 0) {
      requestAnimationFrame(() => errorSummaryRef.current?.focus());
      return;
    }
    const normalized = courseCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const matchedCourse = courses.find((c) => c.code === normalized);
    const item = createPastQuestionFromUpload(input, {
      id: `pq-upload-${items.length + 1}`,
      uploadedDate: new Date().toISOString().slice(0, 10),
      courseTitle: matchedCourse?.title,
      fallbackLevel: level,
    });
    onAdd(item);
    setSuccess(
      "Sample added in Pending approval at the top of this list. Demo only — the file was not uploaded or stored, and in the real system it would appear only after approval.",
    );
    toast.success("Sample past question added as Pending approval (demo only).");
    setCourseCode("");
    setFileName("");
  }

  const fieldError = (id: string, message?: string) =>
    message ? (
      <p id={id} className="text-sm font-medium text-destructive">
        {message}
      </p>
    ) : null;

  return (
    <section id="past-questions" className="flex scroll-mt-20 flex-col gap-4">
      <h2 className="font-display text-xl font-medium">
        Sample past questions
      </h2>
      <SampleNote>
        Demo — sample past-question library. Every record, uploader and file
        below is a sample; nothing is uploaded or stored.
      </SampleNote>
      <p className="text-sm text-muted-foreground">
        Pending approval sample items stay visible so you can see their
        status, but they are not downloadable until approved.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-[240px] flex-1 flex-col gap-2 sm:max-w-[420px]">
          <Label htmlFor="past-search">
            Search past questions by course code (sample)
          </Label>
          <Input
            id="past-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try SEN201 or sen 201"
            className="min-h-11"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="past-level">Level filter (sample)</Label>
          <Select
            value={levelChoice}
            onValueChange={(value) => setLevelChoice(value as LevelChoice)}
            items={[
              { value: "my-level", label: `My level (${level})` },
              { value: "all", label: "All levels" },
              ...LEVELS.map((l) => ({ value: l, label: l })),
            ]}
          >
            <SelectTrigger id="past-level" className="min-h-11 w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem className="min-h-11" value="my-level">My level ({level})</SelectItem>
              <SelectItem className="min-h-11" value="all">All levels</SelectItem>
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
        {query.trim() || levelChoice !== "my-level"
          ? `${filtered.length} sample ${filtered.length === 1 ? "result" : "results"} shown (demo only).`
          : `${filtered.length} sample past questions for ${level} shown (demo only).`}
      </p>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">
            Sample: no past questions match this search. Try a course code
            like SEN201, or reset the filters.
          </p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={resetSearch}
          >
            Reset search (demo)
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((item) => {
            const downloadable = isPastQuestionDownloadable(item);
            return (
              <Card key={item.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex w-fit items-center rounded-md border px-2 py-1 text-xs font-medium",
                        statusChipClassName(item.status),
                      )}
                    >
                      {item.status}
                      {downloadable ? "" : " — awaiting approval"}
                    </span>
                    <span className="font-mono text-sm font-medium">
                      {item.courseCode}
                    </span>
                  </div>
                  <CardTitle className="text-lg break-words">
                    {item.courseTitle}
                  </CardTitle>
                  <CardDescription>
                    {item.session} · {item.semester} · {item.examType} ·{" "}
                    {item.level} (sample)
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col items-start gap-2">
                  <p className="text-sm">
                    Uploader: {item.uploader} · File: {item.fileName}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {item.fileFormat} · {item.fileSize} · {item.filePages} ·
                    Uploaded {item.uploadedDate} (sample)
                  </p>
                  {downloadable ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() =>
                        toast.info(
                          "Sample PDF — no real file behind this button in this demo.",
                        )
                      }
                    >
                      Open sample PDF (demo)
                    </Button>
                  ) : (
                    <div className="flex flex-col items-start gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        disabled
                      >
                        Not downloadable yet (demo)
                      </Button>
                      <p className="text-sm text-muted-foreground">
                        Awaiting approval (sample) — this pending item cannot
                        be downloaded.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            Upload a sample past question (demo only)
          </CardTitle>
          <CardDescription>
            Demo only — the file is not uploaded or stored. In the real system
            an upload would appear only after approval.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={handleUpload} noValidate>
            {Object.keys(errors).length > 0 ? (
              <div
                ref={errorSummaryRef}
                tabIndex={-1}
                role="alert"
                className="rounded-md border border-destructive bg-background p-3 outline-none"
              >
                <p className="text-sm font-medium text-destructive">
                  Fix these sample upload errors:
                </p>
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {(Object.entries(errors) as [string, string][]).map(
                    ([field, message]) => (
                      <li key={field}>
                        <a href={`#pq-${field}`} className="underline">
                          {message}
                        </a>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="pq-courseCode">Course code (sample)</Label>
                <Input
                  id="pq-courseCode"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  placeholder="SEN201"
                  aria-invalid={Boolean(errors.courseCode)}
                  aria-describedby={
                    errors.courseCode ? "pq-courseCode-error" : undefined
                  }
                  className="min-h-11"
                />
                {fieldError("pq-courseCode-error", errors.courseCode)}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="pq-session">Session (sample)</Label>
                <Input
                  id="pq-session"
                  value={session}
                  onChange={(e) => setSession(e.target.value)}
                  placeholder="2025/2026"
                  inputMode="numeric"
                  aria-invalid={Boolean(errors.session)}
                  aria-describedby={errors.session ? "pq-session-error" : undefined}
                  className="min-h-11"
                />
                {fieldError("pq-session-error", errors.session)}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="pq-semester">Semester (sample)</Label>
                <Select
                  value={semester}
                  onValueChange={(value) => setSemester(value ?? "Harmattan")}
                  items={{
                    Harmattan: "Harmattan",
                    Rain: "Rain",
                  }}
                >
                  <SelectTrigger
                    id="pq-semester"
                    className="min-h-11 w-full"
                    aria-invalid={Boolean(errors.semester)}
                    aria-describedby={
                      errors.semester ? "pq-semester-error" : undefined
                    }
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem className="min-h-11" value="Harmattan">Harmattan</SelectItem>
                    <SelectItem className="min-h-11" value="Rain">Rain</SelectItem>
                  </SelectContent>
                </Select>
                {fieldError("pq-semester-error", errors.semester)}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="pq-examType">Exam type (sample)</Label>
                <Select
                  value={examType}
                  onValueChange={(value) => setExamType(value ?? "Exam")}
                  items={{
                    Exam: "Exam",
                    Test: "Test",
                    Quiz: "Quiz",
                  }}
                >
                  <SelectTrigger id="pq-examType" className="min-h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem className="min-h-11" value="Exam">Exam</SelectItem>
                    <SelectItem className="min-h-11" value="Test">Test</SelectItem>
                    <SelectItem className="min-h-11" value="Quiz">Quiz</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="pq-fileName">
                Sample PDF file (demo — nothing is uploaded)
              </Label>
              <Input
                id="pq-fileName"
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
                aria-invalid={Boolean(errors.fileName)}
                aria-describedby={errors.fileName ? "pq-fileName-error" : undefined}
                className="min-h-11"
              />
              <p className="text-sm text-muted-foreground">
                {fileName
                  ? `Selected (sample, not stored): ${fileName}`
                  : "Choose a PDF to see the sample pending state. The file stays on your device."}
              </p>
              {fieldError("pq-fileName-error", errors.fileName)}
            </div>

            <Button type="submit" className="min-h-11 w-fit">
              Add sample past question (demo)
            </Button>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {success}
            </p>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
