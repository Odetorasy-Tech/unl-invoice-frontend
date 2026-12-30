import { ExcessReportTab } from "@/components/excess-report-tab";
import { CashActualTab } from "@/components/cash-actual-tab";
// Reports: ageing, cash forecast, WCCs waiting to be invoiced, the Monday report,
// and overdue reminders.
import { ReportsPanel } from "@/components/reports-panel";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  apiErrorMessage,
  useCashForecast,
  useHasRole,
  useListClients,
  useReminderPreview,
  useSendReminders,
  useSendWeeklyReport,
  useWccsToInvoice,
  useWeeklyReport,
  wccsToInvoiceExportUrl,
  weeklyReportExportUrl,
  type ReminderResult,
  AGEING_BUCKETS,
  ageingExcelUrl,
  statementPdfUrl,
  useAgeing,
  useSendStatements,
} from "@/api-client";
import { wccLabel } from "@/lib/wcc-label";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Download, Mail, RefreshCw } from "lucide-react";

const money = (n: number | undefined | null) =>
  (n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const perCurrency = (m: Record<string, number> | undefined) => {
  const entries = Object.entries(m ?? {}).filter(([, v]) => v);
  return entries.length ? entries.map(([c, v]) => `${c} ${money(v)}`).join(" · ") : "—";
};

function ClientSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useListClients();
  const clients = Array.isArray(data) ? data : [];
  return (
    <div className="space-y-1">
      <Label className="text-xs">Client</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all-clients">All clients</SelectItem>
          {clients.map((c) => (
            <SelectItem key={c.id} value={String(c.id)}>{c.code} — {c.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const clientIdOf = (v: string) => (v === "all-clients" ? null : Number(v));

// ── Cash forecast ────────────────────────────────────────────────────────
function CashForecastTab() {
  const [clientId, setClientId] = useState("all-clients");
  const [currency, setCurrency] = useState("USD");
  const [weeks, setWeeks] = useState("12");
  const { data, isLoading } = useCashForecast({ weeks: Number(weeks), clientId: clientIdOf(clientId), currency });
  const max = useMemo(() => Math.max(1, ...(data?.weeks ?? []).map((w) => w.totals[currency] ?? 0)), [data, currency]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <ClientSelect value={clientId} onChange={setClientId} />
        <div className="space-y-1">
          <Label className="text-xs">Currency</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD</SelectItem>
              <SelectItem value="NGN">NGN</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Weeks</Label>
          <Select value={weeks} onValueChange={setWeeks}>
            <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
            <SelectContent>
              {["8", "12", "26"].map((w) => <SelectItem key={w} value={w}>{w}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Expected date = due date + how late this client usually pays (last 12 months of payments).
      </p>

      {isLoading || !data ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card><CardContent className="py-3">
              <p className="text-xs text-muted-foreground">Late (expected date passed)</p>
              <p className="text-lg font-semibold text-destructive">{currency} {money(data.late[currency])}</p>
            </CardContent></Card>
            <Card><CardContent className="py-3">
              <p className="text-xs text-muted-foreground">Next {weeks} weeks</p>
              <p className="text-lg font-semibold">
                {currency} {money(data.weeks.reduce((a, w) => a + (w.totals[currency] ?? 0), 0))}
              </p>
            </CardContent></Card>
            <Card><CardContent className="py-3">
              <p className="text-xs text-muted-foreground">Later / no date</p>
              <p className="text-lg font-semibold">
                {currency} {money((data.beyond[currency] ?? 0) + (data.unknownDate[currency] ?? 0))}
              </p>
            </CardContent></Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Expected receipts by week ({currency})</CardTitle></CardHeader>
            <CardContent className="space-y-1.5">
              {data.weeks.map((w) => {
                const v = w.totals[currency] ?? 0;
                return (
                  <div key={w.weekStart} className="flex items-center gap-3 text-sm">
                    <span className="w-32 shrink-0 text-muted-foreground">{day(w.weekStart)} – {day(w.weekEnd)}</span>
                    <div className="h-5 flex-1 rounded bg-muted">
                      <div className="h-5 rounded bg-primary" style={{ width: `${(v / max) * 100}%` }} />
                    </div>
                    <span className="w-36 shrink-0 text-right tabular-nums">{money(v)}</span>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">How late each client pays</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead className="text-right">Average days after due date</TableHead>
                  <TableHead className="text-right">Payments counted</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {data.clientDelays.length === 0 && (
                    <TableRow><TableCell colSpan={3} className="text-muted-foreground">No payments in the last 12 months.</TableCell></TableRow>
                  )}
                  {data.clientDelays.map((c) => (
                    <TableRow key={c.clientId}>
                      <TableCell>{c.clientCode}</TableCell>
                      <TableCell className="text-right">{c.avgDaysLate}</TableCell>
                      <TableCell className="text-right">{c.payments}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

// ── WCCs waiting to be invoiced ──────────────────────────────────────────
function WccsTab() {
  const [clientId, setClientId] = useState("all-clients");
  const { data, isLoading } = useWccsToInvoice(clientIdOf(clientId));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <ClientSelect value={clientId} onChange={setClientId} />
        <Button variant="outline" asChild>
          <a href={wccsToInvoiceExportUrl()}><Download className="mr-2 h-4 w-4" />Excel</a>
        </Button>
      </div>
      {data && (
        <p className="text-sm text-muted-foreground">
          {data.totals.count} WCC{data.totals.count === 1 ? "" : "s"} with lines not invoiced yet ·
          USD {money(data.totals.usd)} · NGN {money(data.totals.ngn)}
        </p>
      )}
      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-2xl" />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow>
              <TableHead>WCC</TableHead>
              <TableHead>Client</TableHead>
              <TableHead>Job description</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Lines left</TableHead>
              <TableHead className="text-right">USD</TableHead>
              <TableHead className="text-right">NGN</TableHead>
              <TableHead className="text-right">Days waiting</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {(data?.rows ?? []).length === 0 && (
                <TableRow><TableCell colSpan={8} className="text-muted-foreground">Nothing waiting.</TableCell></TableRow>
              )}
              {(data?.rows ?? []).map((r) => (
                <TableRow key={r.wccId}>
                  <TableCell><Link href={`/wcc/${r.wccId}`} className="text-primary underline-offset-2 hover:underline">{wccLabel({ id: r.wccId, jobDescription: r.jobDescription })}</Link></TableCell>
                  <TableCell>{r.clientCode}</TableCell>
                  <TableCell className="max-w-xs truncate" title={r.jobDescription ?? ""}>{r.jobDescription}</TableCell>
                  <TableCell>
                    {r.readyToInvoice ? (
                      <Badge variant="secondary">{r.invoicingSourceType} {r.invoicingSourceDate ?? ""}</Badge>
                    ) : (
                      <Badge variant="outline">No PO/SE yet</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{r.linesPending}/{r.linesTotal}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.pendingUsd ? money(r.pendingUsd) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.pendingNgn ? money(r.pendingNgn) : ""}</TableCell>
                  <TableCell className="text-right">{r.daysWaiting ?? ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

// ── Monday report ────────────────────────────────────────────────────────
function WeeklyTab() {
  const [range, setRange] = useState<{ start?: string; end?: string }>({});
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const { data, isLoading, refetch, isFetching } = useWeeklyReport(range);
  const send = useSendWeeklyReport();
  const canSend = useHasRole("APPROVER");
  const { toast } = useToast();

  const doSend = async () => {
    if (!data) return;
    try {
      await send.mutateAsync({ start: data.start, end: data.end });
      toast({ title: "Report emailed to the report recipients" });
    } catch (err) {
      toast({ title: "Not sent", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-xs">From</Label>
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="w-40" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">To</Label>
          <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="w-40" />
        </div>
        <Button variant="outline" onClick={() => (start && end ? setRange({ start, end }) : refetch())}>
          <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />Show
        </Button>
        <Button variant="ghost" onClick={() => { setStart(""); setEnd(""); setRange({}); }}>Last week</Button>
        {data && (
          <Button variant="outline" asChild>
            <a href={weeklyReportExportUrl(data.start, data.end)}><Download className="mr-2 h-4 w-4" />Excel</a>
          </Button>
        )}
        {data && canSend && (
          <Button onClick={doSend} disabled={send.isPending}><Mail className="mr-2 h-4 w-4" />Email it now</Button>
        )}
      </div>

      {isLoading || !data ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{data.start} to {data.end}</p>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Cur.</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                <TableHead className="text-right">Sent amount</TableHead>
                <TableHead className="text-right">Paid (gross)</TableHead>
                <TableHead className="text-right">WHT</TableHead>
                <TableHead className="text-right">NCD</TableHead>
                <TableHead className="text-right">Net received</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {data.summary.map((r, i) => (
                  <TableRow key={`${r.reportName}-${r.currency}-${i}`} className={r._bold ? "font-semibold" : ""}>
                    <TableCell>{r.reportName}</TableCell>
                    <TableCell>{r.currency}</TableCell>
                    <TableCell className="text-right">{r.sentCount ?? 0}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.sentAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.paidGross)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.wht)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.ncd)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.net)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.outstanding)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.overdue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            {data.sent.length} sent · {data.paid.length} payments · {data.outstanding.length} outstanding.
            The Excel file has the full lists.
          </p>
        </>
      )}
    </div>
  );
}

// ── Reminders ────────────────────────────────────────────────────────────
function RemindersTab() {
  const [minDays, setMinDays] = useState("");
  const n = minDays === "" ? null : Math.max(0, Number(minDays) || 0);
  const { data, isLoading } = useReminderPreview(n);
  const send = useSendReminders();
  const canSend = useHasRole("APPROVER");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [view, setView] = useState<number | null>(null);
  const [results, setResults] = useState<ReminderResult[] | null>(null);
  const { toast } = useToast();
  const rows = data ?? [];
  const viewing = rows.find((r) => r.clientId === view);

  const toggle = (id: number, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id); else next.delete(id);
      return next;
    });

  const doSend = async () => {
    try {
      const res = await send.mutateAsync({ clientIds: [...selected], minDays: n });
      setResults(res.results);
      setSelected(new Set());
      const sent = res.results.filter((r) => r.status === "SENT").length;
      toast({ title: `${sent} reminder${sent === 1 ? "" : "s"} sent` });
    } catch (err) {
      toast({ title: "Not sent", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-xs">At least days overdue</Label>
          <Input type="number" min={0} value={minDays} onChange={(e) => setMinDays(e.target.value)} placeholder="From settings" className="w-40" />
        </div>
        {canSend && (
          <Button onClick={doSend} disabled={!selected.size || send.isPending}>
            <Mail className="mr-2 h-4 w-4" />Send to {selected.size || "selected"} client{selected.size === 1 ? "" : "s"}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Each client gets one email (the "Overdue reminder" template) with an Excel statement attached.
        Only invoices already sent to the client and past their due date are listed.
      </p>

      {results && (
        <div className="rounded-md border p-3 text-sm">
          {results.map((r) => (
            <div key={r.clientCode}>
              {r.clientCode}: <Badge variant={r.status === "SENT" ? "secondary" : "destructive"}>{r.status}</Badge> {r.error ?? ""}
            </div>
          ))}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-2xl" />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow>
              {canSend && <TableHead className="w-8" />}
              <TableHead>Client</TableHead>
              <TableHead>To</TableHead>
              <TableHead className="text-right">Invoices</TableHead>
              <TableHead className="text-right">Overdue</TableHead>
              <TableHead>Auto</TableHead>
              <TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={7} className="text-muted-foreground">Nothing overdue.</TableCell></TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={r.clientId}>
                  {canSend && (
                    <TableCell>
                      <Checkbox
                        checked={selected.has(r.clientId)}
                        disabled={!r.to.length}
                        onCheckedChange={(v) => toggle(r.clientId, v === true)}
                      />
                    </TableCell>
                  )}
                  <TableCell>{r.clientCode}</TableCell>
                  <TableCell className="max-w-[16rem] truncate" title={r.to.join(", ")}>
                    {r.to.length ? r.to.join(", ") : <span className="text-destructive">No "To" address</span>}
                  </TableCell>
                  <TableCell className="text-right">{r.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{perCurrency(r.totals)}</TableCell>
                  <TableCell>
                    {r.enabled ? <Badge variant="secondary">On</Badge> : <Badge variant="outline">Off</Badge>}
                    {(r as any).noTemplate && (
                      <Badge variant="outline" className="ml-1 border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">No template saved</Badge>
                    )}
                  </TableCell>
                  <TableCell><Button size="sm" variant="ghost" onClick={() => setView(r.clientId)}>Preview</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setView(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewing?.subject}</DialogTitle>
            <DialogDescription>
              To: {viewing?.to.join(", ") || "—"}{viewing?.cc.length ? ` · CC: ${viewing.cc.join(", ")}` : ""}
            </DialogDescription>
          </DialogHeader>
          <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 font-sans text-sm">{viewing?.body}</pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Ageing ───────────────────────────────────────────────────────────────
function AgeingTab() {
  const [clientId, setClientId] = useState("all-clients");
  const [stage, setStage] = useState<"sent" | "all">("sent");
  const [currency, setCurrency] = useState("ALL");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const { data, isLoading } = useAgeing({ clientId: clientIdOf(clientId), stage });
  const send = useSendStatements();
  const canSend = useHasRole("PREPARER");
  const { toast } = useToast();
  const [results, setResults] = useState<{ clientName: string; ok: boolean; message: string }[] | null>(null);

  const rows = (data?.summary ?? []).filter((r) => currency === "ALL" || r.currency === currency);
  const clientIds = [...new Set(rows.map((r) => r.clientId))];
  const allPicked = clientIds.length > 0 && clientIds.every((id) => picked.has(id));
  const toggle = (id: number, on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const sendStatements = async () => {
    const ids = [...picked];
    const ok = await confirmDialog({
      title: `Email statements to ${ids.length} client${ids.length === 1 ? "" : "s"}?`,
      description:
        "Each client gets a PDF and Excel statement of what is outstanding, at their statement (vendor services) address. Clients with no statement address use their invoice address.",
      confirmText: "Send statements",
    });
    if (!ok) return;
    try {
      const res = await send.mutateAsync(ids);
      setResults(res.results);
      toast({ title: `${res.results.filter((r) => r.ok).length} of ${res.results.length} sent` });
    } catch (err) {
      errorDialog({ title: "Statements not sent", message: apiErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <ClientSelect value={clientId} onChange={setClientId} />
        <div className="space-y-1">
          <Label className="text-xs">Invoices</Label>
          <Select value={stage} onValueChange={(v) => setStage(v as "sent" | "all")}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="sent">Sent to the client</SelectItem>
              <SelectItem value="all">All unpaid (incl. not sent)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Currency</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
              <SelectItem value="NGN">NGN</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" asChild>
            <a href={ageingExcelUrl({ clientId: clientIdOf(clientId), stage })}><Download className="mr-2 h-4 w-4" />Excel</a>
          </Button>
          {canSend && (
            <Button onClick={sendStatements} disabled={picked.size === 0 || send.isPending}>
              <Mail className="mr-2 h-4 w-4" />Email statements ({picked.size})
            </Button>
          )}
        </div>
      </div>

      {data && Object.keys(data.totals).length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {Object.entries(data.totals)
            .filter(([cur]) => currency === "ALL" || cur === currency)
            .map(([cur, t]) => (
              <Card key={cur}>
                <CardHeader className="pb-2"><CardTitle className="text-base">{cur} outstanding: {money(t.total)}</CardTitle></CardHeader>
                <CardContent className="grid grid-cols-3 gap-2 text-xs">
                  {AGEING_BUCKETS.filter((b) => t[b]).map((b) => (
                    <div key={b}>
                      <div className="text-muted-foreground">{b}</div>
                      <div className={`font-mono ${b === "Over 90 days" ? "text-destructive font-semibold" : ""}`}>{money(t[b])}</div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="bg-card border rounded-2xl overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {canSend && (
                  <TableHead className="w-8">
                    <Checkbox checked={allPicked} onCheckedChange={(v) => setPicked(v === true ? new Set(clientIds) : new Set())} />
                  </TableHead>
                )}
                <TableHead>Client</TableHead>
                <TableHead>Cur.</TableHead>
                {AGEING_BUCKETS.map((b) => <TableHead key={b} className="text-right whitespace-nowrap">{b}</TableHead>)}
                <TableHead className="text-right">Total</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={11} className="text-center text-muted-foreground py-8">Nothing outstanding.</TableCell></TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={`${r.clientId}:${r.currency}`}>
                  {canSend && (
                    <TableCell><Checkbox checked={picked.has(r.clientId)} onCheckedChange={(v) => toggle(r.clientId, v === true)} /></TableCell>
                  )}
                  <TableCell className="font-medium">{r.clientName} <span className="text-xs text-muted-foreground">({r.count})</span></TableCell>
                  <TableCell>{r.currency}</TableCell>
                  {AGEING_BUCKETS.map((b) => (
                    <TableCell key={b} className={`text-right font-mono text-sm ${b === "Over 90 days" && r[b] ? "text-destructive" : ""}`}>
                      {r[b] ? money(r[b]) : "—"}
                    </TableCell>
                  ))}
                  <TableCell className="text-right font-mono font-semibold">{money(r.total)}</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" asChild>
                      <a href={statementPdfUrl(r.clientId, stage)} title="Statement of account (PDF)"><Download className="h-4 w-4" /></a>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={!!results} onOpenChange={(o) => !o && setResults(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Statements</DialogTitle>
            <DialogDescription>What happened for each client.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            {results?.map((r) => (
              <div key={r.clientName} className="flex gap-2">
                <Badge variant={r.ok ? "secondary" : "destructive"}>{r.ok ? "Sent" : "Not sent"}</Badge>
                <span className="font-medium">{r.clientName}</span>
                <span className="text-muted-foreground">{r.message}</span>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-heading font-semibold">Reports</h1>
        <p className="text-sm text-muted-foreground">What is owed, what is coming in, and every download in one place.</p>
      </div>
      <Tabs defaultValue={new URLSearchParams(window.location.search).get("tab") ?? "ageing"}>
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <TabsList className="w-max">
            <TabsTrigger value="ageing">Ageing</TabsTrigger>
            <TabsTrigger value="actual">Expected vs received</TabsTrigger>
            <TabsTrigger value="forecast">Cash forecast</TabsTrigger>
            <TabsTrigger value="excess">SE excess</TabsTrigger>
            <TabsTrigger value="wccs">WCCs to invoice</TabsTrigger>
            <TabsTrigger value="weekly">Monday report</TabsTrigger>
            <TabsTrigger value="reminders">Overdue reminders</TabsTrigger>
            <TabsTrigger value="downloads">More downloads</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="ageing" className="mt-6"><AgeingTab /></TabsContent>
        <TabsContent value="actual" className="mt-6"><CashActualTab /></TabsContent>
        <TabsContent value="forecast" className="mt-6"><CashForecastTab /></TabsContent>
        <TabsContent value="excess" className="mt-6"><ExcessReportTab /></TabsContent>
        <TabsContent value="wccs" className="mt-6"><WccsTab /></TabsContent>
        <TabsContent value="weekly" className="mt-6"><WeeklyTab /></TabsContent>
        <TabsContent value="reminders" className="mt-6"><RemindersTab /></TabsContent>
        <TabsContent value="downloads" className="mt-6"><ReportsPanel /></TabsContent>
      </Tabs>
    </div>
  );
}
