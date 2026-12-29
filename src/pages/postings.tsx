// Postings & Payments: what still needs posting to SAP (and the SAP upload
// files for it), what SAP has posted, and what is still unpaid.
import { confirmDialog } from "@/components/feedback";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Download, FileSpreadsheet, Upload, CheckCircle2, AlertTriangle, Loader2, Send, ShieldCheck, SearchCheck } from "lucide-react";
import {
  apiErrorMessage,
  sapBatchDownloadUrl,
  trackingExportUrl,
  useGenerateSapBatch,
  useImportSapResults,
  useCheckInSap,
  type SapCheckResult,
  useListClients,
  useMarkPosted,
  usePendingPayments,
  usePendingPostings,
  useSapBatches,
  useSapPreview,
  useSapConnection,
  useSendToSap,
  type SapDirectResult,
  type PendingPostingRow,
  type PostingStatus,
  type SapImportResult,
  type SapPreview,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SapCheckBadge } from "@/components/sap-check-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rowKey = (r: { documentType: string; id: number }) => `${r.documentType}:${r.id}`;
const docHref = (r: { documentType: string; id: number }) =>
  r.documentType === "INVOICE"
    ? `/invoices/${r.id}`
    : r.documentType === "LOCATION_INVOICE"
      ? `/location-invoices/${r.id}`
      : `/debit-notes/${r.id}`;
const todayIso = () => new Date().toISOString().slice(0, 10);

function Filters({
  clientId,
  setClientId,
  currency,
  setCurrency,
  children,
}: {
  clientId: string;
  setClientId: (v: string) => void;
  currency: string;
  setCurrency: (v: string) => void;
  children?: ReactNode;
}) {
  const { data } = useListClients();
  const clients = Array.isArray(data) ? data : [];
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label className="text-xs">Client</Label>
        <Select value={clientId} onValueChange={setClientId}>
          <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all-clients">All clients</SelectItem>
            {clients.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>{c.code} — {c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Currency</Label>
        <Select value={currency} onValueChange={setCurrency}>
          <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="NGN">NGN</SelectItem>
            <SelectItem value="USD">USD</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {children}
    </div>
  );
}

function Totals({ totals, label }: { totals?: Record<string, { count: number; amount: number }>; label: string }) {
  if (!totals) return null;
  return (
    <div className="flex flex-wrap gap-3">
      {Object.entries(totals).map(([cur, t]) => (
        <Card key={cur} className="min-w-[200px]">
          <CardContent className="py-3">
            <p className="text-xs text-muted-foreground">{label} · {cur}</p>
            <p className="text-lg font-semibold">{cur} {money(t.amount)}</p>
            <p className="text-xs text-muted-foreground">{t.count} document{t.count === 1 ? "" : "s"}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ── Pending postings ─────────────────────────────────────────────────────
function PendingPostings() {
  const { toast } = useToast();
  const [clientId, setClientId] = useState("all-clients");
  const [currency, setCurrency] = useState("all");
  const [status, setStatus] = useState<"all" | PostingStatus>("PENDING");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // "" = automatic: invoice date, or the last day of the invoice's month if that month is over
  const [postingDate, setPostingDate] = useState("");
  const [preview, setPreview] = useState<SapPreview | null>(null);
  // bulk posting: each invoice's own date ("DOC:id" -> yyyy-mm-dd), pre-filled by the period rule
  const [dates, setDates] = useState<Record<string, string>>({});
  const fileKey = (f: { documentType: string; documentId: number }) => `${f.documentType}:${f.documentId}`;
  const startDates = (plan: SapPreview) => {
    const next: Record<string, string> = {};
    for (const f of plan.files) next[fileKey(f)] = postingDate || f.suggestedDate || f.salesOrder?.postingDate || "";
    setDates(next);
  };
  const [soNumbers, setSoNumbers] = useState<Record<string, string>>({});
  const [markOpen, setMarkOpen] = useState(false);
  // "Already in SAP?": ask SAP directly, by invoice number (external reference)
  const checkInSap = useCheckInSap();
  const [lookupResults, setLookupResults] = useState<SapCheckResult[] | null>(null);

  const filters = {
    clientId: clientId === "all-clients" ? null : Number(clientId),
    currency: currency === "all" ? null : currency,
    status: status === "all" ? null : status,
  };
  const { data, isLoading } = usePendingPostings(filters);
  const rows = data?.rows ?? [];
  const previewMut = useSapPreview();
  const generate = useGenerateSapBatch();
  const markPosted = useMarkPosted();
  const { data: sapConn } = useSapConnection();
  const sendToSap = useSendToSap();
  const [sendDone, setSendDone] = useState(0);
  const [sendResults, setSendResults] = useState<SapDirectResult[] | null>(null);
  // Send to SAP: confirm screen with each line's amount, check in SAP, then send
  const [confirm, setConfirm] = useState<SapPreview | null>(null);
  const [attachPdf, setAttachPdf] = useState(true);
  const [checkResults, setCheckResults] = useState<Record<string, SapDirectResult>>({});
  const [diagnosis, setDiagnosis] = useState<{ label: string; status: string; message?: string }[] | null>(null);

  // Find the cause: check the first invoice again with one part at a time (SAP saves nothing)
  const runDiagnose = async () => {
    const item = confirmItems()[0];
    if (!item) return;
    const none = { shipFrom: false, price: false, attach: false };
    const all = { shipFrom: true, price: true, attach: true };
    const steps: [string, typeof none][] = [
      ["Basic order (no ship-from, prices or PDF)", none],
      ["+ ship-from", { ...none, shipFrom: true }],
      ["+ prices", { ...none, price: true }],
      ["+ PDF attachment", { ...none, attach: true }],
      ["Everything together", all],
      ["Everything except ship-from", { ...all, shipFrom: false }],
      ["Everything except prices", { ...all, price: false }],
      ["Everything except PDF", { ...all, attach: false }],
    ];
    const out: { label: string; status: string; message?: string }[] = [];
    setDiagnosis([]);
    for (const [label, parts] of steps) {
      try {
        const [r] = await sendToSap.mutateAsync({ items: [item], postingDate: postingDate || null, check: true, attachPdf: true, parts });
        out.push({ label, status: r?.status ?? "?", message: r?.message });
      } catch (err) {
        out.push({ label, status: "FAILED", message: apiErrorMessage(err) });
      }
      setDiagnosis([...out]);
    }
  };

  const openConfirm = async () => {
    try {
      const plan = await previewMut.mutateAsync({ items: refs, postingDate: postingDate || null });
      startDates(plan);
      setCheckResults({});
      setDiagnosis(null);
      setConfirm(plan);
    } catch (err) {
      toast({ title: "Could not prepare", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  // one invoice: the usual date handling; several (bulk): each invoice's own date
  const isBulk = (confirm?.files.length ?? 0) > 1;
  const confirmItems = () =>
    (confirm?.files ?? [])
      .filter((f) => f.problems.length === 0)
      .map((f) => ({
        documentType: f.documentType,
        id: f.documentId,
        ...(isBulk && dates[fileKey(f)] ? { postingDate: dates[fileKey(f)] } : {}),
      }));

  const runCheck = async () => {
    const items = confirmItems();
    setSendDone(0);
    try {
      setCheckResults({});
      const res = await sendToSap.mutateAsync({
        items, postingDate: postingDate || null, check: true, attachPdf, onProgress: setSendDone,
        onResult: (r) => setCheckResults((c) => ({ ...c, [`${r.documentType}:${r.documentId}`]: r })),
      });
      const ok = res.filter((r) => r.status === "OK").length;
      toast({ title: `SAP check: ${ok} of ${res.length} OK`, description: "Nothing was saved in SAP." });
    } catch (err) {
      toast({ title: "Check failed", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const runSendToSap = async () => {
    const items = confirmItems();
    if (!items.length) return;
    if (!(await confirmDialog({
      title: `Create ${items.length} sales order${items.length === 1 ? "" : "s"} in SAP now?`,
      description: "They are sent one at a time. Invoices already in SAP are skipped.",
      confirmText: "Send to SAP",
    }))) return;
    setSendDone(0);
    try {
      setCheckResults({});
      const res = await sendToSap.mutateAsync({
        items, postingDate: postingDate || null, attachPdf, onProgress: setSendDone,
        onResult: (r) => setCheckResults((c) => ({ ...c, [`${r.documentType}:${r.documentId}`]: r })),
      });
      setSendResults(res);
      setConfirm(null);
      setSelected(new Set());
      const ok = res.filter((r) => r.status === "POSTED").length;
      toast({ title: `${ok} of ${res.length} created in SAP` });
    } catch (err) {
      toast({ title: "Not sent", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const chosen = useMemo(() => rows.filter((r) => selected.has(rowKey(r))), [rows, selected]);
  const allChecked = rows.length > 0 && rows.every((r) => selected.has(rowKey(r)));
  const toggle = (r: PendingPostingRow, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(rowKey(r));
      else next.delete(rowKey(r));
      return next;
    });
  const refs = chosen.map((r) => ({ documentType: r.documentType, id: r.id }));

  const openPreview = async () => {
    try {
      const plan = await previewMut.mutateAsync({ items: refs, postingDate: postingDate || null });
      startDates(plan);
      setPreview(plan);
    } catch (err) {
      toast({ title: "Preview failed", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const runGenerate = async () => {
    try {
      const bulk = (preview?.files.length ?? 0) > 1;
      const res = await generate.mutateAsync({
        items: refs.map((r) => ({ ...r, ...(bulk && dates[`${r.documentType}:${r.id}`] ? { postingDate: dates[`${r.documentType}:${r.id}`] } : {}) })),
        postingDate: postingDate || null,
      });
      toast({ title: "SAP upload files ready", description: `${res.name} downloaded. Upload them with the SAP add-in.` });
      setPreview(null);
      setSelected(new Set());
    } catch (err) {
      const problems = (err as { data?: { problems?: { invoiceNumber: string; problems: string[] }[] } }).data?.problems;
      toast({
        title: "Not generated",
        description: problems?.length
          ? problems.map((p) => `${p.invoiceNumber}: ${p.problems.join("; ")}`).join(" · ")
          : apiErrorMessage(err),
        variant: "destructive",
      });
    }
  };

  const runLookup = async () => {
    try {
      const res = await checkInSap.mutateAsync(refs);
      setLookupResults(res.results);
      setSelected(new Set());
      toast({
        title: `${res.found} already in SAP · ${res.notInSap} not in SAP`,
        description: res.found ? "Those got their SAP number and are marked posted." : undefined,
      });
    } catch (err) {
      toast({ title: "Could not check SAP", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const runMarkPosted = async () => {
    try {
      const res = await markPosted.mutateAsync({
        items: chosen.map((r) => ({
          documentType: r.documentType,
          id: r.id,
          sapSalesOrderNumber: soNumbers[rowKey(r)]?.trim() || null,
        })),
      });
      toast({ title: `${res.updated} marked as posted` });
      setMarkOpen(false);
      setSelected(new Set());
      setSoNumbers({});
    } catch (err) {
      toast({ title: "Not updated", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <Filters clientId={clientId} setClientId={setClientId} currency={currency} setCurrency={setCurrency}>
        <div className="space-y-1">
          <Label className="text-xs">Status</Label>
          <Select value={status} onValueChange={(v) => setStatus(v as "all" | PostingStatus)}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="PENDING">Not in SAP yet</SelectItem>
              <SelectItem value="UPLOADED">Uploaded, awaiting SO no.</SelectItem>
              <SelectItem value="all">All unposted</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button
          variant="outline"
          onClick={() =>
            window.open(trackingExportUrl("pending-postings", { ...filters, status: filters.status ?? undefined }), "_blank")
          }
        >
          <FileSpreadsheet className="mr-2 h-4 w-4" /> Export
        </Button>
      </Filters>

      <Totals totals={data?.totals} label="Unposted" />

      <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
        <div className="space-y-1">
          <Label className="text-xs">SAP posting date</Label>
          <div className="flex items-center gap-2">
            <Input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className="w-44" />
            {postingDate && <Button variant="ghost" size="sm" onClick={() => setPostingDate("")}>Automatic</Button>}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {postingDate
              ? "Same date for all (you can still change each invoice's date in the next screen)."
              : "Several invoices: each gets its own date (month-end of its period if made later, else the day it was made); change any in the next screen."}
          </p>
        </div>
        <Button onClick={openPreview} disabled={chosen.length === 0 || previewMut.isPending}>
          {previewMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
          SAP upload files ({chosen.length})
        </Button>
        {sapConn?.connected ? (
          <Button onClick={openConfirm} disabled={chosen.length === 0 || previewMut.isPending}>
            {previewMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Send to SAP ({chosen.length})
          </Button>
        ) : (
          <Link href="/settings/sap" className="text-xs text-muted-foreground underline self-center">Connect SAP to send directly</Link>
        )}
        {sapConn?.connected && (
          <Button
            variant="outline"
            onClick={runLookup}
            disabled={chosen.length === 0 || checkInSap.isPending || !sapConn.queryReady}
            title={sapConn.queryReady ? "Ask SAP whether these invoices are already there" : "Set up 'Check SAP directly' in Settings > SAP"}
          >
            {checkInSap.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <SearchCheck className="mr-2 h-4 w-4" />}
            Already in SAP? ({chosen.length})
          </Button>
        )}
        <Button variant="outline" onClick={() => setMarkOpen(true)} disabled={chosen.length === 0}>
          <CheckCircle2 className="mr-2 h-4 w-4" /> Mark posted
        </Button>
        {sapConn?.connected && !sapConn.queryReady && (
          <Link href="/settings/sap" className="self-center text-xs text-muted-foreground underline">Set up checking SAP directly</Link>
        )}
      </div>

      {lookupResults && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Checked in SAP</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setLookupResults(null)}>Close</Button>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Invoice</TableHead><TableHead>SAP SO</TableHead><TableHead>Result</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {lookupResults.map((r) => (
                  <TableRow key={`${r.documentType}:${r.documentId}`}>
                    <TableCell className="font-mono text-sm">{r.invoiceNumber}</TableCell>
                    <TableCell className="font-mono text-sm">{r.salesOrderId ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant={r.status === "posted" || r.status === "already set" ? "default" : r.status.startsWith("check") || r.status.startsWith("not changed") ? "destructive" : "secondary"}>
                        {r.status === "posted" ? "In SAP: number saved, marked posted" : r.status === "not in SAP" ? "Not in SAP: send it" : r.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Send to SAP: confirm amounts, check, then send */}
      <Dialog open={!!confirm} onOpenChange={(o) => !o && !sendToSap.isPending && setConfirm(null)}>
        <DialogContent className="max-w-6xl w-[95vw] max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Send to SAP — {confirmItems().length} of {confirm?.files.length ?? 0} invoices ready</DialogTitle>
            <DialogDescription>
              Check each line's amount (before VAT). "Check in SAP" saves nothing. Invoices go one at a time; results show as they come.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto border rounded-md">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {confirm?.files.map((f) => {
                const key = `${f.documentType}:${f.documentId}`;
                const check = checkResults[key];
                const lines = f.salesOrder?.items ?? [];
                if (f.problems.length > 0 || !f.salesOrder) {
                  return (
                    <TableRow key={key}>
                      <TableCell className="font-medium">{f.invoiceNumber}</TableCell>
                      <TableCell colSpan={2} className="text-destructive text-sm">
                        <AlertTriangle className="inline h-4 w-4 mr-1" />
                        {f.problems.join("; ")} — will be skipped
                      </TableCell>
                    </TableRow>
                  );
                }
                return lines.map((line, n) => (
                  <TableRow key={`${key}:${n}`} className={n > 0 ? "border-t-0" : ""}>
                    {n === 0 && (
                      <TableCell rowSpan={lines.length} className="align-top">
                        <div className="font-medium">{f.invoiceNumber}</div>
                        <div className="text-xs text-muted-foreground">
                          {f.clientName} · {f.salesOrder!.salesUnit} · {f.salesOrder!.accountId}
                          {f.chosenByHand ? " · SAP set on invoice" : ""}
                        </div>
                        {isBulk ? (
                          <Input
                            type="date"
                            className="mt-1 h-8 w-40"
                            value={dates[key] ?? ""}
                            onChange={(e) => setDates((d) => ({ ...d, [key]: e.target.value }))}
                          />
                        ) : (
                          <div className="text-xs text-muted-foreground">Posting date {f.salesOrder!.postingDate}</div>
                        )}
                        {check && (
                          <div className={`mt-1 text-xs ${check.status === "OK" || check.status === "POSTED" ? "text-green-700" : "text-destructive"}`}>
                            {check.status === "OK" ? "SAP check OK" : check.status === "POSTED" ? `Created: SO ${check.salesOrderId}` : check.status}
                            {check.message ? ` — ${check.message}` : ""}
                          </div>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="font-mono">{line.productId}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {line.amount == null ? "—" : `${f.salesOrder!.currency} ${money(line.amount)}`}
                    </TableCell>
                  </TableRow>
                ));
              })}
            </TableBody>
          </Table>
          </div>
          {diagnosis && (
            <div className="rounded-md border p-3 text-sm space-y-1">
              <p className="font-medium">Find the cause — {confirmItems()[0] ? confirm?.files.find((f) => f.documentId === confirmItems()[0].id)?.invoiceNumber : ""} (nothing saved)</p>
              {diagnosis.map((d) => (
                <div key={d.label} className="flex gap-2">
                  <Badge variant={d.status === "OK" ? "secondary" : "destructive"}>{d.status}</Badge>
                  <span>{d.label}</span>
                  {d.message && (
                    <span className="text-muted-foreground truncate" title={d.message}>
                      — {d.message.replace(/1 additional sales areas exist for organizational unit [^;]*;?\s*/g, "").replace(/Labor resource missing;?\s*/g, "") || "only the usual warnings"}
                    </span>
                  )}
                </div>
              ))}
              {diagnosis.length < 8 && <p className="text-muted-foreground"><Loader2 className="inline h-3 w-3 animate-spin mr-1" />Checking...</p>}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={attachPdf} onCheckedChange={(v) => setAttachPdf(v === true)} />
            Attach the invoice PDF to each sales order
          </label>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirm(null)} disabled={sendToSap.isPending}>Cancel</Button>
            <Button variant="ghost" onClick={runDiagnose} disabled={sendToSap.isPending || confirmItems().length === 0}>
              Find the cause
            </Button>
            <Button variant="outline" onClick={runCheck} disabled={sendToSap.isPending || confirmItems().length === 0}>
              {sendToSap.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
              Check in SAP
            </Button>
            <Button onClick={runSendToSap} disabled={sendToSap.isPending || confirmItems().length === 0}>
              {sendToSap.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              {sendToSap.isPending ? `Working ${sendDone}/${confirmItems().length}...` : `Send to SAP (${confirmItems().length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!sendResults} onOpenChange={(o) => !o && setSendResults(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Sent to SAP</DialogTitle>
            <DialogDescription>Created orders are marked posted with their SAP sales order number.</DialogDescription>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>SAP sales order / message</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sendResults?.map((r) => (
                <TableRow key={`${r.documentType}:${r.documentId}`}>
                  <TableCell className="font-medium">{r.invoiceNumber}</TableCell>
                  <TableCell>
                    <Badge variant={r.status === "POSTED" ? "secondary" : r.status === "FAILED" ? "destructive" : "outline"} className={r.status === "CHECK_SAP" ? "border-amber-500 text-amber-700" : undefined}>{r.status === "CHECK_SAP" ? "Check SAP" : r.status}</Badge>
                  </TableCell>
                  <TableCell className="text-sm">{r.salesOrderId ?? r.message}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <DialogFooter><Button onClick={() => setSendResults(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    checked={allChecked}
                    onCheckedChange={(v) => setSelected(v === true ? new Set(rows.map(rowKey)) : new Set())}
                  />
                </TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">Nothing waiting.</TableCell></TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={rowKey(r)}>
                  <TableCell>
                    <Checkbox checked={selected.has(rowKey(r))} onCheckedChange={(v) => toggle(r, v === true)} />
                  </TableCell>
                  <TableCell className="font-medium whitespace-nowrap">
                    <Link href={docHref(r)} className="hover:underline">{r.invoiceNumber}</Link>
                    <div className="text-xs text-muted-foreground">{r.invoiceDate}</div>
                  </TableCell>
                  <TableCell>{r.clientCode}</TableCell>
                  <TableCell className="max-w-[360px] truncate" title={r.description}>{r.description}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{r.currency} {money(r.amount)}</TableCell>
                  <TableCell>
                    {r.sapSendState ? (
                      <SapCheckBadge documentType={r.documentType} id={r.id} invoiceNumber={r.invoiceNumber} state={r.sapSendState} />
                    ) : r.postingStatus === "UPLOADED" ? (
                      <Badge variant="secondary">Batch #{r.uploadBatchId}</Badge>
                    ) : (
                      <Badge variant="outline">Not in SAP</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Preview of the SAP files before generating */}
      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>SAP upload files — {(preview?.files.length ?? 0) > 1 ? "a posting date per invoice" : `posting date ${preview?.postingDate === "auto" ? "automatic" : preview?.postingDate}`}</DialogTitle>
            <DialogDescription>One sales order file per invoice, zipped. Check the values SAP will receive.</DialogDescription>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Sales unit</TableHead>
                <TableHead>Products</TableHead>
                <TableHead>Cur</TableHead>
                <TableHead>Posting date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview?.files.map((f) => (
                <TableRow key={`${f.documentType}:${f.documentId}`}>
                  <TableCell className="font-medium">
                    {f.invoiceNumber}
                    {f.salesOrder && <div className="text-xs text-muted-foreground max-w-[260px] truncate">{f.salesOrder.description}</div>}
                  </TableCell>
                  {f.problems.length > 0 ? (
                    <TableCell colSpan={5} className="text-destructive text-sm">
                      <AlertTriangle className="inline h-4 w-4 mr-1" />
                      {f.problems.join("; ")}
                    </TableCell>
                  ) : (
                    <>
                      <TableCell>{f.salesOrder?.accountId}</TableCell>
                      <TableCell>{f.salesOrder?.salesUnit}</TableCell>
                      <TableCell>{f.salesOrder?.items.map((i) => i.productId).join(" + ")}</TableCell>
                      <TableCell>{f.salesOrder?.currency}</TableCell>
                      <TableCell>
                        {(preview?.files.length ?? 0) > 1 ? (
                          <Input
                            type="date"
                            className="h-8 w-40"
                            value={dates[fileKey(f)] ?? ""}
                            onChange={(e) => setDates((d) => ({ ...d, [fileKey(f)]: e.target.value }))}
                          />
                        ) : (
                          f.salesOrder?.postingDate
                        )}
                      </TableCell>
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {preview && !preview.ready && (
            <p className="text-sm text-destructive">
              Fix the missing SAP details on the invoice (SAP posting box) or in <Link href="/settings/sap" className="underline">Settings → SAP</Link>, or untick those invoices.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>Cancel</Button>
            <Button onClick={runGenerate} disabled={!preview?.ready || generate.isPending}>
              {generate.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Generate & download
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mark posted by hand (optional SO numbers) */}
      <Dialog open={markOpen} onOpenChange={setMarkOpen}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Mark {chosen.length} as posted</DialogTitle>
            <DialogDescription>
              SAP sales order numbers are optional here. Importing SAP's result files (next tab) fills them in automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {chosen.map((r) => (
              <div key={rowKey(r)} className="flex items-center gap-3">
                <span className="w-44 text-sm font-medium">{r.invoiceNumber}</span>
                <Input
                  placeholder="SAP sales order no."
                  value={soNumbers[rowKey(r)] ?? ""}
                  onChange={(e) => setSoNumbers((s) => ({ ...s, [rowKey(r)]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={runMarkPosted} disabled={markPosted.isPending}>
              {markPosted.isPending ? "Saving..." : "Mark posted"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── SAP batches & results ────────────────────────────────────────────────
function SapBatches() {
  const { toast } = useToast();
  const { data: batches = [], isLoading } = useSapBatches();
  const importResults = useImportSapResults();
  const [results, setResults] = useState<SapImportResult[] | null>(null);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const res = await importResults.mutateAsync(Array.from(files));
      setResults(res.results);
      toast({ title: `${res.posted} invoice${res.posted === 1 ? "" : "s"} marked as posted` });
    } catch (err) {
      toast({ title: "Import failed", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="text-base">Import SAP results</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Drop SAP's sales order list here: in SAP open Sales Orders, All Orders, then Export to Excel. Upload files
            saved after the SAP add-in (or a .zip of them) also work. Matching invoices get their SAP number and are
            marked posted. A number already in the app is never changed.
          </p>
          <label className="inline-flex">
            <input
              type="file"
              multiple
              accept=".xlsx,.zip"
              className="hidden"
              onChange={(e) => {
                onFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <span className="inline-flex items-center rounded-md border px-4 py-2 text-sm cursor-pointer hover:bg-muted">
              {importResults.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              Choose files
            </span>
          </label>
          {results && (
            <Table>
              <TableHeader>
                <TableRow><TableHead>File</TableHead><TableHead>Invoice</TableHead><TableHead>SAP SO</TableHead><TableHead>Result</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {results.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="text-xs">{r.file}</TableCell>
                    <TableCell>{r.invoiceNumber ?? "—"}</TableCell>
                    <TableCell>{r.salesOrderId ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant={r.status === "posted" ? "default" : r.status.startsWith("check") ? "destructive" : "secondary"}>{r.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Upload batches</CardTitle></CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Batch</TableHead><TableHead>Posting date</TableHead><TableHead>Files</TableHead><TableHead>Invoices</TableHead><TableHead /></TableRow>
              </TableHeader>
              <TableBody>
                {batches.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell>#{b.id}</TableCell>
                    <TableCell>{b.postingDate}</TableCell>
                    <TableCell>{b.fileCount}</TableCell>
                    <TableCell className="max-w-[380px] truncate text-xs" title={b.invoiceNumbers.join(", ")}>
                      {b.invoiceNumbers.join(", ")}
                    </TableCell>
                    <TableCell>
                      {b.downloadable && (
                        <Button variant="ghost" size="sm" onClick={() => window.open(sapBatchDownloadUrl(b.id), "_blank")}>
                          <Download className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ── Pending payments ─────────────────────────────────────────────────────
const AGING_ORDER = ["Over 90 days", "61-90 days", "31-60 days", "1-30 days", "Not due", "No due date"];

function PendingPayments() {
  const [clientId, setClientId] = useState("all-clients");
  const [currency, setCurrency] = useState("all");
  const [stage, setStage] = useState<"all" | "sent" | "posted">("all");
  const filters = {
    clientId: clientId === "all-clients" ? null : Number(clientId),
    currency: currency === "all" ? null : currency,
    stage,
  };
  const { data, isLoading } = usePendingPayments(filters);
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-4">
      <Filters clientId={clientId} setClientId={setClientId} currency={currency} setCurrency={setCurrency}>
        <div className="space-y-1">
          <Label className="text-xs">Include</Label>
          <Select value={stage} onValueChange={(v) => setStage(v as "all" | "sent" | "posted")}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All unpaid</SelectItem>
              <SelectItem value="sent">Sent to client</SelectItem>
              <SelectItem value="posted">Posted in SAP</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" onClick={() => window.open(trackingExportUrl("pending-payments", filters), "_blank")}>
          <FileSpreadsheet className="mr-2 h-4 w-4" /> Export
        </Button>
      </Filters>

      <Totals totals={data?.totals} label="Outstanding" />

      {data?.aging &&
        Object.entries(data.aging as Record<string, Record<string, number>>).map(([cur, buckets]) => (
          <div key={cur} className="flex flex-wrap gap-2 text-xs">
            <span className="font-medium">{cur} aging:</span>
            {AGING_ORDER.filter((b) => buckets[b]).map((b) => (
              <Badge key={b} variant={b.startsWith("Over") || b.startsWith("61") ? "destructive" : "secondary"}>
                {b}: {money(buckets[b])}
              </Badge>
            ))}
          </div>
        ))}

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Aging</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">Nothing outstanding.</TableCell></TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={rowKey(r)}>
                  <TableCell className="font-medium whitespace-nowrap">
                    <Link href={docHref(r)} className="hover:underline">{r.number}</Link>
                    <div className="text-xs text-muted-foreground">
                      {r.documentType === "DEBIT_NOTE" ? "Debit note" : r.posted ? `Posted${r.sapSalesOrderNumber ? ` · SO ${r.sapSalesOrderNumber}` : ""}` : "Not posted"}
                    </div>
                  </TableCell>
                  <TableCell>{r.clientCode}</TableCell>
                  <TableCell className="max-w-[320px] truncate" title={r.description}>{r.description}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {r.currency} {money(r.outstanding)}
                    {r.received > 0 && <div className="text-xs text-muted-foreground">of {money(r.amountDue)}</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{r.dueDate ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant={r.daysOverdue && r.daysOverdue > 60 ? "destructive" : r.daysOverdue ? "secondary" : "outline"}>
                      {r.daysOverdue ? `${r.daysOverdue}d overdue` : r.aging}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export default function PostingsPage() {
  return (
    <div className="space-y-6">
      <Tabs defaultValue="postings">
        <TabsList>
          <TabsTrigger value="postings">Pending postings</TabsTrigger>
          <TabsTrigger value="sap">SAP batches & results</TabsTrigger>
          <TabsTrigger value="payments">Pending payments</TabsTrigger>
        </TabsList>
        <TabsContent value="postings" className="mt-6"><PendingPostings /></TabsContent>
        <TabsContent value="sap" className="mt-6"><SapBatches /></TabsContent>
        <TabsContent value="payments" className="mt-6"><PendingPayments /></TabsContent>
      </Tabs>
    </div>
  );
}
