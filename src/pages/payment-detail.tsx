// One payment (a receipt): its payment ID, what came in, and for each document it settled the
// gross paid and what the client withheld: VAT, WHT, NCD and other deductions (cabotage, bank
// charges or a difference). Printable, and downloadable as Excel.
import { Link, useRoute } from "wouter";
import { Download, FileText, Printer } from "lucide-react";
import { paymentDetailExcelUrl, usePaymentDetail, type PaymentAmounts } from "@/api-client";
import { DetailCard, DetailHeader, Field, FieldGrid, ToneBadge } from "@/components/detail-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { companyNow } from "@/lib/business";
import { currencySymbol, fmtMoney } from "@/lib/invoice-utils";
import { printPage } from "@/lib/print";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = { INVOICE: "Invoice", LOCATION_INVOICE: "Location invoice", DEBIT_NOTE: "Debit note" };
const pretty = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");

/** The amount columns, in the order they are shown everywhere (page, report, Excel). */
export const AMOUNT_COLUMNS: { key: keyof PaymentAmounts; label: string; hint?: string }[] = [
  { key: "gross", label: "Total paid", hint: "gross settled on the documents" },
  { key: "vat", label: "VAT deducted" },
  { key: "wht", label: "WHT" },
  { key: "ncd", label: "NCD" },
  { key: "otherDeductions", label: "Other", hint: "cabotage, bank charges or a difference" },
  { key: "net", label: "Net received" },
];

export function Tile({ label, value, hint, tone, lead }: { label: string; value: string; hint?: string; tone?: "in"; lead?: boolean }) {
  return (
    <div className={cn("flex flex-col justify-between rounded-[1.25rem] border p-4 print:rounded-lg print:p-3", tone === "in" ? "border-accent-2/25 bg-accent-2-soft" : "border-card-border bg-card")}>
      <p className={cn("text-label", tone === "in" ? "text-accent-2" : "text-muted-foreground")}>{label}</p>
      <p className={cn("tabular mt-2 font-semibold", lead ? "text-figure" : "text-title", tone === "in" && "text-accent-2")}>{value}</p>
      {hint && <p className="mt-1 text-caption text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function PaymentDetailPage() {
  const [, params] = useRoute("/payments/:id");
  const id = Number(params?.id) || 0;
  const { data, isLoading, isError } = usePaymentDetail(id);

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-12 w-72 rounded-xl" />
        <Skeleton className="h-32 rounded-[1.25rem]" />
        <Skeleton className="h-64 rounded-[1.25rem]" />
      </div>
    );
  }
  if (isError || !data) {
    return <p role="alert" className="rounded-2xl border border-border bg-card p-6 text-body">This payment could not be found. It may have been deleted.</p>;
  }

  const cur = data.currency;
  const m = (n: number) => `${currencySymbol(cur)}${fmtMoney(n)}`;
  const t = data.totals;
  const knockedOff = data.status === "ALLOCATED";
  const advice = data.advices.map((a) => (a.clientAdviceNumber ? `${a.clientAdviceNumber} (${a.internalId})` : a.internalId)).join(", ") || data.paymentAdviceNumber || "–";

  return (
    <div className="flex flex-col gap-6">
      {/* print only: who and what this sheet is */}
      <div className="hidden print:block">
        <p className="text-title font-semibold">{companyNow().legalName}</p>
        <p className="text-label">Payment record {data.internalId} · printed {new Date().toLocaleDateString("en-GB")}</p>
      </div>

      <DetailHeader
        backHref="/receive-payment"
        backLabel="Back to payments"
        title={data.internalId}
        badges={knockedOff ? <ToneBadge tone="green">Knocked off</ToneBadge> : <ToneBadge tone="amber">Waiting for advice</ToneBadge>}
        subtitle={<>{data.clientCode} – {data.clientName} · received {pretty(data.receivedDate)}</>}
        actions={
          <>
            <Button variant="outline" className="gap-2 print:hidden" onClick={printPage}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button asChild variant="outline" className="gap-2 print:hidden">
              <a href={paymentDetailExcelUrl(id)}><Download className="h-4 w-4" /> Excel</a>
            </Button>
          </>
        }
      />

      <section aria-label="Totals" className="stagger grid-12">
        <div className="col-span-12 md:col-span-4"><Tile lead label="Total paid" value={m(t.gross)} hint="gross settled on the documents" /></div>
        <div className="col-span-12 sm:col-span-6 md:col-span-4"><Tile lead label="Total deductions" value={m(t.totalDeductions)} hint="VAT + WHT + NCD + other" /></div>
        <div className="col-span-12 sm:col-span-6 md:col-span-4"><Tile lead tone="in" label="Net received" value={m(knockedOff ? t.net : data.amount)} /></div>
        <div className="col-span-6 md:col-span-3"><Tile label="VAT deducted" value={m(t.vat)} /></div>
        <div className="col-span-6 md:col-span-3"><Tile label="WHT" value={m(t.wht)} /></div>
        <div className="col-span-6 md:col-span-3"><Tile label="NCD" value={m(t.ncd)} /></div>
        <div className="col-span-6 md:col-span-3"><Tile label="Other" value={m(t.otherDeductions)} hint={t.bankCharges < 0 ? "includes an overpayment" : "cabotage, bank charges"} /></div>
      </section>

      <DetailCard title="Payment">
        <FieldGrid>
          <Field label="Payment ID" mono>{data.internalId}</Field>
          <Field label="Client" hint={data.clientName}>{data.clientCode}</Field>
          <Field label="Date received">{pretty(data.receivedDate)}</Field>
          <Field label="Amount received">{m(data.amount)}</Field>
          <Field label="Bank reference" mono>{data.bankReference || "–"}</Field>
          <Field label="Payment advice">{advice}</Field>
          <Field label="Not yet knocked off">{m(data.unallocated)}</Field>
          {data.notes && <Field label="Notes">{data.notes}</Field>}
        </FieldGrid>
      </DetailCard>

      <DetailCard title="Documents paid" contentClassName="p-0 pt-0">
        {data.lines.length === 0 ? (
          <p className="p-5 text-body text-muted-foreground">
            Not knocked off yet. Once the payment advice comes, knock it off on Receive payment and the documents and deductions show here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-body">
              <thead className="bg-muted/50 text-left text-caption text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Document</th>
                  {AMOUNT_COLUMNS.map((c) => <th key={c.key} className="px-3 py-2.5 text-right font-medium">{c.label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.lines.map((l) => (
                  <tr key={`${l.documentType}-${l.paymentLineId}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-muted-foreground print:hidden" aria-hidden />
                        {l.href ? <Link href={l.href} className="font-medium hover:text-primary hover:underline">{l.documentNumber}</Link> : <span className="font-medium">{l.documentNumber}</span>}
                      </div>
                      <p className="mt-0.5 text-caption text-muted-foreground">{TYPE_LABEL[l.documentType] ?? l.documentType} · paid {pretty(l.paymentDate)}</p>
                    </td>
                    {AMOUNT_COLUMNS.map((c) => <td key={c.key} className={cn("px-3 py-3 text-right", c.key === "net" && "font-medium")}>{fmtMoney(l[c.key])}</td>)}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-border font-semibold">
                <tr>
                  <td className="px-4 py-3">Total ({cur})</td>
                  {AMOUNT_COLUMNS.map((c) => <td key={c.key} className="px-3 py-3 text-right">{fmtMoney(t[c.key])}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </DetailCard>
    </div>
  );
}
