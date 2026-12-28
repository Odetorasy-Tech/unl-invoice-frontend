// Side panel on a pro forma's page: what a pro forma is, and "Convert to invoice".
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { FileCheck2, Info, Loader2 } from "lucide-react";
import {
  apiErrorMessage,
  useConvertProforma,
  useListClients,
  useListInvoices,
  useListLocationInvoices,
} from "@/api-client";
import { allocateInvoiceNumbers, buildInvoicePrefix } from "@/lib/invoice-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { useToast } from "@/hooks/use-toast";

const list = (res: unknown): any[] => (Array.isArray(res) ? res : ((res as any)?.data ?? []));

export function ProformaPanel({ invoice }: { invoice: any }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const convert = useConvertProforma();
  const { data: clientsRes } = useListClients();
  const { data: invoicesRes } = useListInvoices();
  const { data: locRes } = useListLocationInvoices();
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));

  const clientCode = useMemo(
    () => list(clientsRes).find((c) => c.id === invoice.clientId)?.code ?? "",
    [clientsRes, invoice.clientId],
  );
  const suggest = (isoDate: string) => {
    if (!clientCode) return "";
    const prefix = buildInvoicePrefix(clientCode, isoDate, list(clientsRes).find((c) => c.id === invoice.clientId));
    const used = [...list(invoicesRes), ...list(locRes)].map((i) => i.invoiceNumber as string);
    return allocateInvoiceNumbers(prefix, used, 1)[0];
  };

  const openDialog = () => {
    setNumber(suggest(date));
    setOpen(true);
  };

  const run = async () => {
    if (!number.trim()) {
      errorDialog({ title: "Invoice number needed", message: "Type the invoice number to use." });
      return;
    }
    const ok = await confirmDialog({
      title: "Convert to a real invoice?",
      description: `It becomes invoice ${number.trim()} with the client's default bank details. It then shows in invoices, tracking, SAP posting and reports. This can't be undone.`,
      confirmText: "Convert",
    });
    if (!ok) return;
    try {
      const res = await convert.mutateAsync({ id: invoice.id, invoiceNumber: number.trim(), invoiceDate: date });
      setOpen(false);
      toast({ title: `Now invoice ${res.map((r) => r.invoiceNumber).join(", ")}` });
      setLocation(`/invoices/${invoice.id}`);
    } catch (err) {
      errorDialog({ title: "Not converted", message: apiErrorMessage(err) });
    }
  };

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="text-base flex items-center gap-2">
          <Info className="h-5 w-5 text-muted-foreground" />
          Pro forma
        </CardTitle>
        <CardDescription className="text-xs">
          No bank details. Not tracked, not posted to SAP, not in reports. Email it the usual way.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <Button className="w-full" onClick={openDialog}>
          <FileCheck2 className="mr-2 h-4 w-4" /> Convert to invoice
        </Button>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Convert {invoice.invoiceNumber} to an invoice</DialogTitle>
            <DialogDescription>
              The invoice number is the next free one for this client and month. Change it if needed.
              {invoice.isSplit ? " Its split part gets the next number too." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Invoice date</Label>
              <Input
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (e.target.value) setNumber(suggest(e.target.value));
                }}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Invoice number</Label>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} className="font-mono" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={run} disabled={convert.isPending}>
              {convert.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Convert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
