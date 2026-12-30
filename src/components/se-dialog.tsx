// Add / edit a service entry (SE). Used on the SE page and on a WCC's page.
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Loader2 } from "lucide-react";
import {
  apiErrorMessage,
  useDeleteServiceEntry,
  useListClients,
  useListWccs,
  useSaveServiceEntry,
  SeSaveCancelled,
  type ServiceEntry,
} from "@/api-client";
import { wccLabel } from "@/lib/wcc-label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { useToast } from "@/hooks/use-toast";

const NONE = "__none__";
const list = (res: unknown): any[] => (Array.isArray(res) ? res : ((res as any)?.data ?? []));
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Form = {
  seNumber: string;
  clientId: string;
  wccId: string;
  poNumber: string;
  amountUsd: string;
  amountNgn: string;
  seDate: string;
  notes: string;
};

export function SeDialog({
  open,
  onOpenChange,
  entry,
  wccId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** edit this SE; leave out to add a new one */
  entry?: ServiceEntry | null;
  /** add on this WCC (the WCC is fixed) */
  wccId?: number;
}) {
  const { toast } = useToast();
  const save = useSaveServiceEntry();
  const del = useDeleteServiceEntry();
  const { data: clientsRes } = useListClients();
  const { data: wccsRes } = useListWccs();
  const clients = list(clientsRes);
  const wccs = list(wccsRes);
  const [reason, setReason] = useState("");
  const [form, setForm] = useState<Form>({
    seNumber: "", clientId: "", wccId: "", poNumber: "", amountUsd: "", amountNgn: "", seDate: "", notes: "",
  });
  // an SE moved off the WCC it was linked to: a correction, with a reason kept in its history
  // (the server insists on one when the SE is already invoiced)
  const correcting = !!entry?.wccId && String(entry.wccId) !== form.wccId;

  useEffect(() => {
    setReason("");
    if (!open) return;
    const fixedWcc = wccId ? wccs.find((w) => w.id === wccId) : null;
    setForm({
      seNumber: entry?.seNumber ?? "",
      clientId: String(entry?.clientId ?? fixedWcc?.clientId ?? ""),
      wccId: String(entry?.wccId ?? wccId ?? ""),
      poNumber: entry?.poNumber ?? fixedWcc?.poNumber ?? "",
      amountUsd: entry?.amountUsd != null ? String(entry.amountUsd) : "",
      amountNgn: entry?.amountNgn != null ? String(entry.amountNgn) : "",
      seDate: entry?.seDate ?? "",
      notes: entry?.notes ?? "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry?.id, wccId]);

  const wccOptions = useMemo(
    () => wccs.filter((w) => !form.clientId || String(w.clientId) === form.clientId),
    [wccs, form.clientId],
  );

  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));

  const submit = async () => {
    if (!form.seNumber.trim()) {
      errorDialog({ title: "SE number needed", message: "Type the SE number as it appears on the service entry." });
      return;
    }
    for (const [label, v] of [["USD amount", form.amountUsd], ["NGN amount", form.amountNgn]] as const) {
      if (v.trim() && Number.isNaN(num(v))) {
        errorDialog({ title: `Check the ${label}`, message: "Use numbers only, for example 12500.50." });
        return;
      }
    }
    if (correcting && !reason.trim()) {
      errorDialog({ title: "Say why", message: "Type in the yellow box why this SE's WCC link was wrong, then save again." });
      return;
    }
    try {
      const saved = await save.mutateAsync({
        id: entry?.id,
        data: {
          seNumber: form.seNumber.trim(),
          clientId: form.clientId ? Number(form.clientId) : null,
          wccId: form.wccId ? Number(form.wccId) : null,
          poNumber: form.poNumber.trim(),
          amountUsd: num(form.amountUsd),
          amountNgn: num(form.amountNgn),
          seDate: form.seDate || null,
          notes: form.notes,
          ...(correcting ? { correctionReason: reason.trim() } : {}),
        } as any,
      });
      toast({ title: entry ? `SE ${saved.seNumber} saved` : `SE ${saved.seNumber} added` });
      onOpenChange(false);
    } catch (err) {
      if (err instanceof SeSaveCancelled) return; // went back from the duplicate warning
      errorDialog({ title: "SE not saved", message: apiErrorMessage(err) });
    }
  };

  const remove = async () => {
    if (!entry) return;
    const ok = await confirmDialog({
      title: `Delete SE ${entry.seNumber}?`,
      description: "Only the SE record is removed. WCCs and invoices are not changed.",
      confirmText: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await del.mutateAsync(entry.id);
      toast({ title: "SE deleted" });
      onOpenChange(false);
    } catch (err) {
      errorDialog({ title: "SE not deleted", message: apiErrorMessage(err) });
    }
  };

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{entry ? `SE ${entry.seNumber}` : "Add SE"}</DialogTitle>
          <DialogDescription>
            An SE comes from one WCC. It can be billed by one or more invoices (for example USD and NGN).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">SE number</Label>
            <Input value={form.seNumber} onChange={set("seNumber")} className="font-mono" placeholder="e.g. 1001234567" />
            {entry && <p className="text-[11px] text-muted-foreground">Changing it also updates the invoices and WCC lines that carry it.</p>}
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Client</Label>
            <Select
              value={form.clientId || NONE}
              disabled={!!wccId}
              onValueChange={(v) => setForm({ ...form, clientId: v === NONE ? "" : v, wccId: wccId ? form.wccId : "" })}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Not set</SelectItem>
                {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name} ({c.code})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">WCC</Label>
            <Select value={form.wccId || NONE} disabled={!!wccId} onValueChange={(v) => setForm({ ...form, wccId: v === NONE ? "" : v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No WCC yet</SelectItem>
                {wccOptions.map((w) => (
                  <SelectItem key={w.id} value={String(w.id)}>
                    {wccLabel(w as any)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {correcting && (
              <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2 dark:bg-amber-500/15 dark:border-amber-500/30">
                <p className="text-xs text-amber-800">
                  You are moving this SE off its WCC. Say why the link was wrong: it is kept in the SE's history.
                  If the SE is already invoiced, only an approver or admin can do this.
                </p>
                <Input placeholder="For example: linked to the wrong WCC by mistake" value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-xs">PO number</Label>
            <Input value={form.poNumber} onChange={set("poNumber")} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">SE date</Label>
            <Input type="date" value={form.seDate} onChange={set("seDate")} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Amount (USD)</Label>
            <Input inputMode="decimal" value={form.amountUsd} onChange={set("amountUsd")} placeholder="0.00" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Amount (NGN)</Label>
            <Input inputMode="decimal" value={form.amountNgn} onChange={set("amountNgn")} placeholder="0.00" />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">Notes</Label>
            <Textarea rows={2} value={form.notes} onChange={set("notes")} />
          </div>
        </div>

        {entry && entry.invoices.length > 0 && (
          <div className="rounded-md border p-3 text-sm space-y-1">
            <p className="font-medium">Invoices on this SE</p>
            {entry.invoices.map((i) => (
              <div key={`${i.documentType}:${i.id}`} className="flex justify-between gap-2">
                <Link
                  className="font-mono text-primary hover:underline"
                  href={i.documentType === "INVOICE" ? `/invoices/${i.id}` : `/location-invoices/${i.id}`}
                  onClick={() => onOpenChange(false)}
                >
                  {i.invoiceNumber}
                </Link>
                <span className="font-mono">{i.currency} {money(i.amount)}</span>
              </div>
            ))}
          </div>
        )}

        <DialogFooter className="gap-2">
          {entry && (
            <Button variant="ghost" className="text-destructive mr-auto" onClick={remove} disabled={del.isPending}>
              Delete
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
