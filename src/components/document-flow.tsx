// Document flow: WCC / pro forma -> SE -> invoice -> posted to SAP -> sent -> payment advice -> receipt -> paid.
// One row per invoice; each step is ticked with its date and reference, or shown as waiting.
import { Link } from "wouter";
import { Check, Circle, GitBranch } from "lucide-react";
import { useDocumentFlow, type FlowInvoice, type FlowKind, type FlowStep } from "@/api-client";
import { docLabel } from "@/lib/wcc-label";
import { DetailCard } from "@/components/detail-ui";
import { Skeleton } from "@/components/ui/skeleton";

function Step({ s, first }: { s: FlowStep; first?: boolean }) {
  const body = (
    <div className={`min-w-[120px] rounded-lg border px-2 py-1.5 text-xs ${s.done ? "border-emerald-200 bg-emerald-50 dark:bg-emerald-500/15 dark:border-emerald-500/30" : "bg-muted/30 text-muted-foreground"}`}>
      <div className="flex items-center gap-1 font-medium">
        {s.done ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Circle className="h-3 w-3" />}
        {s.label}
      </div>
      {s.ref && <div className="truncate font-mono" title={s.ref}>{s.ref}</div>}
      {s.date && <div>{s.date}</div>}
      {s.note && <div className="text-amber-700">{s.note}</div>}
    </div>
  );
  return (
    <div className="flex items-center">
      {!first && <div className="h-px w-3 bg-border" />}
      {s.href ? <Link href={s.href} className="hover:opacity-80">{body}</Link> : body}
    </div>
  );
}

function InvoiceRow({ inv, lead }: { inv: FlowInvoice; lead: FlowStep[] }) {
  return (
    <div className="flex flex-wrap items-center gap-y-2 overflow-x-auto pb-1">
      {[...lead, ...inv.steps].map((s, i) => <Step key={`${s.key}${i}`} s={s} first={i === 0} />)}
    </div>
  );
}

export function DocumentFlowCard({ kind, id }: { kind: FlowKind; id: number }) {
  const { data, isLoading } = useDocumentFlow(kind, id);
  const origin: FlowStep | null = data?.origin
    ? { key: "ORIGIN", label: data.origin.kind === "WCC" ? "WCC" : "Pro forma", done: true, date: data.origin.date,
        ref: docLabel(data.origin), href: data.origin.href, note: data.origin.sent ? `Sent ${data.origin.sent}` : null }
    : null;
  const rows = data
    ? [
        ...data.ses.flatMap((se) => {
          const seStep: FlowStep = { key: "SE", label: "SE", done: true, date: se.date, ref: se.number, href: se.href, note: null };
          const lead = [...(origin ? [origin] : []), seStep];
          return se.invoices.length
            ? se.invoices.map((inv) => ({ key: `${inv.documentType}${inv.id}`, lead, inv }))
            : [{ key: `se${se.id}`, lead, inv: null as FlowInvoice | null }];
        }),
        ...data.loose.map((inv) => ({ key: `${inv.documentType}${inv.id}`, lead: origin ? [origin] : [], inv })),
      ]
    : [];

  return (
    <DetailCard title="Document flow" icon={<GitBranch className="h-4 w-4 text-muted-foreground" />}
      description="WCC or pro forma, SE, invoice, SAP, sent, payment advice, receipt, paid.">
      {isLoading || !data ? (
        <Skeleton className="h-20" />
      ) : rows.length === 0 ? (
        <div className="space-y-2">
          {origin && <div className="flex"><Step s={origin} first /></div>}
          <p className="text-sm text-muted-foreground">No SE or invoice yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) =>
            r.inv ? (
              <InvoiceRow key={r.key} inv={r.inv} lead={r.lead} />
            ) : (
              <div key={r.key} className="flex flex-wrap items-center">
                {r.lead.map((s, i) => <Step key={i} s={s} first={i === 0} />)}
                <div className="flex items-center"><div className="h-px w-3 bg-border" />
                  <span className="text-xs text-muted-foreground">not invoiced yet</span></div>
              </div>
            ),
          )}
        </div>
      )}
    </DetailCard>
  );
}
