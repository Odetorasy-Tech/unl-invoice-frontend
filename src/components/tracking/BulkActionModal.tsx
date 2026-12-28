import { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { customFetch } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { type TrackingDocument, today, updateTrackingFn } from "@/components/tracking/model";
import { FormField } from "@/components/tracking/parts";

/* ============================================================
   BULK ACTION MODAL
============================================================ */

export type PaymentRow = {
  doc: TrackingDocument;
  outstanding: number;
  grossAmount: string;
  whtAmount: string;
  ncdAmount: string;
  vatDeducted: string;
  cabotageTaxAmount: string;
  bankCharges: string;
};

export function BulkActionModal({
  action,
  selectedDocs,
  onClose,
  onSuccess,
}: {
  action: "sent" | "rejected" | "payment";
  selectedDocs: TrackingDocument[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

  // Table & Preview State
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [isLoadingBalances, setIsLoadingBalances] = useState(false);

  // Fetch initial outstanding balances on mount
  useMemo(() => {
    if (action !== "payment") return;
    setIsLoadingBalances(true);
    
    Promise.all(
      selectedDocs.map(async (doc) => {
        const typeSegment =
          doc.type === "invoice"
            ? "invoices"
            : doc.type === "location_invoice"
            ? "location-invoices"
            : "debit-notes";

        const existingPayments = await customFetch(`/api/${typeSegment}/${doc.id}/payments`);
        const totalPaid = (Array.isArray(existingPayments) ? existingPayments : []).reduce(
          (sum, p) => sum + Number(p.grossAmount || 0),
          0
        );

        const outstanding = Math.max(0, doc.total - totalPaid);
        return {
          doc,
          outstanding,
          grossAmount: outstanding.toString(),
          whtAmount: "",
          ncdAmount: "",
          vatDeducted: "",
          cabotageTaxAmount: "",
          bankCharges: "",
        };
      })
    ).then((data) => {
      setRows(data);
      setIsLoadingBalances(false);
    });
  }, [action, selectedDocs]);

  const updateRow = (index: number, field: keyof PaymentRow, value: string) => {
    const newRows = [...rows];
    newRows[index] = { ...newRows[index], [field]: value };
    setRows(newRows);
  };

  const handleProcess = async () => {
    setIsProcessing(true);
    let successCount = 0;

    for (let i = 0; i < selectedDocs.length; i++) {
      const doc = selectedDocs[i];
      try {
        if (action === "sent") {
          await updateTrackingFn(doc, { sentDate: date });
        } else if (action === "rejected") {
          await updateTrackingFn(doc, { rejectedDate: date });
        } else if (action === "payment") {
          const row = rows.find((r) => r.doc.id === doc.id && r.doc.type === doc.type);
          if (row) {
            const grossAmount = Number(row.grossAmount) || 0;
            
            if (grossAmount > 0) {
              const whtAmount = Number(row.whtAmount) || 0;
              const ncdAmount = Number(row.ncdAmount) || 0;
              const vatDeducted = Number(row.vatDeducted) || 0;
              const cabotageTaxAmount = Number(row.cabotageTaxAmount) || 0;
              const bankCharges = Number(row.bankCharges) || 0;

              const netAmountReceived =
                grossAmount - whtAmount - ncdAmount - vatDeducted - cabotageTaxAmount - bankCharges;

              const paymentData = {
                paymentDate: date,
                grossAmount,
                whtAmount: whtAmount > 0 ? whtAmount : null,
                ncdAmount: ncdAmount > 0 ? ncdAmount : null,
                vatDeducted: vatDeducted > 0 ? vatDeducted : null,
                cabotageTaxAmount: cabotageTaxAmount > 0 ? cabotageTaxAmount : null,
                bankCharges: bankCharges > 0 ? bankCharges : null,
                netAmountReceived,
                reference: reference || null,
              };

              const typeSegment =
                doc.type === "invoice"
                  ? "invoices"
                  : doc.type === "location_invoice"
                  ? "location-invoices"
                  : "debit-notes";

              // Post payment ONE by ONE
              await customFetch(`/api/${typeSegment}/${doc.id}/payments`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(paymentData),
              });

              if (grossAmount >= row.outstanding) {
                await updateTrackingFn(doc, { paid: true, paidDate: date });
              }
            } else if (!doc.paid && row.outstanding <= 0) {
               await updateTrackingFn(doc, { paid: true, paidDate: date });
            }
          }
        }
        successCount++;
      } catch (e) {
        console.error(`Failed to process doc ${doc.number}`, e);
      }
      setProgress(Math.round(((i + 1) / selectedDocs.length) * 100));
    }

    toast.success(`Processed ${successCount} out of ${selectedDocs.length} documents.`);
    setIsProcessing(false);
    onSuccess();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-6xl flex-col max-h-[90vh] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="border-b border-border bg-card px-6 py-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-foreground">
            {action === "sent" && "Mark Documents as Sent"}
            {action === "rejected" && "Mark Documents as Rejected"}
            {action === "payment" && (step === "edit" ? "Record Bulk Payments" : "Preview Bulk Payments")}
          </h2>
          <button
            onClick={!isProcessing ? onClose : undefined}
            disabled={isProcessing}
            className="rounded-lg p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          <div className="flex gap-4">
            <FormField label="Date">
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={isProcessing}
                className="w-48"
              />
            </FormField>
            {action === "payment" && (
              <FormField label="Global Reference (Optional)">
                <Input
                  placeholder="Global payment reference..."
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  disabled={isProcessing}
                  className="w-64"
                />
              </FormField>
            )}
          </div>

          {action === "payment" && isLoadingBalances ? (
            <div className="py-8 flex flex-col items-center justify-center text-muted-foreground">
              <Loader2 className="h-8 w-8 animate-spin mb-2" />
              <p>Loading outstanding balances...</p>
            </div>
          ) : action === "payment" ? (
            <div className="rounded-xl border border-border overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2">Document</th>
                    <th className="px-3 py-2">Outstanding</th>
                    <th className="px-3 py-2">Gross Pmt</th>
                    <th className="px-3 py-2">WHT</th>
                    <th className="px-3 py-2">NCD</th>
                    <th className="px-3 py-2">VAT</th>
                    <th className="px-3 py-2">Cabotage</th>
                    <th className="px-3 py-2">Bank Chg.</th>
                    <th className="px-3 py-2">Net (Calc)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {rows.map((row, index) => {
                    const gross = Number(row.grossAmount) || 0;
                    const deductions =
                      (Number(row.whtAmount) || 0) +
                      (Number(row.ncdAmount) || 0) +
                      (Number(row.vatDeducted) || 0) +
                      (Number(row.cabotageTaxAmount) || 0) +
                      (Number(row.bankCharges) || 0);
                    const net = gross - deductions;

                    return (
                      <tr key={row.doc.id}>
                        <td className="px-3 py-2 font-medium">{row.doc.number}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.outstanding.toFixed(2)}</td>
                        {step === "edit" ? (
                          <>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-24 h-8 text-xs" value={row.grossAmount} onChange={(e) => updateRow(index, "grossAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.whtAmount} onChange={(e) => updateRow(index, "whtAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.ncdAmount} onChange={(e) => updateRow(index, "ncdAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.vatDeducted} onChange={(e) => updateRow(index, "vatDeducted", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.cabotageTaxAmount} onChange={(e) => updateRow(index, "cabotageTaxAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.bankCharges} onChange={(e) => updateRow(index, "bankCharges", e.target.value)} /></td>
                          </>
                        ) : (
                          <>
                            <td className="px-3 py-2">{row.grossAmount || "0"}</td>
                            <td className="px-3 py-2">{row.whtAmount || "0"}</td>
                            <td className="px-3 py-2">{row.ncdAmount || "0"}</td>
                            <td className="px-3 py-2">{row.vatDeducted || "0"}</td>
                            <td className="px-3 py-2">{row.cabotageTaxAmount || "0"}</td>
                            <td className="px-3 py-2">{row.bankCharges || "0"}</td>
                          </>
                        )}
                        <td className="px-3 py-2 font-medium">{net.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {isProcessing && (
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-medium text-muted-foreground">
                <span>Processing one by one...</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2 border-t border-border mt-6">
            <Button variant="outline" onClick={onClose} disabled={isProcessing}>
              Cancel
            </Button>
            
            {action === "payment" && step === "edit" ? (
              <Button onClick={() => setStep("preview")}>Preview Before Confirming</Button>
            ) : action === "payment" && step === "preview" ? (
              <>
                <Button variant="outline" onClick={() => setStep("edit")} disabled={isProcessing}>Back to Edit</Button>
                <Button onClick={handleProcess} disabled={isProcessing}>
                  {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirm & Post Payments
                </Button>
              </>
            ) : (
              <Button onClick={handleProcess} disabled={isProcessing}>
                {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Update Tracking
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
