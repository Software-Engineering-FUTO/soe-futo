"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Departmental dues (Phase 7 / FR-7), live against
 * /api/portal/dues/*. Balance is owed minus CONFIRMED payments only.
 * When the API is unavailable (503, fail-closed until the database
 * driver is wired) this renders the clearly-labelled sample preview
 * instead — never empty or fabricated real data.
 */

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { DemoDues } from "@/components/demo-dues";
import { apiGet, apiPost, formatLagos } from "@/components/dues-voting-client";
import { usePortal } from "@/components/portal-shell";
import {
  formatKobo,
  parseNairaToKobo,
  type DuesPayment,
  type DuesReceipt,
  type DuesReconciliation,
  type DuesSummary,
} from "@/lib/dues-voting/types";

type LoadState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "live"; summary: DuesSummary };

const STATUS_LABELS: Record<string, string> = {
  owed: "Owed — no payment submitted",
  pending: "Pending confirmation",
  partially_paid: "Partially paid (confirmed)",
  paid: "Confirmed paid",
  rejected: "Rejected — see reason",
  confirmed: "Confirmed",
};

export function PortalDues() {
  const { viewer } = usePortal();
  const isOfficer = viewer.role === "admin" || viewer.role === "dues_officer";
  const isAdmin = viewer.role === "admin";
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [receipts, setReceipts] = useState<DuesReceipt[]>([]);
  const [pending, setPending] = useState<DuesPayment[]>([]);
  const [recon, setRecon] = useState<DuesReconciliation | null>(null);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  // Submit-payment form
  const [itemId, setItemId] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Officer reject reasons, keyed by payment id
  const [reasons, setReasons] = useState<Record<string, string>>({});

  // Admin create-item form
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newLevels, setNewLevels] = useState<string[]>(["200L"]);
  const [newDeadline, setNewDeadline] = useState("");
  const [newInstructions, setNewInstructions] = useState("");

  const load = useCallback(async () => {
    const summary = await apiGet(
      "/api/portal/dues/summary",
      (body) => body.summary as DuesSummary,
    );
    if (summary.kind === "unavailable") {
      setState({ kind: "unavailable" });
      return;
    }
    if (summary.kind === "error") {
      setState({ kind: "error", message: summary.message });
      return;
    }
    setState({ kind: "live", summary: summary.value });
    const mine = await apiGet(
      "/api/portal/dues/receipts/mine",
      (body) => body.receipts as DuesReceipt[],
    );
    if (mine.kind === "ok") setReceipts(mine.value);
    if (isOfficer) {
      const queue = await apiGet(
        "/api/portal/dues/payments/pending",
        (body) => body.payments as DuesPayment[],
      );
      if (queue.kind === "ok") setPending(queue.value);
      const reconciliation = await apiGet(
        "/api/portal/dues/reconciliation",
        (body) => body.reconciliation as DuesReconciliation,
      );
      if (reconciliation.kind === "ok") setRecon(reconciliation.value);
    }
  }, [isOfficer]);

  useEffect(() => {
    // Fetch on mount; state updates land in the async callback, and
    // the timer keeps the effect body itself free of setState.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading your dues…
      </p>
    );
  }
  if (state.kind === "unavailable") {
    return (
      <div className="flex flex-col gap-6">
        <p
          role="note"
          className="rounded-lg border border-border bg-secondary p-4 text-sm"
        >
          <span className="font-medium">Live dues are not available yet.</span>{" "}
          The dues service is fail-closed until the database is wired, so
          nothing below is your real balance. This is a labelled sample
          preview of how dues will work.
        </p>
        <DemoDues />
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <p role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">
        {state.message}
      </p>
    );
  }

  const { summary } = state;
  const payableItems = summary.items.filter(
    (entry) => entry.item.isActive && entry.balanceKobo > 0,
  );
  const selected =
    payableItems.find((entry) => entry.item.id === itemId) ?? payableItems[0];

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const amountKobo = parseNairaToKobo(amount);
    if (!amountKobo) {
      setNotice({ kind: "error", text: "Enter the amount you paid, in naira." });
      return;
    }
    if (reference.trim().length < 4) {
      setNotice({
        kind: "error",
        text: "Enter the payment reference or teller number exactly as printed.",
      });
      return;
    }
    setSubmitting(true);
    const result = await apiPost(
      "/api/portal/dues/payments/submit",
      {
        duesItemId: selected.item.id,
        amountKobo,
        reference: reference.trim(),
        note: note.trim(),
      },
      (body) => body.payment as DuesPayment,
    );
    setSubmitting(false);
    if (result.kind === "ok") {
      setNotice({
        kind: "success",
        text: "Reference submitted. It stays pending — and does not reduce your balance — until an admin or dues officer confirms it.",
      });
      setReference("");
      setNote("");
      setAmount("");
      void load();
    } else if (result.kind === "unavailable") {
      setState({ kind: "unavailable" });
    } else {
      setNotice({ kind: "error", text: result.message });
    }
  }

  async function decide(payment: DuesPayment, action: "confirm" | "reject") {
    const reason = (reasons[payment.id] ?? "").trim();
    if (action === "reject" && !reason) {
      setNotice({ kind: "error", text: "Give a rejection reason the student can act on." });
      return;
    }
    const result = await apiPost(
      `/api/portal/dues/payments/${action}`,
      action === "reject"
        ? { paymentId: payment.id, reason }
        : { paymentId: payment.id },
      (body) => body,
    );
    if (result.kind === "ok") {
      setNotice({
        kind: "success",
        text:
          action === "confirm"
            ? `Confirmed ${formatKobo(payment.amountKobo)} for ${payment.payerName}. Receipt issued.`
            : `Rejected the payment from ${payment.payerName} with your reason.`,
      });
      void load();
    } else if (result.kind === "error") {
      setNotice({ kind: "error", text: result.message });
    } else {
      setState({ kind: "unavailable" });
    }
  }

  async function handleCreateItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amountKobo = parseNairaToKobo(newAmount);
    if (!amountKobo || !newName.trim() || newLevels.length === 0 || !newDeadline) {
      setNotice({
        kind: "error",
        text: "Fill in the item name, amount, at least one level, and a deadline.",
      });
      return;
    }
    const result = await apiPost(
      "/api/portal/dues/items/create",
      {
        name: newName.trim(),
        amountKobo,
        applicableLevels: newLevels,
        deadline: new Date(newDeadline).toISOString(),
        paymentInstructions: newInstructions.trim(),
      },
      (body) => body.item,
    );
    if (result.kind === "ok") {
      setNotice({ kind: "success", text: `Dues item “${newName.trim()}” created.` });
      setNewName("");
      setNewAmount("");
      setNewInstructions("");
      void load();
    } else if (result.kind === "error") {
      setNotice({ kind: "error", text: result.message });
    } else {
      setState({ kind: "unavailable" });
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-10">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Departmental dues</h1>
        <p className="text-base text-muted-foreground">
          ASES / departmental dues for your level ({summary.level}). Your
          balance counts confirmed payments only.
        </p>
      </div>

      <p className="rounded-lg border border-border bg-secondary p-4 text-sm">
        <span className="font-medium">
          Departmental / ASES dues only — not university fees.
        </span>{" "}
        University and School fees stay with the university portal. You
        cannot mark yourself paid: a payment counts only when an admin or
        dues officer confirms a verifiable reference.
      </p>

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className="rounded-lg border border-border bg-secondary p-4 text-sm"
        >
          {notice.text}
        </p>
      )}

      <section aria-labelledby="dues-summary-heading" className="flex flex-col gap-4">
        <h2 id="dues-summary-heading" className="font-display text-xl font-medium">
          Your {summary.level} summary
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Total owed", summary.totalOwedKobo, "All active items for your level."],
            ["Confirmed paid", summary.totalConfirmedPaidKobo, "Confirmed by an admin / dues officer only."],
            ["Pending confirmation", summary.totalPendingKobo, "Submitted, not yet confirmed — not counted as paid."],
            ["Balance", summary.totalBalanceKobo, "Total minus confirmed paid."],
          ].map(([label, value, hint]) => (
            <Card key={label as string}>
              <CardHeader>
                <CardDescription>{label as string}</CardDescription>
                <CardTitle className="text-xl">{formatKobo(value as number)}</CardTitle>
                <CardDescription>{hint as string}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="your-dues-heading" className="flex flex-col gap-4">
        <h2 id="your-dues-heading" className="font-display text-xl font-medium">
          Dues items for {summary.level}
        </h2>
        <Card>
          <CardContent className="overflow-x-auto pt-4">
            {summary.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No dues items are listed for {summary.level} yet.
              </p>
            ) : (
              <Table>
                <TableCaption>
                  Departmental dues for {summary.level}. University fees are
                  not shown here.
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Owed</TableHead>
                    <TableHead>Confirmed paid</TableHead>
                    <TableHead>Balance</TableHead>
                    <TableHead>Deadline</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.items.map((entry) => (
                    <TableRow key={entry.item.id}>
                      <TableCell className="whitespace-normal">
                        <span className="font-medium">{entry.item.name}</span>
                        {!entry.item.isActive && (
                          <span className="block text-xs text-muted-foreground">
                            Archived — no new payments
                          </span>
                        )}
                        {entry.item.paymentInstructions && (
                          <span className="block text-xs text-muted-foreground">
                            {entry.item.paymentInstructions}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{formatKobo(entry.owedKobo)}</TableCell>
                      <TableCell>{formatKobo(entry.confirmedPaidKobo)}</TableCell>
                      <TableCell>{formatKobo(entry.balanceKobo)}</TableCell>
                      <TableCell>
                        {formatLagos(entry.item.deadline)}
                        {entry.overdue && (
                          <span className="block text-xs text-destructive">Overdue</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="h-fit rounded-md py-1">
                          {STATUS_LABELS[entry.status] ?? entry.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {summary.items.some((entry) => entry.payments.length > 0) && (
          <div className="grid gap-4 md:grid-cols-2">
            {summary.items.flatMap((entry) =>
              entry.payments.map((payment) => (
                <Card key={payment.id}>
                  <CardHeader>
                    <Badge variant="secondary" className="w-fit rounded-md">
                      {STATUS_LABELS[payment.status] ?? payment.status}
                    </Badge>
                    <CardTitle className="text-lg">{entry.item.name}</CardTitle>
                    <CardDescription>
                      {formatKobo(payment.amountKobo)} · reference{" "}
                      <span className="font-mono">{payment.reference}</span> ·
                      submitted {formatLagos(payment.submittedAt)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-1 text-sm">
                    {payment.status === "pending" && (
                      <p className="text-muted-foreground">
                        Pending is not paid. An admin / dues officer confirms
                        it after checking the reference.
                      </p>
                    )}
                    {payment.status === "rejected" && (
                      <p>
                        <span className="font-medium">Reason:</span>{" "}
                        {payment.rejectionReason}
                        {payment.decidedAt &&
                          ` (${formatLagos(payment.decidedAt)})`}
                      </p>
                    )}
                    {payment.hasEvidence && (
                      <p className="text-muted-foreground">Evidence attached.</p>
                    )}
                  </CardContent>
                </Card>
              )),
            )}
          </div>
        )}
      </section>

      {receipts.length > 0 && (
        <section aria-labelledby="receipts-heading" className="flex flex-col gap-4">
          <h2 id="receipts-heading" className="font-display text-xl font-medium">
            Your receipts
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {receipts.map((receipt) => (
              <Card key={receipt.id} className="border-dashed">
                <CardHeader>
                  <CardTitle className="text-lg">{receipt.itemName}</CardTitle>
                  <CardDescription>
                    Receipt {receipt.receiptNumber} · issued{" "}
                    {formatLagos(receipt.issuedAt)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <dl className="grid gap-2 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Amount confirmed</dt>
                      <dd className="font-medium">{formatKobo(receipt.amountKobo)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Reference</dt>
                      <dd className="font-mono">{receipt.reference}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Paid by</dt>
                      <dd>
                        {receipt.payerName}
                        {receipt.payerLevel ? ` · ${receipt.payerLevel}` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Confirmed by</dt>
                      <dd>{receipt.confirmedByName ?? "Admin / dues officer"}</dd>
                    </div>
                  </dl>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-fit print:hidden"
                    onClick={() => window.print()}
                  >
                    Print receipt
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="submit-heading" className="flex flex-col gap-4">
        <h2 id="submit-heading" className="font-display text-xl font-medium">
          Submit a payment reference
        </h2>
        {payableItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing outstanding for your level right now.
          </p>
        ) : (
          <Card className="max-w-[720px]">
            <CardContent className="pt-4">
              <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label id="dues-item-label">Dues item</Label>
                  <Select
                    value={selected?.item.id ?? ""}
                    onValueChange={(value) => setItemId(value ?? "")}
                    items={payableItems.map((entry) => ({
                      value: entry.item.id,
                      label: `${entry.item.name} — balance ${formatKobo(entry.balanceKobo)}`,
                    }))}
                  >
                    <SelectTrigger aria-labelledby="dues-item-label" className="h-10 w-full">
                      <SelectValue placeholder="Choose a dues item" />
                    </SelectTrigger>
                    <SelectContent>
                      {payableItems.map((entry) => (
                        <SelectItem key={entry.item.id} value={entry.item.id}>
                          {entry.item.name} — balance {formatKobo(entry.balanceKobo)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selected?.item.paymentInstructions && (
                    <p className="text-sm text-muted-foreground">
                      {selected.item.paymentInstructions}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-amount">Amount paid (₦)</Label>
                  <Input
                    id="dues-amount"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="5000"
                    className="h-10"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-reference">
                    Payment reference / teller number
                  </Label>
                  <Input
                    id="dues-reference"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    autoComplete="off"
                    className="h-10"
                    aria-describedby="dues-reference-hint"
                  />
                  <p id="dues-reference-hint" className="text-sm text-muted-foreground">
                    Type it exactly as printed — leading zeros matter. The
                    payment stays pending until an officer verifies it.
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-note">Note for the dues officer (optional)</Label>
                  <Textarea
                    id="dues-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-evidence">Evidence of payment</Label>
                  <Input
                    id="dues-evidence"
                    type="file"
                    disabled
                    aria-describedby="dues-evidence-hint"
                    className="h-10"
                  />
                  <p id="dues-evidence-hint" className="text-sm text-muted-foreground">
                    Evidence upload opens when private file storage is wired.
                    For now the verifiable reference above is what the officer
                    checks; keep your teller/receipt safe.
                  </p>
                </div>
                <Button type="submit" className="h-10 w-fit" disabled={submitting}>
                  {submitting ? "Submitting…" : "Submit reference for confirmation"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </section>

      {isOfficer && (
        <section aria-labelledby="officer-heading" className="flex flex-col gap-4">
          <h2 id="officer-heading" className="font-display text-xl font-medium">
            Dues officer queue
          </h2>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No payments are waiting for confirmation.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {pending.map((payment) => (
                <Card key={payment.id}>
                  <CardHeader>
                    <CardTitle className="text-lg">{payment.itemName}</CardTitle>
                    <CardDescription>
                      {payment.payerName}
                      {payment.payerLevel ? ` · ${payment.payerLevel}` : ""} ·{" "}
                      {formatKobo(payment.amountKobo)} · reference{" "}
                      <span className="font-mono">{payment.reference}</span> ·
                      submitted {formatLagos(payment.submittedAt)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    {payment.note && <p className="text-sm">{payment.note}</p>}
                    <div className="flex flex-col gap-2">
                      <Label htmlFor={`reject-${payment.id}`}>
                        Rejection reason (required to reject)
                      </Label>
                      <Input
                        id={`reject-${payment.id}`}
                        value={reasons[payment.id] ?? ""}
                        onChange={(e) =>
                          setReasons((prev) => ({ ...prev, [payment.id]: e.target.value }))
                        }
                        className="h-10"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        className="h-10"
                        onClick={() => void decide(payment, "confirm")}
                      >
                        Confirm payment
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10"
                        onClick={() => void decide(payment, "reject")}
                      >
                        Reject with reason
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      You cannot confirm or reject your own payment.
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {recon && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Reconciliation</CardTitle>
                <CardDescription>
                  Per-level totals and outstanding balances. Generated{" "}
                  {formatLagos(recon.generatedAt)}.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 overflow-x-auto">
                <Table>
                  <TableCaption>Per-level dues totals (confirmed only).</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Level</TableHead>
                      <TableHead>Students</TableHead>
                      <TableHead>Owed</TableHead>
                      <TableHead>Confirmed</TableHead>
                      <TableHead>Pending</TableHead>
                      <TableHead>Outstanding</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recon.levels.map((level) => (
                      <TableRow key={level.level}>
                        <TableCell>{level.level}</TableCell>
                        <TableCell>{level.students}</TableCell>
                        <TableCell>{formatKobo(level.owedKobo)}</TableCell>
                        <TableCell>{formatKobo(level.confirmedPaidKobo)}</TableCell>
                        <TableCell>{formatKobo(level.pendingKobo)}</TableCell>
                        <TableCell>{formatKobo(level.outstandingKobo)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="text-sm text-muted-foreground">
                  {recon.outstanding.length} outstanding balance
                  {recon.outstanding.length === 1 ? "" : "s"} across all levels.
                </p>
                <a
                  href="/api/portal/dues/reconciliation/export"
                  className="w-fit text-sm font-medium underline underline-offset-4"
                >
                  Download reconciliation CSV
                </a>
              </CardContent>
            </Card>
          )}
        </section>
      )}

      {isAdmin && (
        <section aria-labelledby="create-item-heading" className="flex flex-col gap-4">
          <h2 id="create-item-heading" className="font-display text-xl font-medium">
            Create a dues item (admin)
          </h2>
          <Card className="max-w-[720px]">
            <CardContent className="pt-4">
              <form onSubmit={handleCreateItem} noValidate className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="new-item-name">Name</Label>
                  <Input
                    id="new-item-name"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="ASES dues 2026/2027 Harmattan"
                    className="h-10"
                  />
                  <p className="text-sm text-muted-foreground">
                    Departmental / ASES dues only — never university or School fees.
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="new-item-amount">Amount (₦)</Label>
                  <Input
                    id="new-item-amount"
                    inputMode="decimal"
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    placeholder="5000"
                    className="h-10"
                  />
                </div>
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-sm font-medium">Applicable levels</legend>
                  <div className="flex flex-wrap gap-3">
                    {["100L", "200L", "300L", "400L", "500L"].map((level) => (
                      <label key={level} className="flex min-h-11 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={newLevels.includes(level)}
                          onChange={(e) =>
                            setNewLevels((prev) =>
                              e.target.checked
                                ? [...prev, level]
                                : prev.filter((l) => l !== level),
                            )
                          }
                          className="size-4 accent-primary"
                        />
                        {level}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="new-item-deadline">Deadline</Label>
                  <Input
                    id="new-item-deadline"
                    type="datetime-local"
                    value={newDeadline}
                    onChange={(e) => setNewDeadline(e.target.value)}
                    className="h-10"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="new-item-instructions">Payment instructions</Label>
                  <Textarea
                    id="new-item-instructions"
                    value={newInstructions}
                    onChange={(e) => setNewInstructions(e.target.value)}
                    placeholder="Pay the published ASES account, then submit the reference here."
                  />
                </div>
                <Button type="submit" className="h-10 w-fit">
                  Create dues item
                </Button>
              </form>
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  );
}
