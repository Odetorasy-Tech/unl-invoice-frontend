// On a WCC's page: its SEs, how much of the WCC is covered (reconciled), and any excess
// (SEs above the WCC value). Covering is done on the Reconcile page.
import { useState } from "react";
import { Link } from "wouter";
import { ArrowRightLeft, Plus, Trash2 } from "lucide-react";
import {
  COVER_STATUS_STYLE,
  apiErrorMessage,
  useDeleteWccExcess,
  useWccServiceEntries,
  type ServiceEntry,
} from "@/api-client";
import { SeDialog } from "@/components/se-dialog";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function WccServiceEntries({ wccId }: { wccId: number; clientId?: number }) {
  const { data, isLoading } = useWccServiceEntries(wccId);
  const removeApp = useDeleteWccExcess();
  const [editing, setEditing] = useState<ServiceEntry | null>(null);
  const [adding, setAdding] = useState(false);

  if (isLoading || !data) return null;
  const { summary } = data;
  const currencies = (["USD", "NGN"] as const).filter(
    (c) => summary[c].wcc > 0 || summary[c].se > 0 || summary[c].coveredIn > 0,
  );
  const rec = data.reconcile;
  const firstSe = data.serviceEntries[0];
  const reconcileHref = firstSe ? `/reconcile?se=${firstSe.id}` : "/reconcile";

  const undo = async (id: number, label: string) => {
    if (!(await confirmDialog({ title: "Undo this?", description: label, confirmText: "Undo", destructive: true }))) return;
    try {
      await removeApp.mutateAsync(id);
    } catch (err) {
      errorDialog({ title: "Not undone", message: apiErrorMessage(err) });
    }
  };

  return (
    <Card>
      <CardHeader className="border-b flex flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Service entries (SE)</CardTitle>
          <CardDescription className="text-xs">SEs raised from this WCC, and the invoices billed on each.</CardDescription>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href={reconcileHref}>
              <ArrowRightLeft className="mr-2 h-4 w-4" /> Reconcile
            </Link>
          </Button>
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-4 w-4" /> Add SE
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-4 space-y-4">
        {rec && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Reconciliation:</span>
            <Badge variant="outline" className={COVER_STATUS_STYLE[rec.status] ?? ""}>{rec.statusLabel}</Badge>
            {rec.status === "COVERED_BY_EXCESS" && <span className="text-xs text-muted-foreground">Paid on arrival, no invoice expected.</span>}
          </div>
        )}
        {currencies.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {currencies.map((c) => {
              const s = summary[c];
              return (
                <div key={c} className="rounded-lg border p-3 text-sm space-y-1">
                  <div className="flex justify-between"><span className="text-muted-foreground">WCC value</span><span className="font-mono">{c} {money(s.wcc)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">SEs</span><span className="font-mono">{c} {money(s.se)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Covered (reconciled)</span><span className="font-mono">{c} {money(s.covered)}</span></div>
                  {s.coveredIn > 0 && (
                    <div className="flex justify-between"><span className="text-muted-foreground">of which by other SEs' excess</span><span className="font-mono">{c} {money(s.coveredIn)}</span></div>
                  )}
                  <div className="flex justify-between font-medium">
                    <span>Still to cover</span>
                    <span className="font-mono">{c} {money(s.remaining)}</span>
                  </div>
                  {s.excess > 0 && (
                    <div className="flex justify-between text-amber-700">
                      <span>Excess (SEs above WCC, once covered)</span>
                      <span className="font-mono">{c} {money(s.excess)}{s.appliedOut > 0 ? ` · ${money(s.available)} free` : ""}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SE number</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Invoices</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.serviceEntries.length === 0 && (
              <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground py-6">No SE yet. Click Add SE.</TableCell></TableRow>
            )}
            {data.serviceEntries.map((se) => (
              <TableRow key={se.id} className="cursor-pointer" onClick={() => setEditing(se)}>
                <TableCell className="font-mono font-medium">{se.seNumber}</TableCell>
                <TableCell className="text-right font-mono text-sm whitespace-nowrap">
                  {[
                    (se.effectiveUsd ?? se.amountUsd) != null ? `USD ${money((se.effectiveUsd ?? se.amountUsd)!)}` : "",
                    (se.effectiveNgn ?? se.amountNgn) != null ? `NGN ${money((se.effectiveNgn ?? se.amountNgn)!)}` : "",
                  ].filter(Boolean).join(" · ") || "—"}
                  {se.amountFromInvoices && <span className="block text-[11px] text-muted-foreground">from its invoices, before VAT</span>}
                </TableCell>
                <TableCell className="text-sm">
                  {se.invoices.length === 0 ? (
                    <Badge variant="outline">Not invoiced</Badge>
                  ) : (
                    se.invoices.map((i, n) => (
                      <span key={`${i.documentType}:${i.id}`}>
                        {n > 0 && ", "}
                        <Link
                          href={i.documentType === "INVOICE" ? `/invoices/${i.id}` : `/location-invoices/${i.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono text-primary hover:underline"
                        >
                          {i.invoiceNumber}
                        </Link>
                      </span>
                    ))
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {rec && rec.coverages.length > 0 && (
          <div className="space-y-1 text-sm">
            <p className="font-medium">Reconciliation history</p>
            {rec.coverages.map((c) => (
              <div key={c.id} className={c.reversedAt ? "line-through opacity-60" : ""}>
                <Badge variant="outline" className="mr-2">{c.kind === "DIRECT" ? "Own SE" : "Excess"}</Badge>
                SE <Link href={`/reconcile?se=${c.seId}`} className="font-mono text-primary hover:underline">{c.seNumber}</Link>{" "}
                {c.seCurrency} {money(c.seAmount)}
                {c.seCurrency !== c.wccCurrency && ` = ${c.wccCurrency} ${money(c.wccAmount)} at ${money(c.fxRate ?? 0)}`}
                <span className="text-muted-foreground"> · {new Date(c.createdAt).toLocaleDateString()}</span>
                {c.note ? <span className="text-muted-foreground"> · {c.note}</span> : null}
              </div>
            ))}
          </div>
        )}

        {(data.excessUsed.length > 0 || data.excessReceived.length > 0) && (
          <div className="space-y-1 text-sm">
            <p className="font-medium">Excess moved (old records)</p>
            {data.excessUsed.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2">
                <span>
                  {a.currency} {money(a.amount)} used on{" "}
                  <Link href={`/wcc/${a.toWccId}`} className="text-primary hover:underline">{a.toWccNumber}</Link>
                  {a.note ? <span className="text-muted-foreground"> — {a.note}</span> : null}
                </span>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => undo(a.id, `${a.currency} ${money(a.amount)} goes back to this WCC's free excess.`)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {data.excessReceived.map((a) => (
              <div key={a.id}>
                {a.currency} {money(a.amount)} received from{" "}
                <Link href={`/wcc/${a.fromWccId}`} className="text-primary hover:underline">{a.fromWccNumber}</Link>
                {a.note ? <span className="text-muted-foreground"> — {a.note}</span> : null}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <SeDialog open={adding} onOpenChange={setAdding} wccId={wccId} />
      <SeDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} entry={editing} />

    </Card>
  );
}
