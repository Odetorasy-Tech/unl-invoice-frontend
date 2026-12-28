// On a WCC's page: its SEs, the reconciliation (invoiced SE value against the WCC value),
// excess generated and where it was used.
import { useState } from "react";
import { Link } from "wouter";
import { ArrowRightLeft, Plus, Trash2 } from "lucide-react";
import {
  apiErrorMessage,
  useDeleteWccExcess,
  useWccServiceEntries,
  type ServiceEntry,
} from "@/api-client";
import { ReconcileDocPanel } from "@/components/reconcile-doc";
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
  const reconcileHref = `/reconcile?kind=WCC&id=${wccId}`;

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
        {rec && <ReconcileDocPanel view={rec} />}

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
                <Button aria-label="Delete" variant="ghost" size="icon" className="h-7 w-7" onClick={() => undo(a.id, `${a.currency} ${money(a.amount)} goes back to this WCC's free excess.`)}>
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
