// "Update dates" on a document's own page: the same tracking panel as the Tracking list, opened
// right here, so nobody has to go to another page to record that an invoice was sent.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TrackingModal } from "@/components/tracking/TrackingModal";
import { type DocumentType, type PaymentForm, emptyPaymentForm, recordToTracking, updateTrackingFn } from "@/components/tracking/model";

export function QuickTracking({ kind, record, label = "Update dates" }: { kind: DocumentType; record: any; label?: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [paymentForm, setPaymentForm] = useState<PaymentForm>(emptyPaymentForm);
  const doc = recordToTracking(kind, record);

  const save = async (data: any) => {
    try {
      setSaving(true);
      await updateTrackingFn(doc, data);
      await qc.invalidateQueries();
      toast.success("Saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Not saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" className="gap-2" onClick={() => setOpen(true)}>
        <CalendarClock className="h-4 w-4" /> {label}
      </Button>
      {open && (
        <TrackingModal
          document={doc}
          onClose={() => setOpen(false)}
          onSaveTracking={save}
          savingTracking={saving}
          showPaymentForm={showPaymentForm}
          setShowPaymentForm={setShowPaymentForm}
          paymentForm={paymentForm}
          setPaymentForm={setPaymentForm}
        />
      )}
    </>
  );
}
