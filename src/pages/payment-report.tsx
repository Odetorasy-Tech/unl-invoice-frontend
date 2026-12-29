// Payment report: every payment in a period (by date paid), with what was paid and what the
// clients withheld (VAT, WHT, NCD, other), per payment ID and in total per currency.
// Payments recorded straight on a document (no payment ID) are listed too, so totals are complete.
import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { ChevronRight, Download, Printer } from "lucide-react";
import { paymentReportExcelUrl, useListClients, usePaymentReport, type PaymentReportFilters } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { companyNow } from "@/lib/business";
import { currencySymbol, fmtMoney } from "@/lib/invoice-utils";
import { printPage } from "@/lib/print";
import { cn } from "@/lib/utils";
import { AMOUNT_COLUMNS, Tile } from "@/pages/payment-detail";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const pretty = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");

export default function PaymentReportPage() {
  const [, setLocation] = useLocation();
  const today = new Date();
  // default: this month so far
  const [f, setF] = useState<PaymentReportFilters>({
    from: iso(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: iso(today),
    clientId: "ALL",
    currency: "ALL",
  });
  const set = (k: keyof PaymentReportFilters, v: string) => setF((x) => ({ ...x, [k]: v }));
  const { data, isLoading, isError, isFetching } = usePaymentReport(f);
  const { data: clientsData } = useListClients();
  const clients = useMemo(() => (Array.isArray(clientsData) ? clientsData : []), [clientsData]);
  const clientLabel = f.clientId && f.clientId !== "ALL" ? clients.find((c) => String(c.id) === f.clientId)?.code ?? "" : "All clients";
  const currencies = Object.entries(data?.totals ?? {});

  return (
    <div className="flex flex-col gap-6">
      <div className="hidden print:block">
        <p className="text-title font-semibold">{companyNow().legalName}</p>
        <p className="text-label">
          Payment report · {pretty(f.from)} to {pretty(f.to)} · {clientLabel}{f.currency !== "ALL" ? ` · ${f.currency}` : ""} · printed {new Date().toLocaleDateString("en-GB")}
        </p>
      </div>

      <header className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-heading font-semibold">Payment <span className="font-accent text-primary">report</span></h1>
          <p className="mt-1 text-body text-muted-foreground">What came in and what clients withheld, by payment ID. Dates are when each document was paid.</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="outline" className="gap-2" onClick={printPage} disabled={!data}><Printer className="h-4 w-4" /> Print</Button>
          <Button asChild className="gap-2 bg-brand text-brand-foreground hover:bg-brand/90">
            <a href={paymentReportExcelUrl(f)}><Download className="h-4 w-4" /> Excel</a>
          </Button>
        </div>
      </header>

      <section aria-label="Filters" className="grid-12 rounded-[1.25rem] border border-card-border bg-card p-4 print:hidden">
        <div className="col-span-6 space-y-1.5 md:col-span-3">
          <Label htmlFor="pr-from">Paid from</Label>
          <Input id="pr-from" type="date" value={f.from ?? ""} onChange={(e) => set("from", e.target.value)} />
        </div>
        <div className="col-span-6 space-y-1.5 md:col-span-3">
          <Label htmlFor="pr-to">to</Label>
          <Input id="pr-to" type="date" value={f.to ?? ""} onChange={(e) => set("to", e.target.value)} />
        </div>
        <div className="col-span-7 space-y-1.5 md:col-span-4">
          <Label>Client</Label>
          <Select value={f.clientId} onValueChange={(v) => set("clientId", v)}>
            <SelectTrigger aria-label="Client"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All clients</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.code} · {c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-5 space-y-1.5 md:col-span-2">
          <Label>Currency</Label>
          <Select value={f.currency} onValueChange={(v) => set("currency", v)}>
            <SelectTrigger aria-label="Currency"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Both</SelectItem>
              <SelectItem value="NGN">NGN</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </section>

      {isError && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-body text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          The report could not load. Check the dates and try again.
        </p>
      )}

      {isLoading ? (
        <Skeleton className="h-32 rounded-[1.25rem]" />
      ) : (
        currencies.map(([cur, t]) => {
          const m = (n: number) => `${currencySymbol(cur)}${fmtMoney(n)}`;
          return (
            <section key={cur} aria-label={`${cur} totals`} className="space-y-2">
              <p className="text-label text-muted-foreground">{cur} · {t.count} payment{t.count === 1 ? "" : "s"}</p>
              <div className="stagger grid-12">
                <div className="col-span-12 md:col-span-4"><Tile lead label="Total paid" value={m(t.gross)} hint="gross settled" /></div>
                <div className="col-span-12 sm:col-span-6 md:col-span-4"><Tile lead label="Total deductions" value={m(t.totalDeductions)} hint="VAT + WHT + NCD + other" /></div>
                <div className="col-span-12 sm:col-span-6 md:col-span-4"><Tile lead tone="in" label="Net received" value={m(t.net)} /></div>
                <div className="col-span-6 md:col-span-3"><Tile label="VAT deducted" value={m(t.vat)} /></div>
                <div className="col-span-6 md:col-span-3"><Tile label="WHT" value={m(t.wht)} /></div>
                <div className="col-span-6 md:col-span-3"><Tile label="NCD" value={m(t.ncd)} /></div>
                <div className="col-span-6 md:col-span-3"><Tile label="Other" value={m(t.otherDeductions)} hint="cabotage, bank charges" /></div>
              </div>
            </section>
          );
        })
      )}

      <section aria-label="Payments" aria-busy={isFetching} className="overflow-hidden rounded-[1.25rem] border border-card-border bg-card print:rounded-none print:border-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-body">
            <thead className="bg-muted/50 text-left text-caption text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Payment</th>
                <th className="px-3 py-2.5 font-medium">Client</th>
                <th className="px-3 py-2.5 font-medium">Documents</th>
                {AMOUNT_COLUMNS.map((c) => <th key={c.key} className="px-3 py-2.5 text-right font-medium">{c.label}</th>)}
                <th className="w-8 print:hidden"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody className="stagger-fast divide-y divide-border">
              {(data?.payments ?? []).map((g) => (
                <tr
                  key={g.key}
                  className={cn("nudge-on-hover", g.receiptId && "cursor-pointer hover:bg-muted/40")}
                  onClick={() => g.receiptId && setLocation(`/payments/${g.receiptId}`)}
                >
                  <td className="px-4 py-3">
                    {g.receiptId ? (
                      <Link href={`/payments/${g.receiptId}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">{g.paymentId}</Link>
                    ) : (
                      <span className="text-muted-foreground">On the document</span>
                    )}
                    <p className="mt-0.5 text-caption text-muted-foreground">
                      {pretty(g.date)}{g.bankReference ? ` · ${g.bankReference}` : ""}{g.adviceNumbers ? ` · PA ${g.adviceNumbers}` : ""}
                    </p>
                  </td>
                  <td className="px-3 py-3" title={g.clientName}>{g.clientCode || g.clientName}</td>
                  <td className="max-w-[16rem] px-3 py-3 text-label text-muted-foreground">{g.documents}</td>
                  {AMOUNT_COLUMNS.map((c) => (
                    <td key={c.key} className={cn("px-3 py-3 text-right", c.key === "net" && "font-medium")}>
                      {c.key === "gross" && <span className="text-caption text-muted-foreground">{g.currency} </span>}
                      {fmtMoney(g.totals[c.key])}
                    </td>
                  ))}
                  <td className="pr-3 text-muted-foreground print:hidden">{g.receiptId && <ChevronRight className="nudge h-4 w-4" aria-hidden />}</td>
                </tr>
              ))}
              {data && data.payments.length === 0 && (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-muted-foreground">No payments in this period. Change the dates or the client.</td></tr>
              )}
            </tbody>
            {currencies.length > 0 && (
              <tfoot className="border-t-2 border-border font-semibold">
                {currencies.map(([cur, t]) => (
                  <tr key={cur}>
                    <td className="px-4 py-3" colSpan={3}>Total {cur} · {t.count} payment{t.count === 1 ? "" : "s"}</td>
                    {AMOUNT_COLUMNS.map((c) => <td key={c.key} className="px-3 py-3 text-right">{fmtMoney(t[c.key])}</td>)}
                    <td className="print:hidden" />
                  </tr>
                ))}
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}
