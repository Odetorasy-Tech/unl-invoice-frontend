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
type Money = { diffUSD: number | null; diffNGN: number | null; diffUsdInNgn: number | null; combinedNgn: number | null };
/** WCC and SE values in both currencies: a dual-currency line is one row */
type Values = { wccUSD: number | null; wccNGN: number | null; seUSD: number | null; seNGN: number | null };
type MainRow = Money & Values & { sn: number; description: string };
type DocTable = {
  docKind: string; docLabel: string; clientName: string; link: string; rate: number | null;
  rows: MainRow[]; total: Money & Values; used: Money; available: Money; hasUsed: boolean;
};
type Grand = Money & Values & { available: number };
type Report = { totals: Record<string, Totals>; rows: Row[]; tables: DocTable[]; grand: Grand };

const ngn = (n: number | null | undefined) => (n == null ? "—" : `₦${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const usd = (n: number | null | undefined) => (n == null ? "—" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** The main table: ONE table for every WCC. Bold job-description row, its lines, a thick line between WCCs. */
function MainTable({ data }: { data: Report }) {
  let n = 0;
  const used: Money = { diffUSD: 0, diffNGN: 0, diffUsdInNgn: 0, combinedNgn: 0 };
  for (const t of data.tables) for (const k of Object.keys(used) as (keyof Money)[]) used[k] = (used[k] ?? 0) + (t.used[k] ?? 0);
  const anyUsed = Object.values(used).some((v) => Math.abs(v ?? 0) > 1);
  const g = data.grand;
  const num = "text-right font-mono text-sm whitespace-nowrap";
  const cells = (m: Money, bold = false) => (
    <>
      <TableCell className={`${num} ${bold ? "font-semibold" : ""}`}>{usd(m.diffUSD)}</TableCell>
      <TableCell className={`${num} ${bold ? "font-semibold" : ""}`}>{ngn(m.diffNGN)}</TableCell>
      <TableCell className={`${num} ${bold ? "font-semibold" : ""}`}>{ngn(m.diffUsdInNgn)}</TableCell>
      <TableCell className={`${num} font-semibold text-destructive`}>{ngn(m.combinedNgn)}</TableCell>
    </>
  );
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Excess by WCC line</CardTitle></CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead className="w-12">S/N</TableHead>
            <TableHead className="min-w-[14rem]">Service description</TableHead>
            <TableHead className="text-right">WCC value USD</TableHead>
            <TableHead className="text-right">WCC value NGN</TableHead>
            <TableHead className="text-right">SE value USD</TableHead>
            <TableHead className="text-right">SE value NGN</TableHead>
            <TableHead className="text-right">Difference USD</TableHead>
            <TableHead className="text-right">Difference NGN</TableHead>
            <TableHead className="text-right">USD in NGN</TableHead>
            <TableHead className="text-right">Combined NGN</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {data.tables.map((t, i) => [
              <TableRow key={`h${i}`} className={`bg-muted/60 hover:bg-muted/60 ${i > 0 ? "border-t-2 border-t-foreground/70" : ""}`}>
                <TableCell />
                <TableCell colSpan={9} className="font-semibold">
                  <Link href={t.link} className="hover:underline">{t.docKind === "WCC" ? "" : "Pro forma: "}{t.docLabel}</Link>
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {t.clientName} · {t.rate ? `rate ${t.rate.toLocaleString("en-US", { minimumFractionDigits: 2 })} to $1` : "no exchange rate set"}
                  </span>
                </TableCell>
              </TableRow>,
              ...t.rows.map((r) => {
                n += 1;
                return (
                  <TableRow key={`${i}-${r.sn}`}>
                    <TableCell className="text-muted-foreground">{n}</TableCell>
                    <TableCell className="font-medium">{r.description}</TableCell>
                    <TableCell className={num}>{usd(r.wccUSD)}</TableCell>
                    <TableCell className={num}>{ngn(r.wccNGN)}</TableCell>
                    <TableCell className={num}>{usd(r.seUSD)}</TableCell>
                    <TableCell className={num}>{ngn(r.seNGN)}</TableCell>
                    {cells(r)}
                  </TableRow>
                );
              }),
            ])}
            <TableRow className="border-t-2 border-t-foreground hover:bg-transparent">
              <TableCell />
              <TableCell className="font-semibold">Total</TableCell>
              <TableCell className={`${num} font-semibold`}>{usd(g.wccUSD)}</TableCell>
              <TableCell className={`${num} font-semibold`}>{ngn(g.wccNGN)}</TableCell>
              <TableCell className={`${num} font-semibold`}>{usd(g.seUSD)}</TableCell>
              <TableCell className={`${num} font-semibold`}>{ngn(g.seNGN)}</TableCell>
              {cells(g, true)}
            </TableRow>
            {anyUsed && (
              <>
                <TableRow className="hover:bg-transparent">
                  <TableCell /><TableCell className="font-semibold">Less: excess already used on other documents</TableCell>
                  <TableCell /><TableCell /><TableCell /><TableCell />{cells(used, true)}
                </TableRow>
                <TableRow className="hover:bg-transparent">
                  <TableCell /><TableCell className="font-semibold">Excess still available</TableCell>
                  <TableCell /><TableCell /><TableCell /><TableCell />
                  {cells({ diffUSD: (g.diffUSD ?? 0) - (used.diffUSD ?? 0), diffNGN: (g.diffNGN ?? 0) - (used.diffNGN ?? 0),
                    diffUsdInNgn: (g.diffUsdInNgn ?? 0) - (used.diffUsdInNgn ?? 0), combinedNgn: (g.combinedNgn ?? 0) - (used.combinedNgn ?? 0) }, true)}
                </TableRow>
              </>
            )}
          </TableBody>
        </Table>
        <p className="mt-2 text-xs text-muted-foreground">A line in both currencies is one row with its USD and NGN values. USD is turned into NGN at each WCC's rate. Difference = what the SE invoices billed on the line minus the WCC value of the line.</p>
      </CardContent>
    </Card>
  );
}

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

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : isError || !data ? (
        <p className="text-sm text-destructive">Could not load the report.</p>
      ) : curs.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No excess left in this selection: nothing billed above the WCC, or it has all been used.</CardContent></Card>
      ) : (
        <>
        {data.tables.length > 0 && <MainTable data={data} />}
        <details className="rounded-xl border p-3">
        <summary className="cursor-pointer text-sm font-medium">Line detail, in units (for us only)</summary>
        <div className="mt-3 space-y-4">
        {curs.map((c) => {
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
        })}
        </div>
        </details>
        </>
      )}
    </div>
  );
}
