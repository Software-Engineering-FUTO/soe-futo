"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import { useState } from "react";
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
import { SampleNote } from "@/components/site-blocks";
import { usePortal } from "@/components/portal-shell";
import {
  duesItems,
  formatNaira,
  type DuesItem,
  type DuesPaymentStatus,
} from "@/lib/modules-data";

const STATUS_LABELS: Record<DuesPaymentStatus, string> = {
  owed: "Owed — no payment submitted (sample)",
  pending: "Pending confirmation (sample)",
  confirmed: "Confirmed paid (sample)",
  rejected: "Rejected — see reason (sample)",
};

function statusBadgeVariant(
  status: DuesPaymentStatus,
): "default" | "secondary" | "outline" | "destructive" {
  if (status === "confirmed") return "default";
  if (status === "pending") return "secondary";
  if (status === "rejected") return "destructive";
  return "outline";
}

function confirmedPaid(item: DuesItem): number {
  return item.samplePayment.status === "confirmed"
    ? item.samplePayment.sampleAmountPaidNaira
    : 0;
}

function balanceFor(item: DuesItem): number {
  return item.amountNaira - confirmedPaid(item);
}

export default function DuesPage() {
  const { level } = usePortal();
  const [itemId, setItemId] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [referenceError, setReferenceError] = useState("");
  const [demoNotice, setDemoNotice] = useState<{
    itemName: string;
    reference: string;
  } | null>(null);

  const visibleItems = duesItems.filter((item) =>
    item.applicableLevels.includes(level),
  );
  const choosableItems = visibleItems.filter(
    (item) => item.samplePayment.status !== "confirmed",
  );
  const selectedItem =
    choosableItems.find((item) => item.id === itemId) ?? choosableItems[0];

  const totalForLevel = visibleItems.reduce(
    (sum, item) => sum + item.amountNaira,
    0,
  );
  const totalConfirmed = visibleItems.reduce(
    (sum, item) => sum + confirmedPaid(item),
    0,
  );
  const totalPending = visibleItems.reduce(
    (sum, item) =>
      sum +
      (item.samplePayment.status === "pending"
        ? item.samplePayment.sampleAmountPaidNaira
        : 0),
    0,
  );
  const totalBalance = visibleItems.reduce(
    (sum, item) => sum + balanceFor(item),
    0,
  );
  const confirmedItems = visibleItems.filter(
    (item) => item.samplePayment.status === "confirmed",
  );

  function handleCheckForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reference.trim().length < 4) {
      setReferenceError(
        "Enter the payment reference or teller number exactly as printed (demo typing only).",
      );
      setDemoNotice(null);
      return;
    }
    if (!selectedItem) {
      setReferenceError("Choose a dues item first.");
      setDemoNotice(null);
      return;
    }
    setReferenceError("");
    setDemoNotice({
      itemName: selectedItem.name,
      reference: reference.trim(),
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-12">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">Departmental dues</h1>
          <Badge variant="secondary" className="rounded-md">
            Demo only — nothing recorded
          </Badge>
        </div>
        <p className="text-base text-muted-foreground">
          Sample ASES / departmental dues for level {level}: what is owed,
          paid and still outstanding, using sample data only.
        </p>
        <SampleNote>
          Demo content shown with sample data. Submitting the form below
          records nothing.
        </SampleNote>
      </div>

      <p className="rounded-lg border border-border bg-secondary p-4 text-sm">
        <span className="font-medium">
          Departmental / ASES dues only — not university fees.
        </span>{" "}
        University and School fees do not appear here and stay with the
        university portal (FR-7). Students cannot mark themselves paid: a
        payment counts only when an admin or dues officer confirms a
        verifiable reference.
      </p>

      <section
        aria-labelledby="dues-summary-heading"
        className="flex flex-col gap-4"
      >
        <h2
          id="dues-summary-heading"
          className="font-display text-xl font-medium"
        >
          Your {level} summary (sample)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader>
              <CardDescription>Total dues for {level} (sample)</CardDescription>
              <CardTitle className="text-xl">{formatNaira(totalForLevel)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Confirmed paid (sample)</CardDescription>
              <CardTitle className="text-xl">{formatNaira(totalConfirmed)}</CardTitle>
              <CardDescription>Confirmed by a sample dues officer only.</CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Pending confirmation (sample)</CardDescription>
              <CardTitle className="text-xl">{formatNaira(totalPending)}</CardTitle>
              <CardDescription>
                Submitted in the sample, not yet confirmed — not counted as paid.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Balance (sample)</CardDescription>
              <CardTitle className="text-xl">{formatNaira(totalBalance)}</CardTitle>
              <CardDescription>
                Total minus confirmed paid. Pending and rejected amounts are
                still in this balance.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </section>

      <section aria-labelledby="your-dues-heading" className="flex flex-col gap-4">
        <h2 id="your-dues-heading" className="font-display text-xl font-medium">
          Dues items for {level}
        </h2>
        <Card>
          <CardContent className="pt-4">
            {visibleItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Sample: no dues items are listed for {level} yet.
              </p>
            ) : (
              <Table>
                <TableCaption>
                  Sample departmental dues for level {level}. University fees
                  are not shown here.
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item (sample)</TableHead>
                    <TableHead>Owed</TableHead>
                    <TableHead>Confirmed paid</TableHead>
                    <TableHead>Balance</TableHead>
                    <TableHead>Deadline (sample)</TableHead>
                    <TableHead>Status (sample)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="whitespace-normal">
                        <span className="font-medium">{item.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {item.category}
                        </span>
                      </TableCell>
                      <TableCell>{formatNaira(item.amountNaira)}</TableCell>
                      <TableCell>{formatNaira(confirmedPaid(item))}</TableCell>
                      <TableCell>{formatNaira(balanceFor(item))}</TableCell>
                      <TableCell>{item.deadline}</TableCell>
                      <TableCell>
                        <Badge
                          variant={statusBadgeVariant(item.samplePayment.status)}
                          className="h-fit rounded-md py-1"
                        >
                          {STATUS_LABELS[item.samplePayment.status]}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      <section
        aria-labelledby="payment-states-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2
            id="payment-states-heading"
            className="font-display text-xl font-medium"
          >
            Payment states (sample)
          </h2>
          <p className="text-sm text-muted-foreground">
            Pending, confirmed and rejected sample payments, with the reason
            and timestamp a dues officer would record (FR-7).
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {visibleItems.map((item) => (
            <Card key={item.id}>
              <CardHeader>
                <Badge
                  variant={statusBadgeVariant(item.samplePayment.status)}
                  className="w-fit rounded-md"
                >
                  {STATUS_LABELS[item.samplePayment.status]}
                </Badge>
                <CardTitle className="text-lg">{item.name}</CardTitle>
                <CardDescription>{item.paymentInstructions}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-1 text-sm">
                {item.samplePayment.status === "owed" && (
                  <p>
                    Owed: {formatNaira(item.amountNaira)} · Paid (confirmed):{" "}
                    {formatNaira(0)} · Balance: {formatNaira(balanceFor(item))}.
                    No sample reference has been submitted for this item.
                  </p>
                )}
                {item.samplePayment.status === "pending" && (
                  <>
                    <p>
                      Sample reference submitted:{" "}
                      <span className="font-mono">{item.samplePayment.sampleReference}</span>{" "}
                      on {item.samplePayment.sampleTimestamp} —{" "}
                      {formatNaira(item.samplePayment.sampleAmountPaidNaira)}{" "}
                      awaiting confirmation.
                    </p>
                    <p className="text-muted-foreground">
                      Pending is not paid. Only an admin / dues officer can
                      confirm it, after checking the reference.
                    </p>
                  </>
                )}
                {item.samplePayment.status === "confirmed" && (
                  <>
                    <p>
                      Confirmed: {formatNaira(item.samplePayment.sampleAmountPaidNaira)}{" "}
                      paid against {formatNaira(item.amountNaira)} owed ·
                      balance {formatNaira(balanceFor(item))}.
                    </p>
                    <p>
                      Sample reference:{" "}
                      <span className="font-mono">{item.samplePayment.sampleReference}</span>{" "}
                      · confirmed {item.samplePayment.sampleTimestamp} by a
                      sample dues officer.
                    </p>
                  </>
                )}
                {item.samplePayment.status === "rejected" && (
                  <>
                    <p>
                      Sample reference:{" "}
                      <span className="font-mono">{item.samplePayment.sampleReference}</span>{" "}
                      · submitted {formatNaira(item.samplePayment.sampleAmountPaidNaira)} on{" "}
                      {item.samplePayment.sampleTimestamp}.
                    </p>
                    <p>
                      <span className="font-medium">Reason (sample):</span>{" "}
                      {item.samplePayment.sampleReason}
                    </p>
                    <p className="text-muted-foreground">
                      Rejected amounts stay in your balance until a verifiable
                      reference is confirmed.
                    </p>
                  </>
                )}
                <p className="text-muted-foreground">
                  Deadline (sample): {item.deadline}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="receipt-heading" className="flex flex-col gap-4">
        <h2 id="receipt-heading" className="font-display text-xl font-medium">
          Receipt preview (sample)
        </h2>
        {confirmedItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sample: no confirmed payment for {level}, so there is no receipt
            to preview. Switch the portal level to 100L, 200L or 300L to see
            the confirmed sample receipt.
          </p>
        ) : (
          confirmedItems.map((item) => (
            <Card key={item.id} className="max-w-[640px] border-dashed">
              <CardHeader>
                <Badge variant="secondary" className="w-fit rounded-md">
                  Sample receipt preview — demo only, not a real receipt
                </Badge>
                <CardTitle className="text-lg">{item.name}</CardTitle>
                <CardDescription>
                  {item.category}. In the real system a printable receipt is
                  issued per confirmed payment (FR-7); this preview prints
                  and proves nothing.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Amount confirmed (sample)</dt>
                    <dd className="font-medium">
                      {formatNaira(item.samplePayment.sampleAmountPaidNaira)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Reference (sample)</dt>
                    <dd className="font-mono">{item.samplePayment.sampleReference}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Date confirmed (sample)</dt>
                    <dd>{item.samplePayment.sampleTimestamp}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Confirmed by (sample)</dt>
                    <dd>Sample dues officer</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Paid by (sample)</dt>
                    <dd>Sample student · {level}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Status (sample)</dt>
                    <dd>Confirmed paid</dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          ))
        )}
      </section>

      <section
        aria-labelledby="submit-reference-heading"
        className="flex flex-col gap-4"
      >
        <h2
          id="submit-reference-heading"
          className="font-display text-xl font-medium"
        >
          Submit a payment reference (demo form)
        </h2>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Reference form shell</CardTitle>
              <CardDescription>
                Checking this form records nothing. It does not create a
                pending payment and does not mark anything paid.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleCheckForm}
                noValidate
                className="flex flex-col gap-4"
              >
                <div className="flex flex-col gap-2">
                  <Label id="dues-item-label">Dues item (for {level})</Label>
                  <Select
                    value={selectedItem?.id ?? ""}
                    onValueChange={(value) => {
                      setItemId(value ?? "");
                      setDemoNotice(null);
                    }}
                    disabled={choosableItems.length === 0}
                    items={choosableItems.map((item) => ({
                      value: item.id,
                      label: `${item.name} — ${formatNaira(item.amountNaira)}`,
                    }))}
                  >
                    <SelectTrigger
                      aria-labelledby="dues-item-label"
                      className="h-10 w-full"
                    >
                      <SelectValue placeholder="Choose a dues item" />
                    </SelectTrigger>
                    <SelectContent>
                      {choosableItems.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name} — {formatNaira(item.amountNaira)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedItem && (
                    <p className="text-sm text-muted-foreground">
                      {selectedItem.paymentInstructions}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-reference">
                    Payment reference / teller number
                  </Label>
                  <Input
                    id="dues-reference"
                    value={reference}
                    onChange={(e) => {
                      setReference(e.target.value);
                      setReferenceError("");
                      setDemoNotice(null);
                    }}
                    placeholder="SAMPLE-TELLER-000"
                    autoComplete="off"
                    className="h-10"
                    aria-invalid={referenceError ? true : undefined}
                    aria-describedby={
                      referenceError
                        ? "dues-reference-error dues-reference-hint"
                        : "dues-reference-hint"
                    }
                  />
                  <p id="dues-reference-hint" className="text-sm text-muted-foreground">
                    Type it exactly as printed on the teller — leading zeros
                    matter in the real system. Demo typing only: this value
                    is kept only in this page while you stay here.
                  </p>
                  {referenceError && (
                    <p id="dues-reference-error" className="text-sm text-destructive">
                      {referenceError}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="dues-note">Note for the dues officer (optional)</Label>
                  <Textarea
                    id="dues-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Sample note, e.g. paid at the sample bank branch"
                    aria-describedby="dues-note-hint"
                  />
                  <p id="dues-note-hint" className="text-sm text-muted-foreground">
                    Optional in the real flow. Still demo-only here.
                  </p>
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
                    Evidence upload is disabled in this demo. In the real
                    system you would upload the teller/receipt evidence here,
                    or give a payment-provider reference instead.
                  </p>
                </div>

                <Button type="submit" className="h-10 w-fit">
                  Check demo form (records nothing)
                </Button>

                {demoNotice && (
                  <div
                    role="status"
                    className="flex flex-col gap-1 rounded-lg border border-border bg-secondary p-4 text-sm"
                  >
                    <p className="font-medium">Demo only — nothing was recorded.</p>
                    <p>
                      You typed reference{" "}
                      <span className="font-mono">{demoNotice.reference}</span>{" "}
                      for “{demoNotice.itemName}”. It was not sent to anyone,
                      is not pending, and does not count as paid. Leaving this
                      page loses it.
                    </p>
                    <p className="text-muted-foreground">
                      Real flow (FR-7): submit a verifiable reference, then an
                      admin / dues officer confirms, rejects with a reason, or
                      asks for corrections.
                    </p>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">How confirmation works (FR-7)</CardTitle>
              <CardDescription>
                Sample explanation of the real flow this shell previews.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal flex flex-col gap-2 pl-5 text-sm">
                <li>
                  Pay the published departmental/ASES account for the item and
                  deadline shown. University fees are a separate university
                  process.
                </li>
                <li>
                  Submit the bank reference/teller number, or a provider
                  reference, with evidence where required.
                </li>
                <li>
                  The payment stays <strong>pending</strong> until an admin /
                  dues officer checks it.
                </li>
                <li>
                  The officer either <strong>confirms</strong> it (balance
                  drops, printable receipt issued) or{" "}
                  <strong>rejects</strong> it with a reason and timestamp.
                </li>
                <li>
                  Students never mark themselves paid without a verifiable
                  reference.
                </li>
              </ol>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
