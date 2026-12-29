// Client rejection of an invoice, location invoice or debit note: mark it rejected (with the date),
// mark it resubmitted, or undo a rejection entered by mistake. Used on the detail pages and in the
// invoices list's row menu. Saves through the document's tracking endpoint.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, RotateCcw, Send, XCircle } from "lucide-react";
import { customFetch, refreshAfterChange } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

export type RejectKind = "INVOICE" | "LOCATION" | "DEBIT_NOTE";
export type RejectTarget = {
  kind: RejectKind;
  id: number;
  number: string;
  rejectedDate?: string | null;
  resubmittedDate?: string | null;
};

const PATHS: Record<RejectKind, string> = {
  INVOICE: "/api/invoices",
  LOCATION: "/api/location-invoices",
  DEBIT_NOTE: "/api/debit-notes",
};

const day = (v?: string | null) => (v ? String(v).slice(0, 10) : "");
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const pretty = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Rejected by the client and not yet sent back. */
export function isOpenRejection(rejectedDate?: string | null, resubmittedDate?: string | null) {
  const rej = day(rejectedDate);
  const res = day(resubmittedDate);
  return !!rej && (!res || res < rej);
}

/** Label for the button that opens the dialog. */
export const rejectActionLabel = (t: Pick<RejectTarget, "rejectedDate" | "resubmittedDate">) =>
  isOpenRejection(t.rejectedDate, t.resubmittedDate) ? "Rejected: resubmit or undo" : "Mark rejected";

export function RejectDialog({ target, open, onOpenChange, onDone }: {
  target: RejectTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayLocal());
  const [saving, setSaving] = useState<null | "reject" | "resubmit" | "undo">(null);
  const rejectedOpen = !!target && isOpenRejection(target.rejectedDate, target.resubmittedDate);

  useEffect(() => {
    if (open) setDate(todayLocal());
  }, [open]);

  const save = async (what: "reject" | "resubmit" | "undo") => {
    if (!target) return;
    if (what !== "undo" && !date) { toast({ title: "Pick a date", variant: "destructive" }); return; }
    if (what === "resubmit" && date < day(target.rejectedDate)) {
      { toast({ title: "The resubmitted date is before the rejection", description: `Rejected on ${pretty(day(target.rejectedDate))}.`, variant: "destructive" }); return; }
    }
    const body =
      what === "reject" ? { rejectedDate: date } : what === "resubmit" ? { resubmittedDate: date } : { rejectedDate: null };
    setSaving(what);
    try {
      await customFetch(`${PATHS[target.kind]}/${target.id}/tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      await refreshAfterChange(qc);
      toast({
        title:
          what === "reject" ? `${target.number} marked rejected` : what === "resubmit" ? `${target.number} marked resubmitted` : `Rejection removed from ${target.number}`,
      });
      onOpenChange(false);
      onDone?.();
    } catch (err) {
      toast({ title: "Could not save", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setSaving(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{rejectedOpen ? `${target?.number} was rejected` : `Mark ${target?.number ?? ""} rejected`}</DialogTitle>
          <DialogDescription>
            {rejectedOpen
              ? `The client rejected it on ${pretty(day(target?.rejectedDate))}. Once you have sent it back, mark it resubmitted.`
              : "Use this when the client sends the document back. It then shows as Rejected on the dashboard and in the lists."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="reject-date">{rejectedOpen ? "Resubmitted on" : "Rejected on"}</Label>
          <Input id="reject-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {rejectedOpen ? (
            <>
              <Button variant="outline" onClick={() => save("undo")} disabled={!!saving}>
                {saving === "undo" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Undo rejection
              </Button>
              <Button onClick={() => save("resubmit")} disabled={!!saving}>
                {saving === "resubmit" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Mark resubmitted
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={!!saving}>Cancel</Button>
              <Button variant="destructive" onClick={() => save("reject")} disabled={!!saving}>
                {saving === "reject" ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />} Mark rejected
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
