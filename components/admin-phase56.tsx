// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

/**
 * Phase 5 admin/moderation shell (FR-9) + Phase 6 review queue.
 * Demo-labelled: sample data from lib/demo-admin56.ts, actions change
 * local state only. The real API (lib/admin-projects) is fail-closed
 * (503) until a database executor is wired — nothing here pretends to
 * save. Access control is the server-side admin gate, not this page.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SampleNote } from "@/components/site-blocks";
import {
  DEMO_CONTENT_KIND_LABELS, DEMO_ROLE_LABELS, DEMO_SUBMISSION_LABELS,
  demoAccounts, demoAudit, demoContent, demoSubmissions, demoUsage,
  type DemoAccount, type DemoAuditEntry, type DemoContentItem,
  type DemoContentKind, type DemoRole, type DemoSubmission,
} from "@/lib/demo-admin56";

const LEVELS = ["100L", "200L", "300L", "400L", "500L"];
const PROVISION_ROLES: DemoRole[] = ["class_rep", "lecturer", "dues_officer", "admin"];
const ALL_ROLES: DemoRole[] = ["student", ...PROVISION_ROLES];

function statusBadge(status: string) {
  return (
    <Badge variant="outline" className="rounded-md whitespace-nowrap">
      {status.replaceAll("_", " ")} (sample)
    </Badge>
  );
}

function TableWrap({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export function AdminPhase56() {
  const [accounts, setAccounts] = useState<DemoAccount[]>(demoAccounts);
  const [content, setContent] = useState<DemoContentItem[]>(demoContent);
  const [audit, setAudit] = useState<DemoAuditEntry[]>(demoAudit);
  const [submissions, setSubmissions] = useState<DemoSubmission[]>(demoSubmissions);
  const [kind, setKind] = useState<DemoContentKind>("showcase");
  const [auditAction, setAuditAction] = useState("all");
  const [auditQuery, setAuditQuery] = useState("");
  const [provision, setProvision] = useState({ name: "", email: "", role: "class_rep" as DemoRole, level: "200L" });
  const [shellForm, setShellForm] = useState({ election: "", duesName: "", duesAmount: "" });
  const [reviewComment, setReviewComment] = useState<Record<string, string>>({});

  const live = content.filter((c) => !c.deleted);
  const deleted = content.filter((c) => c.deleted);
  const pendingCount = live.filter((c) => c.status === "pending" || c.status === "draft").length;

  const filteredAudit = useMemo(
    () =>
      audit.filter(
        (e) =>
          (auditAction === "all" || e.action === auditAction) &&
          `${e.actor} ${e.action} ${e.target}`.toLowerCase().includes(auditQuery.toLowerCase()),
      ),
    [audit, auditAction, auditQuery],
  );
  const auditActions = [...new Set(audit.map((e) => e.action))];

  function log(action: string, target: string) {
    setAudit((prev) => [
      { id: `au-${Date.now()}`, time: "Just now (demo)", actor: "Sample Admin (you, demo)", action, target },
      ...prev,
    ]);
  }
  function demoToast(message: string) {
    toast.success(`${message} Demo only — nothing was saved on a server.`);
  }

  function decide(item: DemoContentItem, action: string, status: string) {
    setContent((prev) => prev.map((c) => (c.id === item.id ? { ...c, status } : c)));
    log(`content.${action}`, `${item.kind} · ${item.title}`);
    demoToast(`Sample ${item.kind} item ${status.replaceAll("_", " ")}.`);
  }
  function setDeleted(item: DemoContentItem, isDeleted: boolean) {
    setContent((prev) => prev.map((c) => (c.id === item.id ? { ...c, deleted: isDeleted } : c)));
    log(isDeleted ? "content.deleted" : "content.restored", `${item.kind} · ${item.title}`);
    demoToast(isDeleted ? "Sample item soft-deleted (recoverable)." : "Sample item restored.");
  }
  function actionsFor(item: DemoContentItem) {
    const btn = (label: string, action: string, status: string) => (
      <Button key={label} size="sm" variant="outline" className="h-9" onClick={() => decide(item, action, status)}>
        {label}
      </Button>
    );
    const buttons: React.ReactNode[] = [];
    if (item.status === "pending") buttons.push(btn("Approve", "approved", "approved"), btn("Reject", "rejected", "rejected"));
    if (item.kind === "timetable" && item.status === "draft") buttons.push(btn("Approve", "approved", "approved"));
    if (item.kind === "timetable" && item.status === "approved") buttons.push(btn("Revert", "reverted", "reverted"));
    if (item.kind === "elections" && item.status === "draft") buttons.push(btn("Publish", "published", "published"));
    if (item.kind === "elections" && item.status === "published") buttons.push(btn("Close", "closed", "closed"));
    if (item.kind === "dues_items" && item.status === "active") buttons.push(btn("Archive", "archived", "archived"));
    if (item.kind === "dues_items" && item.status === "archived") buttons.push(btn("Activate", "activated", "active"));
    buttons.push(
      <Button key="delete" size="sm" variant="ghost" className="h-9" onClick={() => setDeleted(item, true)}>
        Delete
      </Button>,
    );
    return <div className="flex flex-wrap gap-1">{buttons}</div>;
  }

  function submitProvision(event: React.FormEvent) {
    event.preventDefault();
    if (!provision.name.trim() || !provision.email.includes("@")) {
      toast.error("Enter a sample name and email to preview provisioning.");
      return;
    }
    const account: DemoAccount = {
      id: `acc-${Date.now()}`, name: provision.name.trim(),
      detail: provision.email.trim(), role: provision.role,
      status: "email_unverified",
      level: provision.role === "class_rep" ? provision.level : null,
    };
    setAccounts((prev) => [account, ...prev]);
    log("admin.account_provisioned", `user · ${account.name}`);
    setProvision({ name: "", email: "", role: "class_rep", level: "200L" });
    demoToast("Sample account provisioned as email-unverified.");
  }

  function review(submission: DemoSubmission, status: DemoSubmission["status"]) {
    const comment = (reviewComment[submission.id] ?? "").trim();
    if (status === "needs_changes" && !comment) {
      toast.error("Add reviewer feedback before sending it back (demo).");
      return;
    }
    setSubmissions((prev) =>
      prev.map((s) =>
        s.id === submission.id
          ? { ...s, status, comments: comment ? [...s.comments, { author: "Sample Admin (reviewer, demo)", body: comment }] : s.comments }
          : s,
      ),
    );
    log(`submission.${status}`, `submission · ${submission.title}`);
    demoToast(`Sample submission marked ${DEMO_SUBMISSION_LABELS[status].toLowerCase()}.`);
  }

  const stats = [
    { label: "Registered (sample)", value: demoUsage.registeredByLevel.reduce((n, r) => n + r.count, 0) },
    { label: "Weekly active (sample)", value: demoUsage.weeklyActive },
    { label: "Showcase approved (sample)", value: demoUsage.showcaseApproved },
    { label: "Pending reviews (sample)", value: pendingCount },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Admin &amp; moderation</h1>
        <p className="text-base text-muted-foreground">
          Accounts, roles, content moderation, elections and dues-item shells,
          the SIWES/FYP review queue, audit log, and soft-delete recovery.
          Admin only, behind the server-side gate.
        </p>
        <SampleNote>
          Demo shell with sample data. The Phase 5/6 API is built and
          fail-closed (503) until the database is wired; actions here change
          this page only.
        </SampleNote>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader>
              <CardDescription>{stat.label}</CardDescription>
              <CardTitle className="text-2xl">{stat.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="usage" className="w-full">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="usage">Usage</TabsTrigger>
          <TabsTrigger value="accounts">Accounts &amp; roles</TabsTrigger>
          <TabsTrigger value="content">Content</TabsTrigger>
          <TabsTrigger value="shells">Elections &amp; dues</TabsTrigger>
          <TabsTrigger value="submissions">Submissions</TabsTrigger>
          <TabsTrigger value="audit">Audit log</TabsTrigger>
          <TabsTrigger value="recovery">Recovery ({deleted.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="usage">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Usage numbers (sample)</CardTitle>
              <CardDescription>
                Registered students per level, weekly active, courses with
                resources ({demoUsage.coursesWithResources}), showcase count.
                Illustrative only — real numbers come from the API.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {demoUsage.registeredByLevel.map((row) => (
                <div key={row.level} className="flex flex-col gap-1">
                  <div className="flex justify-between text-sm">
                    <span className="font-medium">{row.level} registered (sample)</span>
                    <span className="text-muted-foreground">{row.count}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-md bg-secondary" role="img" aria-label={`${row.level}: ${row.count} sample registrations`}>
                    <div className="h-full bg-accent" style={{ width: `${Math.min(100, row.count)}%` }} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="accounts" className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Provision staff / rep / admin (sample)</CardTitle>
              <CardDescription>
                Created outside student signup, email-unverified with an
                admin-set temporary password in the real system. Students
                only arrive through class-list signup.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitProvision} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="prov-name">Full name (sample)</Label>
                  <Input id="prov-name" value={provision.name} onChange={(e) => setProvision({ ...provision, name: e.target.value })} placeholder="Sample Person" />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="prov-email">Email (sample)</Label>
                  <Input id="prov-email" type="email" value={provision.email} onChange={(e) => setProvision({ ...provision, email: e.target.value })} placeholder="person@sample.invalid" />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="prov-role">Role</Label>
                  <Select value={provision.role} onValueChange={(v) => setProvision({ ...provision, role: v as DemoRole })} items={PROVISION_ROLES.map((r) => ({ value: r, label: DEMO_ROLE_LABELS[r] }))}>
                    <SelectTrigger id="prov-role" className="h-10 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{PROVISION_ROLES.map((r) => <SelectItem key={r} value={r}>{DEMO_ROLE_LABELS[r]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="prov-level">Level (class reps)</Label>
                  <Select value={provision.level} onValueChange={(v) => v && setProvision({ ...provision, level: v })} items={LEVELS.map((l) => ({ value: l, label: l }))}>
                    <SelectTrigger id="prov-level" className="h-10 w-full" disabled={provision.role !== "class_rep"}><SelectValue /></SelectTrigger>
                    <SelectContent>{LEVELS.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="flex items-end">
                  <Button type="submit" className="h-10 w-full sm:w-auto">Provision (demo)</Button>
                </div>
              </form>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Accounts (sample)</CardTitle>
              <CardDescription>Role, suspend/reactivate, and soft-delete are server-checked in the real system, with a last-admin lockout guard.</CardDescription>
            </CardHeader>
            <CardContent>
              <TableWrap label="Sample accounts">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Name</TableHead><TableHead>Detail</TableHead>
                    <TableHead>Level</TableHead><TableHead>Status</TableHead>
                    <TableHead>Role</TableHead><TableHead>Actions</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {accounts.map((account) => (
                      <TableRow key={account.id}>
                        <TableCell className="font-medium">{account.name}</TableCell>
                        <TableCell className="break-all">{account.detail}</TableCell>
                        <TableCell>{account.level ?? "—"}</TableCell>
                        <TableCell>{statusBadge(account.status)}</TableCell>
                        <TableCell>
                          <Select
                            value={account.role}
                            onValueChange={(v) => {
                              setAccounts((prev) => prev.map((a) => (a.id === account.id ? { ...a, role: v as DemoRole } : a)));
                              log("admin.account_role_changed", `user · ${account.name}`);
                              demoToast(`Sample role updated for ${account.name}.`);
                            }}
                            items={ALL_ROLES.map((r) => ({ value: r, label: DEMO_ROLE_LABELS[r] }))}
                          >
                            <SelectTrigger aria-label={`Role for ${account.name}`} className="h-9 w-[150px]"><SelectValue /></SelectTrigger>
                            <SelectContent>{ALL_ROLES.map((r) => <SelectItem key={r} value={r}>{DEMO_ROLE_LABELS[r]}</SelectItem>)}</SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <Button
                            size="sm" variant="outline" className="h-9"
                            onClick={() => {
                              const next = account.status === "suspended" ? "active" : "suspended";
                              setAccounts((prev) => prev.map((a) => (a.id === account.id ? { ...a, status: next } : a)));
                              log(next === "suspended" ? "admin.account_suspended" : "admin.account_reactivated", `user · ${account.name}`);
                              demoToast(`Sample account ${next}.`);
                            }}
                          >
                            {account.status === "suspended" ? "Reactivate" : "Suspend"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableWrap>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="content">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Moderate content (sample)</CardTitle>
              <CardDescription>
                Courses, announcements, timetable, showcase, events, elections,
                dues items, and staff. Nobody approves their own submission in
                the real system.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Content type">
                {(Object.keys(DEMO_CONTENT_KIND_LABELS) as DemoContentKind[]).map((k) => (
                  <Button key={k} size="sm" variant={kind === k ? "default" : "outline"} className="h-9" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {DEMO_CONTENT_KIND_LABELS[k]}
                  </Button>
                ))}
              </div>
              <TableWrap label={`Sample ${DEMO_CONTENT_KIND_LABELS[kind]}`}>
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Title</TableHead><TableHead>Detail</TableHead>
                    <TableHead>Status</TableHead><TableHead>Actions</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {live.filter((c) => c.kind === kind).map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">{item.title}</TableCell>
                        <TableCell>{item.subtitle}</TableCell>
                        <TableCell>{statusBadge(item.status)}</TableCell>
                        <TableCell>{actionsFor(item)}</TableCell>
                      </TableRow>
                    ))}
                    {live.filter((c) => c.kind === kind).length === 0 && (
                      <TableRow><TableCell colSpan={4} className="text-muted-foreground">No sample items of this type.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableWrap>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="shells" className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Election shell (sample)</CardTitle>
              <CardDescription>Title, offices, candidates, rules, and window are managed here. Voting itself is Phase 8 — no ballots exist yet.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="election-title">Election title (sample)</Label>
                <Input id="election-title" value={shellForm.election} onChange={(e) => setShellForm({ ...shellForm, election: e.target.value })} placeholder="Sample ASES Election" />
              </div>
              <Button className="h-10 w-fit" onClick={() => {
                if (!shellForm.election.trim()) { toast.error("Enter a sample election title."); return; }
                setContent((prev) => [{ id: `el-${Date.now()}`, kind: "elections", title: shellForm.election.trim(), subtitle: "Draft shell (sample)", status: "draft" }, ...prev]);
                log("content.created", `elections · ${shellForm.election.trim()}`);
                setShellForm({ ...shellForm, election: "" });
                demoToast("Sample election draft created. Manage it under Content → Elections.");
              }}>Create draft (demo)</Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Dues item shell (sample)</CardTitle>
              <CardDescription>Departmental dues only — never university or School fees. Payments and receipts are Phase 7.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-name">Name (sample)</Label>
                  <Input id="dues-name" value={shellForm.duesName} onChange={(e) => setShellForm({ ...shellForm, duesName: e.target.value })} placeholder="Sample departmental dues" />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-amount">Amount in naira (sample)</Label>
                  <Input id="dues-amount" inputMode="numeric" value={shellForm.duesAmount} onChange={(e) => setShellForm({ ...shellForm, duesAmount: e.target.value })} placeholder="5000" />
                </div>
              </div>
              <Button className="h-10 w-fit" onClick={() => {
                const amount = Number(shellForm.duesAmount);
                if (!shellForm.duesName.trim() || !Number.isFinite(amount) || amount <= 0) {
                  toast.error("Enter a sample name and a positive amount.");
                  return;
                }
                setContent((prev) => [{ id: `d-${Date.now()}`, kind: "dues_items", title: shellForm.duesName.trim(), subtitle: `₦${amount.toLocaleString("en-NG")} (sample)`, status: "active" }, ...prev]);
                log("content.created", `dues_items · ${shellForm.duesName.trim()}`);
                setShellForm({ ...shellForm, duesName: "", duesAmount: "" });
                demoToast("Sample dues item created. Manage it under Content → Dues items.");
              }}>Create dues item (demo)</Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="submissions" className="flex flex-col gap-4">
          {submissions.map((submission) => (
            <Card key={submission.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="rounded-md">{submission.type} (sample)</Badge>
                  {statusBadge(submission.status)}
                </div>
                <CardTitle className="text-lg">{submission.title}</CardTitle>
                <CardDescription>{submission.supervisorOrCompany}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {submission.comments.map((comment, i) => (
                  <p key={i} className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                    <span className="font-medium">{comment.author}:</span> {comment.body}
                  </p>
                ))}
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`review-${submission.id}`}>Reviewer comment (sample)</Label>
                  <Textarea
                    id={`review-${submission.id}`} rows={2}
                    value={reviewComment[submission.id] ?? ""}
                    onChange={(e) => setReviewComment({ ...reviewComment, [submission.id]: e.target.value })}
                    placeholder="Feedback for the student (required to send back)"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="h-10" disabled={submission.status !== "submitted"} onClick={() => review(submission, "under_review")}>Start review</Button>
                  <Button size="sm" className="h-10" disabled={submission.status !== "under_review"} onClick={() => review(submission, "approved")}>Approve</Button>
                  <Button size="sm" variant="outline" className="h-10" disabled={submission.status === "approved"} onClick={() => review(submission, "needs_changes")}>Needs changes</Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Audit log (sample)</CardTitle>
              <CardDescription>Who posted, edited, deleted, approved, confirmed, or published what. Filter by action or search actor/target.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="audit-action">Action filter</Label>
                  <Select value={auditAction} onValueChange={(v) => v && setAuditAction(v)} items={[{ value: "all", label: "All actions" }, ...auditActions.map((a) => ({ value: a, label: a }))]}>
                    <SelectTrigger id="audit-action" className="h-10 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All actions</SelectItem>
                      {auditActions.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="audit-q">Search actor or target</Label>
                  <Input id="audit-q" value={auditQuery} onChange={(e) => setAuditQuery(e.target.value)} placeholder="Sample Admin" />
                </div>
              </div>
              <TableWrap label="Sample audit log">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Time</TableHead><TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead><TableHead>Target</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {filteredAudit.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="font-mono text-sm whitespace-nowrap">{entry.time}</TableCell>
                        <TableCell>{entry.actor}</TableCell>
                        <TableCell className="font-mono text-sm">{entry.action}</TableCell>
                        <TableCell>{entry.target}</TableCell>
                      </TableRow>
                    ))}
                    {filteredAudit.length === 0 && (
                      <TableRow><TableCell colSpan={4} className="text-muted-foreground">No sample entries match those filters.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableWrap>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="recovery">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Soft-deleted items (sample)</CardTitle>
              <CardDescription>Deleted content is recoverable here until a permanent purge policy exists. Restoring is audit-logged.</CardDescription>
            </CardHeader>
            <CardContent>
              <TableWrap label="Sample soft-deleted items">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Type</TableHead><TableHead>Title</TableHead>
                    <TableHead>Status</TableHead><TableHead>Action</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {deleted.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>{DEMO_CONTENT_KIND_LABELS[item.kind]}</TableCell>
                        <TableCell className="font-medium">{item.title}</TableCell>
                        <TableCell>{statusBadge(item.status)}</TableCell>
                        <TableCell>
                          <Button size="sm" variant="outline" className="h-9" onClick={() => setDeleted(item, false)}>Restore</Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {deleted.length === 0 && (
                      <TableRow><TableCell colSpan={4} className="text-muted-foreground">Nothing deleted (sample).</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableWrap>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
