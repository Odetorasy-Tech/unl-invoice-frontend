// Reports > SE excess: every SE that billed more than its WCC or pro forma, line by line in units
// (units on the WCC, units on the SE, extra units x rate), each currency on its own.
import { useState } from "react";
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

type Row = {
  clientName: string; docKind: string; docId: number; docNumber: string; docTitle: string; docLabel: string; link: string;
  seId: number; seNumber: string; invoiceNumber: string; component: string; reasonLabel: string; currency: "USD" | "NGN";
  unit: string; allowedQty: number | null; billedQty: number | null; excessQty: number | null; unitRate: number | null;
  amount: number; note: string; status: "Logged" | "Suggested" | "No line details";
  seExcess?: number; seAvailable?: number;
};
type Totals = { excess: number; available: number; used: number; logged: number; lines: number; notExplained: number; ses: number };
type Report = { totals: Record<string, Totals>; rows: Row[] };

const SYM = { USD: "$", NGN: "₦" } as const;
const money = (c: "USD" | "NGN", n: number | null) =>
  n == null ? "—" : `${SYM[c]}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qty = (n: number | null) => (n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 4 }));

export function ExcessReportTab() {
  const [clientId, setClientId] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [currency, setCurrency] = useState("all");
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];
  const qs = new URLSearchParams({
    ...(clientId !== "all" ? { clientId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}),
    ...(currency !== "all" ? { currency } : {}),
  }).toString();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["excess-report", qs],
    queryFn: () => customFetch<Report>(`/api/reports/excess${qs ? `?${qs}` : ""}`),
  });
  const curs = Object.keys(data?.totals ?? {}).sort() as ("USD" | "NGN")[];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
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
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="xs-from">SE date from</Label>
          <Input id="xs-from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="xs-to">To</Label>
          <Input id="xs-to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Currency</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Both</SelectItem><SelectItem value="USD">USD</SelectItem><SelectItem value="NGN">NGN</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2 sm:ml-auto">
          <Button variant="outline" asChild>
            <a href={`/api/reports/excess?${qs}${qs ? "&" : ""}format=pdf`} target="_blank" rel="noreferrer"><Printer className="mr-2 h-4 w-4" /> PDF</a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/reports/excess?${qs}${qs ? "&" : ""}format=xlsx`}><FileDown className="mr-2 h-4 w-4" /> Excel</a>
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Excess still available (not yet used on another WCC or pro forma), line by line: units on the WCC, units on the SE, and extra units × rate.
        Logged = a reason was recorded on Reconcile. Suggested = worked out from the lines.
      </p>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : isError || !data ? (
        <p className="text-sm text-destructive">Could not load the report.</p>
      ) : curs.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No excess left in this selection: nothing billed above the WCC, or it has all been used.</CardContent></Card>
      ) : (
        curs.map((c) => {
          const t = data.totals[c];
          const rows = data.rows.filter((r) => r.currency === c);
          return (
            <section key={c} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Card><CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Available excess ({c})</p>
                  <p className="text-xl font-semibold tabular-nums text-destructive">{money(c, t.available)}</p>
                  <p className="text-xs text-muted-foreground">{t.ses} SE{t.ses === 1 ? "" : "s"}{t.used > 1 ? ` · ${money(c, t.used)} already used` : ""}</p>
                </CardContent></Card>
                <Card><CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Shown line by line</p>
                  <p className="text-xl font-semibold tabular-nums">{money(c, t.lines)}</p>
                  <p className="text-xs text-muted-foreground">{money(c, t.logged)} logged with a reason</p>
                </CardContent></Card>
                <Card><CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Invoices without line details</p>
                  <p className={`text-xl font-semibold tabular-nums ${t.notExplained > 1 ? "text-amber-600 dark:text-amber-400" : ""}`}>{money(c, t.notExplained)}</p>
                </CardContent></Card>
              </div>
              <Card>
                <CardHeader><CardTitle className="text-base">{c} excess, line by line</CardTitle></CardHeader>
                <CardContent className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>WCC (job description)</TableHead>
                      <TableHead>SE</TableHead>
                      <TableHead>Component</TableHead>
                      <TableHead className="text-right">Units on WCC</TableHead>
                      <TableHead className="text-right">Units on SE</TableHead>
                      <TableHead className="text-right">Extra × rate</TableHead>
                      <TableHead className="text-right">Excess</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {rows.map((r, i) => (
                        <TableRow key={i}>
                          <TableCell>
                            <Link href={r.link} className="font-medium text-primary hover:underline">{r.docLabel}</Link>
                            <p className="text-xs text-muted-foreground">{r.clientName}</p>
                          </TableCell>
                          <TableCell>
                            <Link href={`/reconcile?se=${r.seId}`} className="whitespace-nowrap font-mono hover:underline">{r.seNumber}</Link>
                            {r.invoiceNumber && <p className="text-xs text-muted-foreground">{r.invoiceNumber}</p>}
                            {r.seAvailable != null && r.seExcess != null && r.seAvailable < r.seExcess - 1 && (
                              <p className="text-xs text-amber-700 dark:text-amber-300">{money(c, r.seAvailable)} of {money(c, r.seExcess)} still free</p>
                            )}
                          </TableCell>
                          <TableCell>
                            <p className="font-medium">{r.component}</p>
                            <p className="text-xs text-muted-foreground">{r.reasonLabel}{r.note ? ` · ${r.note}` : ""}</p>
                          </TableCell>
                          <TableCell className="text-right font-mono text-sm">{qty(r.allowedQty)} {r.allowedQty != null ? r.unit : ""}</TableCell>
                          <TableCell className="text-right font-mono text-sm">{qty(r.billedQty)} {r.billedQty != null ? r.unit : ""}</TableCell>
                          <TableCell className="whitespace-nowrap text-right font-mono text-sm">
                            {r.excessQty != null ? `${qty(r.excessQty)} ${r.unit} × ${money(c, r.unitRate)}` : "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right font-mono text-sm font-semibold text-destructive">{money(c, r.amount)}</TableCell>
                          <TableCell>
                            <Badge variant={r.status === "Logged" ? "secondary" : "outline"}>{r.status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </section>
          );
        })
      )}
    </div>
  );
}
