// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

// Admin dashboard demo content behind the Phase 0 admin gate: overview
// counts, roles, showcase approvals, notices, courses, audit log and
// usage. Every number and account is sample data and every action only
// changes this page's local state — no persistence behind it yet. Access
// control is the server-side gate (proxy.ts + admin layout), not a
// client-side demo flag.

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SampleNote } from "@/components/site-blocks";
import {
  ROLE_MATRIX,
  ROLES,
  sampleAccounts,
  sampleAudit,
  sampleUsage,
  type AuditEntry,
  type Role,
  type SampleAccount,
} from "@/lib/demo-portal-data";
import {
  announcements,
  courses,
  projects,
  type Project,
} from "@/lib/sample-data";

export default function AdminPage() {
  const [items, setItems] = useState<Project[]>(projects);
  const [accounts, setAccounts] = useState<SampleAccount[]>(sampleAccounts);
  const [audit, setAudit] = useState<AuditEntry[]>(sampleAudit);
  const [confirming, setConfirming] = useState<Project | null>(null);
  const pending = items.filter((p) => p.status !== "Approved sample");

  function logAudit(action: string, target: string) {
    setAudit((prev) => [
      {
        id: `au-${Date.now()}`,
        time: "Just now (demo)",
        actor: "Sample Admin (you, demo)",
        action,
        target,
      },
      ...prev,
    ]);
  }

  function approve(project: Project) {
    setItems((prev) =>
      prev.map((p) =>
        p.id === project.id ? { ...p, status: "Approved sample" } : p,
      ),
    );
    logAudit("Approved showcase entry", project.title);
    setConfirming(null);
    toast.success("Sample showcase entry approved. Added to the demo audit log.");
  }

  function changeRole(account: SampleAccount, role: Role) {
    setAccounts((prev) =>
      prev.map((a) => (a.id === account.id ? { ...a, role } : a)),
    );
    logAudit("Changed role", `${account.name} → ${role}`);
    toast.success(
      `Sample role updated: ${account.name} is now ${role}. Demo only — nothing was saved on a server.`,
    );
  }

  const stats = [
    { label: "Sample notices", value: announcements.length },
    { label: "Sample courses", value: courses.length },
    { label: "Sample accounts", value: accounts.length },
    { label: "Pending sample reviews", value: pending.length },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Admin dashboard</h1>
        <p className="text-base text-muted-foreground">
          Admin only: this page sits behind the server-side admin gate.
          Actions below change sample data on this page only.
        </p>
        <SampleNote>Sample counts below, not real measurements.</SampleNote>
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
          <TabsTrigger value="roles">Roles &amp; accounts</TabsTrigger>
          <TabsTrigger value="projects">Showcase</TabsTrigger>
          <TabsTrigger value="notices">Notices</TabsTrigger>
          <TabsTrigger value="courses">Courses</TabsTrigger>
          <TabsTrigger value="audit">Audit log</TabsTrigger>
        </TabsList>

        <TabsContent value="usage">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Usage (sample)</CardTitle>
              <CardDescription>
                Illustrative numbers against the proposed pilot targets —
                not measurements. Real usage arrives with the pilot.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {sampleUsage.map((row) => (
                <div key={row.label} className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">{row.label}</p>
                    <p className="text-sm text-muted-foreground">
                      {row.sampleValue} · {row.proposedTarget}
                    </p>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-md bg-secondary"
                    role="img"
                    aria-label={`${row.label}: ${row.sampleValue}, ${row.proposedTarget}`}
                  >
                    <div
                      className="h-full bg-accent"
                      style={{ width: `${row.samplePercent}%` }}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="roles">
          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Roles</CardTitle>
                <CardDescription>
                  One role per account, checked by the API on every request
                  in the real system.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Role</TableHead>
                      <TableHead>Can do</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ROLE_MATRIX.map((row) => (
                      <TableRow key={row.role}>
                        <TableCell className="font-medium">{row.role}</TableCell>
                        <TableCell>{row.canDo}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Sample accounts</CardTitle>
                <CardDescription>
                  Change a sample role to see the flow — it is recorded in
                  the demo audit log and nowhere else.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Detail</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Role</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {accounts.map((account) => (
                      <TableRow key={account.id}>
                        <TableCell className="font-medium">
                          {account.name}
                        </TableCell>
                        <TableCell>{account.detail}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="rounded-md">
                            {account.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Select
                            value={account.role}
                            onValueChange={(v) =>
                              changeRole(account, v as Role)
                            }
                            items={ROLES.filter((r) => r !== "Visitor").map(
                              (r) => ({ value: r, label: r }),
                            )}
                          >
                            <SelectTrigger
                              aria-label={`Role for ${account.name}`}
                              className="h-9 w-[150px]"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLES.filter((r) => r !== "Visitor").map(
                                (r) => (
                                  <SelectItem key={r} value={r}>
                                    {r}
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="projects">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Showcase entries</CardTitle>
              <CardDescription>
                Approve a pending sample entry. A toast confirms it and the
                demo audit log records it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Builders</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>
                      <span className="sr-only">Action</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>{p.title}</TableCell>
                      <TableCell>{p.builders}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="rounded-md">
                          {p.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {p.status !== "Approved sample" && (
                          <Button
                            size="sm"
                            className="h-8"
                            onClick={() => setConfirming(p)}
                          >
                            Approve
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notices">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Notices</CardTitle>
              <CardDescription>
                Sample notices across all levels.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {announcements.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.title}</TableCell>
                      <TableCell>{a.level}</TableCell>
                      <TableCell className="font-mono text-sm">
                        {a.date}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="courses">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Courses</CardTitle>
              <CardDescription>Sample courses by level.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>Units</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {courses.map((c) => (
                    <TableRow key={c.code}>
                      <TableCell className="font-mono text-sm">
                        {c.code}
                      </TableCell>
                      <TableCell>{c.title}</TableCell>
                      <TableCell>{c.level}</TableCell>
                      <TableCell>{c.units}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Audit log (sample)</CardTitle>
              <CardDescription>
                Who posted, edited, approved or changed a role. Sample
                entries plus anything you do on this page; a real log is
                written by the API.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Target</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {audit.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="font-mono text-sm">
                        {entry.time}
                      </TableCell>
                      <TableCell>{entry.actor}</TableCell>
                      <TableCell>{entry.action}</TableCell>
                      <TableCell>{entry.target}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={confirming !== null}
        onOpenChange={(o) => !o && setConfirming(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve this showcase entry?</DialogTitle>
            <DialogDescription>
              {confirming?.title} by {confirming?.builders}. Sample action
              only.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button onClick={() => confirming && approve(confirming)}>
              Approve sample
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
