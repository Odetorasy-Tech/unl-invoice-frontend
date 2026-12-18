// For an SE with no WCC: link it to an existing WCC (same client, same PO first), or create its WCC.
// Creating is only offered as a second step, so an existing WCC is never duplicated.
import { useState } from "react";
import { useLocation } from "wouter";
import { Link2, Loader2, Plus } from "lucide-react";
import { apiErrorMessage, useLinkSeToWcc, useWccCandidates, type WccBrief } from "@/api-client";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

function Row({ w, onPick, busy }: { w: WccBrief; onPick: () => void; busy: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border rounded-xl px-3 py-2 text-sm">
      <div>
        <span className="font-mono font-medium">{w.wccNumber || `WCC ${w.id}`}</span>
        <span className="text-muted-foreground"> · {[w.poNumber && `PO ${w.poNumber}`, w.wellName].filter(Boolean).join(" · ")}</span>
        <div><Badge variant="outline">{w.statusLabel}</Badge></div>
      </div>
      <Button size="sm" variant="outline" onClick={onPick} disabled={busy}>Link</Button>
    </div>
  );
}

export function SeWccActions({ seId, seNumber }: { seId: number; seNumber: string }) {
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();
  const { data, isLoading } = useWccCandidates(open ? seId : null);
  const link = useLinkSeToWcc();
  const { toast } = useToast();

  const pick = async (w: WccBrief) => {
    try {
      await link.mutateAsync({ seId, wccId: w.id });
      toast({ title: `SE ${seNumber} linked to ${w.wccNumber || `WCC ${w.id}`}` });
      setOpen(false);
    } catch (err) {
      errorDialog({ title: "Not linked", message: apiErrorMessage(err) });
    }
  };

  const create = async () => {
    if (data?.samePo.length) {
      const ok = await confirmDialog({
        title: "Create a new WCC anyway?",
        description: `This client already has ${data.samePo.length} WCC(s) with the same PO, listed above. If one of them is SE ${seNumber}'s WCC, click Link on it instead, so the WCC is not entered twice.`,
        confirmText: "Create new WCC",
      });
      if (!ok) return;
    }
    setLocation(`/wcc/new?fromSe=${seId}`);
  };

  return (
    <>
      <div className="flex gap-2 flex-wrap">
        <Button size="sm" onClick={() => setOpen(true)}>
          <Link2 className="mr-2 h-4 w-4" /> Link to a WCC
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Link SE {seNumber} to its WCC</DialogTitle>
            <DialogDescription>WCCs with the same PO are shown first. If none is right, create the WCC from this SE.</DialogDescription>
          </DialogHeader>
          {isLoading || !data ? (
            <div className="py-8 text-center"><Loader2 className="h-5 w-5 animate-spin inline" /></div>
          ) : (
            <div className="space-y-4 max-h-[55vh] overflow-y-auto">
              <div className="space-y-2">
                <p className="text-sm font-medium">Same PO ({data.samePo.length})</p>
                {data.samePo.length === 0 && <p className="text-sm text-muted-foreground">None.</p>}
                {data.samePo.map((w) => <Row key={w.id} w={w} onPick={() => pick(w)} busy={link.isPending} />)}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">Other WCCs of this client not yet covered ({data.others.length})</p>
                {data.others.map((w) => <Row key={w.id} w={w} onPick={() => pick(w)} busy={link.isPending} />)}
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="secondary" onClick={create} disabled={isLoading}>
              <Plus className="mr-2 h-4 w-4" /> Create WCC from this SE
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
