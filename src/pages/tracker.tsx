// Offline trackers: upload the supervisor's Excel trackers, see them next to the app.
// Two separate trackers: the invoice tracker (all / outstanding invoices and payment analysis, USD and NGN)
// and the WCC tracker (outstanding WCCs, per location or lump sum).
// Invoice numbers on the invoice tracker update the app (sent date, due date, payments).
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import {
  apiErrorMessage,
  trackerScheduleUrl,
  useImportTracker,
  useTrackerSchedule,
  usePreviewTracker,
  useTrackerRows,
  type TrackerKind,
  type TrackerPreview,
  type TrackerRowView,
  type TrackerType,
} from "@/api-client";
import { ReportsPanel } from "@/components/reports-panel";
import { errorDialog } from "@/components/feedback";
import { ClientMultiPicker } from "@/components/client-multi-picker";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";

const KIND_ORDER: TrackerKind[] = ["OUT_INV", "PAID", "BH_OUT", "BH_PAID", "BH_ALL", "SENT_INV", "OUT_WCC", "SENT_WCC"];

const fmt = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
};

// the tracker columns worth showing for each sheet kind: [field, header]
const COLUMNS: Record<TrackerKind, [string, string][]> = {
  OUT_INV: [["invoicedNgn", "Invoiced NGN"], ["invoicedUsd", "Invoiced USD"], ["submittedDate", "Submitted"], ["expectedDate", "Expected payment"], ["days", "Days"]],
  SENT_INV: [["valueNgn", "Value NGN"], ["valueUsd", "Value USD"]],
  OUT_WCC: [["valueNgn", "Value NGN"], ["valueUsd", "Value USD"], ["submittedDate", "Submitted"]],
  SENT_WCC: [["valueNgn", "Value NGN"], ["valueUsd", "Value USD"], ["pfiNumber", "PFI number"], ["submittedDate", "WCC submitted"], ["poReceivedDate", "PO received"], ["days", "Days"]],
  PAID: [["invoicedNgn", "Invoiced NGN"], ["invoicedUsd", "Invoiced USD"], ["netNgn", "Receivable NGN"], ["netUsd", "Receivable USD"], ["submittedDate", "Submitted"], ["status", "Status"], ["paymentAdvice", "Payment advice"], ["paymentDate", "Paid on"]],
  BH_OUT: [["gross", "Gross"], ["net", "Net receivable"], ["submittedDate", "Submitted"], ["expectedDate", "Expected payment"], ["paymentDate", "Paid on"], ["bank", "Bank"], ["remark", "Remark"]],
  BH_PAID: [["gross", "Gross"], ["wht", "WHT"], ["net", "Net receivable"], ["paymentDate", "Paid on"], ["bank", "Bank"], ["paymentRef", "Reference"]],
  BH_ALL: [["invoiceAmount", "Amount"], ["gross", "Gross"], ["submittedDate", "Submitted"], ["remark", "Remark"]],
};

/** Where the offline tracker and the app disagree. */
function mismatch(r: TrackerRowView): string | null {
  if (!r.invoiceNumbers) return null;
  if (r.app.length === 0) return "Not in the app";
  const paidSheet = r.kind === "PAID" || r.kind === "BH_PAID" || (r.kind === "BH_OUT" && !!r.data.paymentDate);
  if (paidSheet && r.app.some((a) => !a.paid)) return "Paid on tracker, not in app";
  if (!paidSheet && (r.kind === "OUT_INV" || r.kind === "BH_OUT") && r.app.some((a) => a.paid)) return "Paid in app, outstanding on tracker";
  return null;
}

function AppCell({ r }: { r: TrackerRowView }) {
  if (!r.invoiceNumbers) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {r.app.map((a) => (
        <Link
          key={`${a.documentType}:${a.id}`}
          href={a.documentType === "INVOICE" ? `/invoices/${a.id}` : a.documentType === "LOCATION_INVOICE" ? `/location-invoices/${a.id}` : `/debit-notes/${a.id}`}
        >
          <Badge variant="outline" className={a.paid ? "border-green-300 text-green-700" : a.sent ? "border-sky-300 text-sky-700" : ""}>
            {a.paid ? "Paid" : a.sent ? "Sent" : "Not sent"}
          </Badge>
        </Link>
      ))}
    </div>
  );
}

const TYPE_KEY = "tracker.type";
const TYPE_TEXT: Record<TrackerType, { tab: string; upload: string; schedule: string }> = {
  INVOICES: { tab: "Invoice tracker", upload: "Upload invoice tracker", schedule: "Download invoice schedule" },
  WCC: { tab: "WCC tracker", upload: "Upload WCC tracker", schedule: "Download WCC schedule" },
};
function loadType(): TrackerType {
  try {
    return localStorage.getItem(TYPE_KEY) === "WCC" ? "WCC" : "INVOICES";
  } catch {
    return "INVOICES";
  }
}

const PICK_KEY = "tracker.clientIds";
function loadPick(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "number") : [];
  } catch {
    return [];
  }
}

export default function TrackerPage() {
  const [clientIds, setClientIds] = useState<number[]>(loadPick);
  useEffect(() => {
    try {
      localStorage.setItem(PICK_KEY, JSON.stringify(clientIds));
    } catch {
      /* storage off: the pick just isn't remembered */
    }
  }, [clientIds]);
  const [trackerType, setTrackerType] = useState<TrackerType>(loadType);
  useEffect(() => {
    try {
      localStorage.setItem(TYPE_KEY, trackerType);
    } catch {
      /* storage off */
    }
  }, [trackerType]);
  const isWcc = trackerType === "WCC";
  const { data, isLoading } = useTrackerRows(clientIds, trackerType);
  const schedule = useTrackerSchedule(clientIds, trackerType);
  const preview = usePreviewTracker();
  const doImport = useImportTracker();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [addMissing, setAddMissing] = useState(true);
  const [plan, setPlan] = useState<TrackerPreview | null>(null);
  const [kind, setKind] = useState<TrackerKind>("OUT_INV");
  const [customer, setCustomer] = useState("ALL");
  const [q, setQ] = useState("");
  const [onlyMismatch, setOnlyMismatch] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    (data?.rows ?? []).forEach((r) => (c[r.kind] = (c[r.kind] ?? 0) + 1));
    return c;
  }, [data]);
  const kinds = KIND_ORDER.filter((k) => counts[k]);
  const rows = (data?.rows ?? []).filter((r) => {
    if (r.kind !== kind) return false;
    if (customer !== "ALL" && r.customer !== customer) return false;
    if (onlyMismatch && !mismatch(r)) return false;
    const t = q.trim().toLowerCase();
    return !t || [r.customer, r.month, r.serviceType, r.rig, r.invoiceNumbers, ...Object.values(r.data ?? {})]
      .some((v) => String(v ?? "").toLowerCase().includes(t));
  });

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    try {
      setPlan(await preview.mutateAsync({ file: f, clientIds, addMissing: !isWcc && addMissing, trackerType }));
    } catch (err) {
      errorDialog({ title: "Could not read the tracker", message: apiErrorMessage(err) });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const runImport = async () => {
    if (!file) return;
    try {
      const c = await doImport.mutateAsync({ file, clientIds, addMissing: !isWcc && addMissing, trackerType });
      setPlan(null);
      toast({
        title: `${TYPE_TEXT[trackerType].tab} uploaded: ${c.rows} rows`,
        description: isWcc ? undefined : `${c.added ? `${c.added} invoices added to the app. ` : ""}${c.sentDates} sent dates, ${c.dueDates} due dates, ${c.payments} payments added.${c.unpaid ? ` ${c.unpaid} marked unpaid (outstanding on the tracker, no payment advice).` : ""} ${c.notFound} invoice numbers not in the app.${c.otherClient ? ` ${c.otherClient} belong to another client and were skipped.` : ""}`,
      });
    } catch (err) {
      errorDialog({ title: "Tracker not uploaded", message: apiErrorMessage(err) });
    }
  };

  const shownKind = kinds.includes(kind) ? kind : kinds[0];
  const cols = shownKind ? COLUMNS[shownKind] : [];

  return (
    <div className="space-y-6">
      <ReportsPanel />
      <div className="flex flex-wrap items-start justify-between gap-3 border-t pt-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Offline <span className="font-accent text-primary">trackers</span></h1>
          <p className="text-sm text-muted-foreground">
            {!clientIds.length
              ? "Pick who the tracker is for, then upload it."
              : data?.lastImport
                ? `Last upload: ${data.lastImport.filename}, ${new Date(data.lastImport.at).toLocaleString()}`
                : `No ${TYPE_TEXT[trackerType].tab.toLowerCase()} uploaded for this client yet.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ClientMultiPicker value={clientIds} onChange={setClientIds} placeholder="Tracker for (client)" />
          {!isWcc && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={addMissing} onCheckedChange={(v) => setAddMissing(v === true)} />
              Add invoices the app doesn't have
            </label>
          )}
          <input ref={fileRef} type="file" accept=".xlsx,.xlsm" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
          <Button
            onClick={() =>
              clientIds.length
                ? fileRef.current?.click()
                : errorDialog({ title: "Pick the client first", message: "Choose who this tracker is for, then upload it." })
            }
            disabled={preview.isPending}
          >
            {preview.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {TYPE_TEXT[trackerType].upload}
          </Button>
        </div>
      </div>

      <Tabs value={trackerType} onValueChange={(v) => { setTrackerType(v as TrackerType); setPlan(null); }}>
        <TabsList>
          <TabsTrigger value="INVOICES">{TYPE_TEXT.INVOICES.tab}</TabsTrigger>
          <TabsTrigger value="WCC">{TYPE_TEXT.WCC.tab}</TabsTrigger>
        </TabsList>
      </Tabs>

      {clientIds.length > 0 && (
        <div className="rounded-2xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">{isWcc ? "WCC schedule" : "Invoice schedule"}</p>
              <p className="text-xs text-muted-foreground">
                {isWcc
                  ? "Outstanding WCCs from the last WCC tracker, brought up to date from the app: one sheet per location, or one lump sum, like the tracker. App rows are green."
                  : "The last invoice tracker, brought up to date from the app, with separate USD and NGN sheets. App rows are green."}
              </p>
            </div>
            <Button asChild disabled={!schedule.data}>
              <a href={trackerScheduleUrl(clientIds, trackerType)}><Download className="mr-2 h-4 w-4" />{TYPE_TEXT[trackerType].schedule}</a>
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {schedule.isLoading && <Skeleton className="col-span-full h-14" />}
            {schedule.data?.sheets.map((sh) => (
              <div key={sh.label} className="rounded-xl bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">{sh.label}</p>
                <p className="text-lg font-semibold">{sh.rows}</p>
                <p className="text-[11px] text-muted-foreground">{sh.fromApp} from the app</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : kinds.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
          <FileSpreadsheet className="mx-auto mb-2 h-8 w-8" />
          No {TYPE_TEXT[trackerType].tab.toLowerCase()} uploaded yet.
        </div>
      ) : (
        <>
          <Tabs value={shownKind} onValueChange={(v) => setKind(v as TrackerKind)}>
            <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
              <TabsList className="w-max">
                {kinds.map((k) => (
                  <TabsTrigger key={k} value={k}>{data?.kinds[k]} ({counts[k]})</TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <div className="flex flex-wrap items-center gap-3">
            <Input className="max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search anything" />
            <Select value={customer} onValueChange={setCustomer}>
              <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All customers</SelectItem>
                {data?.customers.filter(Boolean).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button variant={onlyMismatch ? "default" : "outline"} size="sm" onClick={() => setOnlyMismatch(!onlyMismatch)}>
              <AlertTriangle className="mr-2 h-4 w-4" /> Only differences
            </Button>
            <span className="text-sm text-muted-foreground">{rows.length} rows</span>
          </div>
          <div className="bg-card border rounded-2xl overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Month</TableHead>
                  <TableHead>Service / Rig</TableHead>
                  <TableHead>Invoice no.</TableHead>
                  {cols.map(([, h]) => <TableHead key={h} className="whitespace-nowrap">{h}</TableHead>)}
                  <TableHead>In the app</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <TableRow><TableCell colSpan={cols.length + 5} className="text-center text-muted-foreground py-8">Nothing here.</TableCell></TableRow>
                )}
                {rows.map((r) => {
                  const diff = mismatch(r);
                  return (
                    <TableRow key={r.id} className={diff ? "bg-amber-50/60 dark:bg-amber-500/10" : ""}>
                      <TableCell className="font-medium whitespace-nowrap">{r.customer}</TableCell>
                      <TableCell className="whitespace-nowrap">{r.month || "—"}</TableCell>
                      <TableCell className="max-w-[220px] truncate" title={[r.serviceType, r.rig].filter(Boolean).join(" · ")}>
                        {[r.serviceType, r.rig].filter(Boolean).join(" · ") || "—"}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{r.invoiceNumbers || "—"}</TableCell>
                      {cols.map(([f]) => (
                        <TableCell key={f} className={`whitespace-nowrap text-sm ${typeof r.data[f] === "number" ? "text-right font-mono" : ""}`}>
                          {fmt(r.data[f])}
                        </TableCell>
                      ))}
                      <TableCell>
                        <AppCell r={r} />
                        {diff && <div className="mt-1 text-[11px] text-amber-700">{diff}</div>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <Dialog open={!!plan} onOpenChange={(o) => !o && !doImport.isPending && setPlan(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Upload {file?.name}?</DialogTitle>
            <DialogDescription>
              {isWcc
                ? "The earlier WCC tracker for the same client is replaced. The invoice tracker is not touched."
                : "The earlier invoice tracker for the same client is replaced (the WCC tracker is not touched). The app fills in missing dates, adds a payment where none is recorded, and marks unpaid any invoice that is outstanding on the tracker but paid in the app without a payment advice."}
            </DialogDescription>
          </DialogHeader>
          {plan && (
            <div className="space-y-4 text-sm">
              <div>
                <p className="font-medium">Sheets found</p>
                {plan.sheets.map((s) => (
                  <div key={s.sheet} className="flex justify-between">
                    <span>{s.sheet}</span>
                    <span className="text-muted-foreground">{s.label} · {s.rows} rows</span>
                  </div>
                ))}
              </div>
              {!!plan.skipped?.length && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                  Not uploaded here (they belong to the {isWcc ? "invoice" : "WCC"} tracker): {plan.skipped.join(", ")}.
                  Upload them on the {isWcc ? "Invoice tracker" : "WCC tracker"} tab.
                </div>
              )}
              {!!plan.unpaid && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30">
                  {plan.unpaid} invoice{plan.unpaid === 1 ? " is" : "s are"} paid in the app but outstanding on the tracker, with no
                  payment advice. They will be marked unpaid and their payment records removed (listed under changes below).
                </div>
              )}
              {!!plan.keptPaid?.length && (
                <div>
                  <p className="font-medium">{plan.keptPaid.length} left as paid</p>
                  <p className="text-xs text-muted-foreground">Outstanding on the tracker, but the app has a payment advice or a bank receipt for them.</p>
                  <ul className="max-h-32 overflow-y-auto list-disc pl-5 text-muted-foreground">
                    {plan.keptPaid.slice(0, 100).map((n) => <li key={n}>{n}</li>)}
                  </ul>
                </div>
              )}
              {plan.added > 0 && (
                <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-green-800 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/30">
                  {plan.added} invoice{plan.added === 1 ? "" : "s"} on the tracker will be added to the app. They are marked
                  "From tracker" and use the amounts on the tracker (one line, no line-item detail).
                </div>
              )}
              <div>
                <p className="font-medium">{plan.changes} change{plan.changes === 1 ? "" : "s"} to the app</p>
                <ul className="max-h-48 overflow-y-auto list-disc pl-5 text-muted-foreground">
                  {plan.items.flatMap((i) => i.changes).slice(0, 200).map((c, n) => <li key={n}>{c}</li>)}
                </ul>
              </div>
              {plan.notFound.length > 0 && (
                <div>
                  <p className="font-medium text-amber-700">{plan.notFound.length} invoice number(s) skipped</p>
                  <p className="text-xs text-muted-foreground">They are kept on the tracker page but change nothing.</p>
                  <ul className="max-h-32 overflow-y-auto list-disc pl-5 text-muted-foreground">
                    {plan.notFound.slice(0, 100).map((n) => <li key={n}>{n}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPlan(null)} disabled={doImport.isPending}>Cancel</Button>
            <Button onClick={runImport} disabled={doImport.isPending}>
              {doImport.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
