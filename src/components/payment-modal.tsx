import { useState, useMemo } from "react";
import { useCreateInvoicePayment } from "@/api-client";
import { format } from "date-fns";
import { Loader2, Receipt, AlertCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface PaymentModalProps {
  invoiceId: number;
  invoiceNumber: string;
  invoiceVat: number;
  invoiceTotal: number;
  isFullyPaid: boolean;
  currencySymbol: string;
  onSuccess?: () => void;
}

export function PaymentModal({
  invoiceId,
  invoiceNumber,
  invoiceVat,
  invoiceTotal,
  isFullyPaid,
  currencySymbol,
  onSuccess,
}: PaymentModalProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const createPayment = useCreateInvoicePayment();

  // Form State
  const [paymentDate, setPaymentDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [grossAmount, setGrossAmount] = useState<number | "">("");
  const [vatDeducted, setVatDeducted] = useState<number | "">("");
  const [whtAmount, setWhtAmount] = useState<number | "">("");
  const [ncdAmount, setNcdAmount] = useState<number | "">("");
  const [cabotageTax, setCabotageTax] = useState<number | "">("");
  const [bankCharges, setBankCharges] = useState<number | "">("");
  const [reference, setReference] = useState("");

  // Rule 1: The Cap - Validate VAT
  const vatValue = Number(vatDeducted) || 0;
  const isVatExceeded = vatValue > invoiceVat;

  // Rule 3: The Calculation - Real-time Net Amount
  const netAmountReceived = useMemo(() => {
    const gross = Number(grossAmount) || 0;
    const deductions =
      (Number(vatDeducted) || 0) +
      (Number(whtAmount) || 0) +
      (Number(ncdAmount) || 0) +
      (Number(cabotageTax) || 0) +
      (Number(bankCharges) || 0);

    return Math.max(0, gross - deductions);
  }, [grossAmount, vatDeducted, whtAmount, ncdAmount, cabotageTax, bankCharges]);

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      // Reset state when closing
      setGrossAmount("");
      setVatDeducted("");
      setWhtAmount("");
      setNcdAmount("");
      setCabotageTax("");
      setBankCharges("");
      setReference("");
    }
    setOpen(newOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isVatExceeded) {
      toast({ title: "Validation Error", description: "VAT deduction exceeds the invoice VAT amount.", variant: "destructive" });
      return;
    }

    if (!grossAmount) {
      toast({ title: "Validation Error", description: "Gross amount is required.", variant: "destructive" });
      return;
    }

    try {
      await createPayment.mutateAsync({
        id: invoiceId,
        data: {
          paymentDate,
          grossAmount: Number(grossAmount),
          vatDeducted: vatDeducted === "" ? null : Number(vatDeducted),
          whtAmount: whtAmount === "" ? null : Number(whtAmount),
          ncdAmount: ncdAmount === "" ? null : Number(ncdAmount),
          cabotageTaxAmount: cabotageTax === "" ? null : Number(cabotageTax),
          bankCharges: bankCharges === "" ? null : Number(bankCharges),
          netAmountReceived,
          reference: reference.trim() || null,
        },
      });

      toast({ title: "Payment recorded successfully" });
      handleOpenChange(false);
      onSuccess?.();
    } catch (error) {
      toast({ title: "Failed to record payment", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button className="gap-2">
          <Receipt className="h-4 w-4" /> Log Payment
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Record Payment for {invoiceNumber}</DialogTitle>
            <DialogDescription>
              Invoice Total: {currencySymbol}{invoiceTotal.toLocaleString()} | 
              VAT Portion: {currencySymbol}{invoiceVat.toLocaleString()}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Payment Date</Label>
                <Input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Reference (Optional)</Label>
                <Input
                  placeholder="e.g. TXN-12345"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Gross Amount Received</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">{currencySymbol}</span>
                <Input
                  type="number"
                  step="0.01"
                  required
                  className="pl-7"
                  value={grossAmount}
                  onChange={(e) => setGrossAmount(e.target.value ? Number(e.target.value) : "")}
                />
              </div>
            </div>

            <div className="bg-muted/30 p-4 rounded-xl border space-y-4">
              <h4 className="text-sm font-semibold">Deductions (Taxes & Charges)</h4>
              
              <div className="grid grid-cols-2 gap-4">
                {/* Rule 2: The Lock - Disabled if fully paid */}
                <div className="space-y-2">
                  <Label className={isVatExceeded ? "text-destructive" : ""}>
                    VAT Deducted
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    disabled={isFullyPaid}
                    className={isVatExceeded ? "border-destructive focus-visible:ring-destructive" : ""}
                    value={vatDeducted}
                    onChange={(e) => setVatDeducted(e.target.value ? Number(e.target.value) : "")}
                    placeholder={isFullyPaid ? "Locked (Fully Paid)" : "0.00"}
                  />
                  {isVatExceeded && (
                    <span className="text-[10px] text-destructive flex items-center mt-1">
                      <AlertCircle className="h-3 w-3 mr-1" /> Max {invoiceVat.toLocaleString()}
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>WHT Amount</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={whtAmount}
                    onChange={(e) => setWhtAmount(e.target.value ? Number(e.target.value) : "")}
                  />
                </div>

                <div className="space-y-2">
                  <Label>NCD Amount</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={ncdAmount}
                    onChange={(e) => setNcdAmount(e.target.value ? Number(e.target.value) : "")}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Cabotage Tax</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={cabotageTax}
                    onChange={(e) => setCabotageTax(e.target.value ? Number(e.target.value) : "")}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Bank Charges</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={bankCharges}
                  onChange={(e) => setBankCharges(e.target.value ? Number(e.target.value) : "")}
                />
              </div>
            </div>

            <Alert className="bg-primary/5 border-primary/20">
              <AlertDescription className="flex justify-between items-center w-full font-semibold">
                <span>Net Amount Received:</span>
                <span className="text-lg text-primary">
                  {currencySymbol}{netAmountReceived.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </AlertDescription>
            </Alert>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isVatExceeded || createPayment.isPending}>
              {createPayment.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Save Payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}