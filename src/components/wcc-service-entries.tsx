// On a WCC's page: its SEs, the reconciliation (invoiced SE value against the WCC value),
// excess generated and where it was used. SEs can be added, edited, or an SE already in the
// app (not linked yet) can be linked to this WCC from here.
import { useState } from "react";
import { Link } from "wouter";
import { ArrowRightLeft, Link2, Plus, Trash2 } from "lucide-react";
import {
  apiErrorMessage,
  useDeleteWccExcess,
  useLinkSe,
  useServiceEntries,
  useWccServiceEntries,
  type ServiceEntry,
} from "@/api-client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { ReconcileDocPanel } from "@/components/reconcile-doc";
import { SeDialog } from "@/components/se-dialog";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function LinkExistingSe({ wccId, clientId, open, onOpenChange }: { wccId: number; clientId?: number; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [q, setQ] = useState("");
  const { data, isLoading } = useServiceEntries({ filter: "no_wcc", clientId, q: q.trim() || undefined });
  const link = useLinkSe();
  const { toast } = useToast();
  const pick = async (se: ServiceEntry) => {
    try {
      await link.mutateAsync({ seId: se.id, kind: "WCC", id: wccId });
      toast({ title: `SE ${se.seNumber} linked to this WCC` });
      onOpenChange(false);
    } catch (err) {
      errorDialog({ title: "Not linked", message: apiErrorMessage(err) });
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Link an existing SE</DialogTitle>
          <DialogDescription>SEs of this client that are not linked to a WCC or pro forma yet.</DialogDescription>
        </DialogHeader>
        <Input placeholder="SE number or PO" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="max-h-[50vh] space-y-2 overflow-y-auto">
          {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {!isLoading && (data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No unlinked SE for this client. Use Add SE.</p>}
          {(data ?? []).map((se) => (
            <div key={se.id} className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm">
              <div>
                <span className="font-mono font-medium">{se.seNumber}</span>
                <span className="text-muted-foreground">{se.poNumber ? ` · PO ${se.poNumber}` : ""}{se.seDate ? ` · ${se.seDate}` : ""}</span>
              </div>
              <Button size="sm" variant="outline" onClick={() => pick(se)} disabled={link.isPending}>Link</Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function WccServiceEntries({ wccId, clientId }: { wccId: number; clientId?: number }) {
  const { data, isLoading } = useWccServiceEntries(wccId);
  const removeApp = useDeleteWccExcess();
  const [editing, setEditing] = useState<ServiceEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);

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
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href={reconcileHref}>
              <ArrowRightLeft className="mr-2 h-4 w-4" /> Reconcile
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setLinking(true)}>
            <Link2 className="mr-2 h-4 w-4" /> Link existing SE
          </Button>
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-4 w-4" /> Add SE
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-4 space-y-4">
        {rec ? (
          <ReconcileDocPanel view={rec} onEditSe={(id) => setEditing(data.serviceEntries.find((x) => x.id === id) ?? null)} />
        ) : data.serviceEntries.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No SE yet. Add one, or link an SE already in the app.</p>
        ) : null}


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
      <LinkExistingSe wccId={wccId} clientId={clientId} open={linking} onOpenChange={setLinking} />
      <SeDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} entry={editing} />

    </Card>
  );
}
