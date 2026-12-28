// An invoice whose last SAP send got no clear answer. SAP may already have the order, so the app
// will not send it again until someone looks in SAP and says what they found.
import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { apiErrorMessage, useResolveSapSend, type PostingDocType } from "@/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

export function SapCheckBadge({
  documentType,
  id,
  invoiceNumber,
  state,
}: {
  documentType: PostingDocType;
  id: number;
  invoiceNumber: string;
  state: "SENDING" | "UNCERTAIN";
}) {
  const [open, setOpen] = useState(false);
  const [so, setSo] = useState("");
  const resolve = useResolveSapSend();
  const { toast } = useToast();

  if (state === "SENDING") return <Badge variant="outline">Sending to SAP…</Badge>;

  const save = async (salesOrderNumber: string) => {
    try {
      await resolve.mutateAsync({ documentType, id, salesOrderNumber });
      toast({
        title: salesOrderNumber ? "Sales order saved" : "Ready to send again",
        description: salesOrderNumber
          ? `${invoiceNumber} is marked posted with SO ${salesOrderNumber}.`
          : `${invoiceNumber} can be sent to SAP again.`,
      });
      setOpen(false);
      setSo("");
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1 border-amber-500 text-amber-700"
        onClick={() => setOpen(true)}
        aria-label={`Check SAP for ${invoiceNumber}`}
      >
        <AlertTriangle className="h-3.5 w-3.5" /> Check SAP
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Check SAP for {invoiceNumber}</DialogTitle>
            <DialogDescription>
              The last send got no clear answer from SAP, so SAP may already have this sales order. Open SAP and
              search sales orders for external reference <b>{invoiceNumber}</b>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`so-${id}`}>Found it? Type its sales order number</Label>
            <Input id={`so-${id}`} value={so} onChange={(e) => setSo(e.target.value)} placeholder="e.g. 12345" />
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="outline" disabled={resolve.isPending} onClick={() => save("")}>
              Not in SAP - allow sending again
            </Button>
            <Button disabled={resolve.isPending || !so.trim()} onClick={() => save(so.trim())}>
              {resolve.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save sales order number
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
