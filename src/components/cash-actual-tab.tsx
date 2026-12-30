// Reports > Expected vs received: for any period, what was due, what came in on it, and where the gap is.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { FileDown, Printer } from "lucide-react";
import { customFetch, useListClients } from "@/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Totals = {
  expected: number; received: number; cash: number; gap: number; arrears: number; early: number;
  count: number; open: number; collectedPct: number | null; inPeriod: number;
};
type ClientRow = {
  clientId: number; clientName: string; currency: string; expected: number; received: number; gap: number;
  arrears: number; early: number; count: number; open: number; collectedPct: number | null; avgDaysLate: number | null;
};
type DocRow = {
  documentType: string; id: number; number: string; clientName: string; description: string; currency: string;
  dueDate: string; dueEstimated: boolean; link: string; expected?: number; received: number; gap?: number;
  status?: string; kind?: string; lastPayment?: string | null;
};
type CashActual = { start: string; end: string; totals: Record<string, Totals>; clients: ClientRow[]; expected: DocRow[]; other: DocRow[] };

const money = (n: number | undefined | null) =>
  (n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nice = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function presets() {
  const t = new Date();
  const y = t.getFullYear(), m = t.getMonth();
  const q = Math.floor(m / 3) * 3;
  return [
    { key: "this-month", label: "This month", from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) },
    { key: "last-month", label: "Last month", from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) },
    { key: "this-quarter", label: "This quarter", from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) },
    { key: "this-year", label: "This year", from: iso(new Date(y, 0, 1)), to: iso(new Date(y, 11, 31)) },
  ];
}

export function CashActualTab() {
  const list = useMemo(presets, []);
  const [preset, setPreset] = useState("this-month");
  const [from, setFrom] = useState(list[0].from);
  const [to, setTo] = useState(list[0].to);
  const [clientId, setClientId] = useState("all");
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];

  const qs = new URLSearchParams({ from, to, ...(clientId !== "all" ? { clientId } : {}) }).toString();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["cash-actual", qs],
    queryFn: () => customFetch<CashActual>(`/api/reports/cash-actual?${qs}`),
    enabled: Boolean(from && to),
  });
  const currencies = Object.keys(data?.totals ?? {}).sort();

  const pick = (key: string) => {
    setPreset(key);
    const p = list.find((x) => x.key === key);
    if (p) { setFrom(p.from); setTo(p.to); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Period</Label>
          <Select value={preset} onValueChange={pick}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              {list.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}
              <SelectItem value="custom">Pick dates</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="ca-from">From</Label>
          <Input id="ca-from" type="date" className="w-40" value={from} onChange={(e) => { setFrom(e.target.value); setPreset("custom"); }} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="ca-to">To</Label>
          <Input id="ca-to" type="date" className="w-40" value={to} onChange={(e) => { setTo(e.target.value); setPreset("custom"); }} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Client</Label>
          <Select value={clientId} onValueChange={setClientId}>
            <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clients</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.code} — {c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2 sm:ml-auto">
          <Button variant="outline" asChild>
            <a href={`/api/reports/cash-actual?${qs}&format=pdf`} target="_blank" rel="noreferrer"><Printer className="mr-2 h-4 w-4" /> PDF</a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/reports/cash-actual?${qs}&format=xlsx`}><FileDown className="mr-2 h-4 w-4" /> Excel</a>
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Expected = sent documents falling due in the period. Received = what was knocked off on them in the period
        (Receive Payment only). The gap is what is still open.
      </p>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : isError || !data ? (
        <p className="text-sm text-destructive">Could not load the report. Check the dates and try again.</p>
      ) : currencies.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">
          Nothing fell due in this period and nothing was knocked off on other documents.
        </CardContent></Card>
      ) : (
        currencies.map((cur) => {
          const t = data.totals[cur];
          const pct = t.collectedPct ?? 0;
          const clientRows = data.clients.filter((c) => c.currency === cur);
          const gaps = data.expected.filter((r) => r.currency === cur && (r.gap ?? 0) > 0.005);
          const other = data.other.filter((r) => r.currency === cur);
          return (
            <section key={cur} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Card><CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Expected ({cur})</p>
                  <p className="text-xl font-semibold tabular-nums">{money(t.expected)}</p>
                  <p className="text-xs text-muted-foreground">{t.count} document{t.count === 1 ? "" : "s"} due</p>
                </CardContent></Card>
                <Card><CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Received on them</p>
                  <p className="text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{money(t.received)}</p>
                  <p className="text-xs text-muted-foreground">{t.collectedPct != null ? `${t.collectedPct}% collected` : "Nothing was due"}</p>
                </CardContent></Card>
                <Card><CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Gap</p>
                  <p className={`text-xl font-semibold tabular-nums ${t.gap > 0.005 ? "text-destructive" : ""}`}>{money(t.gap)}</p>
                  <p className="text-xs text-muted-foreground">{t.open} still open</p>
                </CardContent></Card>
              </div>
              {t.expected > 0 && (
                <div className="h-2.5 overflow-hidden rounded-full bg-destructive/70" role="img" aria-label={`${pct}% collected`}>
                  <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              )}
              {(t.arrears > 0 || t.early > 0) && (
                <p className="text-sm text-muted-foreground">
                  Also knocked off in this period: <span className="font-medium text-foreground">{cur} {money(t.arrears)}</span> on
                  documents due earlier, and <span className="font-medium text-foreground">{cur} {money(t.early)}</span> paid before
                  the due date. All settled in the period: <span className="font-medium text-foreground">{cur} {money(t.inPeriod)}</span>.
                </p>
              )}

              {clientRows.some((c) => c.expected) && (
                <Card>
                  <CardHeader><CardTitle className="text-base">By client ({cur})</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Client</TableHead>
                        <TableHead className="text-right">Expected</TableHead>
                        <TableHead className="text-right">Received</TableHead>
                        <TableHead className="text-right">Gap</TableHead>
                        <TableHead className="text-right">Collected</TableHead>
                        <TableHead className="text-right">Avg days late</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {clientRows.filter((c) => c.expected).map((c) => (
                          <TableRow key={c.clientId}>
                            <TableCell className="font-medium">{c.clientName}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(c.expected)}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(c.received)}</TableCell>
                            <TableCell className={`text-right tabular-nums ${c.gap > 0.005 ? "text-destructive" : ""}`}>{money(c.gap)}</TableCell>
                            <TableCell className="text-right">{c.collectedPct != null ? `${Math.round(c.collectedPct)}%` : "—"}</TableCell>
                            <TableCell className="text-right">{c.avgDaysLate ?? "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}

              {gaps.length > 0 && (
                <Card>
                  <CardHeader><CardTitle className="text-base">Where the {cur} gap is</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Document</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead>Due</TableHead>
                        <TableHead className="text-right">Expected</TableHead>
                        <TableHead className="text-right">Received</TableHead>
                        <TableHead className="text-right">Gap</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {gaps.map((r) => (
                          <TableRow key={`${r.documentType}-${r.id}`}>
                            <TableCell className="font-medium"><Link href={r.link} className="hover:underline">{r.number}</Link></TableCell>
                            <TableCell>{r.clientName}</TableCell>
                            <TableCell title={r.dueEstimated ? "No due date: its date plus the client's payment terms" : undefined}>
                              {nice(r.dueDate)}{r.dueEstimated ? " *" : ""}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{money(r.expected)}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(r.received)}</TableCell>
                            <TableCell className="text-right tabular-nums text-destructive">{money(r.gap)}</TableCell>
                            <TableCell><Badge variant={r.status === "Part paid" ? "secondary" : "outline"}>{r.status}</Badge></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {gaps.some((r) => r.dueEstimated) && (
                      <p className="mt-2 text-xs text-muted-foreground">* No due date on the document: its date plus the client's payment terms.</p>
                    )}
                  </CardContent>
                </Card>
              )}

              {other.length > 0 && (
                <Card>
                  <CardHeader><CardTitle className="text-base">Other money knocked off in the period ({cur})</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Document</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead>Why</TableHead>
                        <TableHead>Due</TableHead>
                        <TableHead className="text-right">Received</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {other.map((r) => (
                          <TableRow key={`${r.documentType}-${r.id}`}>
                            <TableCell className="font-medium"><Link href={r.link} className="hover:underline">{r.number}</Link></TableCell>
                            <TableCell>{r.clientName}</TableCell>
                            <TableCell>{r.kind}</TableCell>
                            <TableCell>{nice(r.dueDate)}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(r.received)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
