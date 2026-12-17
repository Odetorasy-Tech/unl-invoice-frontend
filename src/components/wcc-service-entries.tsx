// On a WCC's page: its SEs, how much of the WCC they cover, and any excess
// (SEs above the WCC value) that can be applied to another WCC of the same client.
import { useState } from "react";
import { Link } from "wouter";
import { ArrowRightLeft, Loader2, Plus, Trash2 } from "lucide-react";
import {
  apiErrorMessage,
  useApplyWccExcess,
  useDeleteWccExcess,
  useListWccs,
  useWccServiceEntries,
  type ServiceEntry,
} from "@/api-client";
import { SeDialog } from "@/components/se-dialog";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const list = (res: unknown): any[] => (Array.isArray(res) ? res : ((res as any)?.data ?? []));

export function WccServiceEntries({ wccId, clientId }: { wccId: number; clientId?: number }) {
  const { data, isLoading } = useWccServiceEntries(wccId);
  const { data: wccsRes } = useListWccs();
  const apply = useApplyWccExcess();
  const removeApp = useDeleteWccExcess();
  const { toast } = useToast();
  const [editing, setEditing] = useState<ServiceEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const [excessOpen, setExcessOpen] = useState(false);
  const [excess, setExcess] = useState({ toWccId: "", currency: "USD" as "USD" | "NGN", amount: "", note: "" });

  if (isLoading || !data) return null;
  const { summary } = data;
  const currencies = (["USD", "NGN"] as const).filter(
    (c) => summary[c].wcc > 0 || summary[c].se > 0 || summary[c].coveredIn > 0,
  );
  const hasAvailable = currencies.some((c) => summary[c].available > 0);
  const otherWccs = list(wccsRes).filter((w) => w.id !== wccId && (!clientId || w.clientId === clientId));

  const openExcess = () => {
    const cur = currencies.find((c) => summary[c].available > 0) ?? "USD";
    setExcess({ toWccId: "", currency: cur, amount: String(summary[cur].available), note: "" });
    setExcessOpen(true);
  };

  const submitExcess = async () => {
    const amount = Number(excess.amount.replace(/,/g, ""));
    if (!excess.toWccId) return errorDialog({ title: "Pick a WCC", message: "Choose which WCC the excess should cover." });
    if (!amount || amount <= 0) return errorDialog({ title: "Check the amount", message: "Type an amount above 0." });
    try {
      await apply.mutateAsync({ wccId, data: { toWccId: Number(excess.toWccId), currency: excess.currency, amount, note: excess.note } });
      toast({ title: "Excess applied" });
      setExcessOpen(false);
    } catch (err) {
      errorDialog({ title: "Not applied", message: apiErrorMessage(err) });
    }
  };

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
          {hasAvailable && (
            <Button size="sm" variant="outline" onClick={openExcess}>
              <ArrowRightLeft className="mr-2 h-4 w-4" /> Apply excess
            </Button>
          )}
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-4 w-4" /> Add SE
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-4 space-y-4">
        {currencies.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {currencies.map((c) => {
              const s = summary[c];
              return (
                <div key={c} className="rounded-lg border p-3 text-sm space-y-1">
                  <div className="flex justify-between"><span className="text-muted-foreground">WCC value</span><span className="font-mono">{c} {money(s.wcc)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">SEs</span><span className="font-mono">{c} {money(s.se)}</span></div>
                  {s.coveredIn > 0 && (
                    <div className="flex justify-between"><span className="text-muted-foreground">Covered by other WCCs' excess</span><span className="font-mono">{c} {money(s.coveredIn)}</span></div>
                  )}
                  <div className="flex justify-between font-medium">
                    <span>Still to cover</span>
                    <span className="font-mono">{c} {money(s.remaining)}</span>
                  </div>
                  {s.excess > 0 && (
                    <div className="flex justify-between text-amber-700">
                      <span>Excess (SEs above WCC)</span>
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

        {(data.excessUsed.length > 0 || data.excessReceived.length > 0) && (
          <div className="space-y-1 text-sm">
            <p className="font-medium">Excess moved</p>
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

      <Dialog open={excessOpen} onOpenChange={setExcessOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply excess to another WCC</DialogTitle>
            <DialogDescription>The SEs on this WCC are above its value. Use the extra to cover another WCC of the same client.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label className="text-xs">WCC to cover</Label>
              <Select value={excess.toWccId} onValueChange={(v) => setExcess({ ...excess, toWccId: v })}>
                <SelectTrigger><SelectValue placeholder="Choose a WCC" /></SelectTrigger>
                <SelectContent>
                  {otherWccs.map((w) => (
                    <SelectItem key={w.id} value={String(w.id)}>
                      {w.wccNumber}{w.jobDescription ? ` — ${String(w.jobDescription).slice(0, 40)}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-[110px_1fr] gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Currency</Label>
                <Select
                  value={excess.currency}
                  onValueChange={(v) => setExcess({ ...excess, currency: v as "USD" | "NGN", amount: String(summary[v as "USD" | "NGN"].available) })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {currencies.filter((c) => summary[c].available > 0).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Amount (free: {money(summary[excess.currency].available)})</Label>
                <Input inputMode="decimal" value={excess.amount} onChange={(e) => setExcess({ ...excess, amount: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Note (optional)</Label>
              <Input value={excess.note} onChange={(e) => setExcess({ ...excess, note: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExcessOpen(false)}>Cancel</Button>
            <Button onClick={submitExcess} disabled={apply.isPending}>
              {apply.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
