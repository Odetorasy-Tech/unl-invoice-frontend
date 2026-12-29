import { useEffect, useState } from "react";
import { useLocation, useParams, Link } from "wouter";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import { useGetDebitNote, useUpdateDebitNote } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { DebitNoteFormFields, type DebitNoteFormValue } from "@/components/debit-note-form-fields";
import { preparedByPayload } from "@/lib/prepared-by";

export default function DebitNoteEdit() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const id = Number(params.id);

  const { data: debitNote, isLoading } = useGetDebitNote(id, {
    query: { queryKey: id ? ["debit-note", id] : ["debit-note"], enabled: !!id },
  });
  const updateDebitNote = useUpdateDebitNote();

  const [value, setValue] = useState<DebitNoteFormValue | null>(null);

  useEffect(() => {
    if (!debitNote) return;
    setValue({
      clientId: debitNote.clientId,
      debitNoteNumber: debitNote.debitNoteNumber,
      date: debitNote.date,
      description: debitNote.description,
      amount: debitNote.amount,
      currency: debitNote.currency,
      preparedBy: debitNote.preparedBy || "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debitNote?.id]);

  const handleSave = async () => {
    if (!value) return;
    try {
      await updateDebitNote.mutateAsync({
        id,
        data: {
          clientId: value.clientId as number,
          debitNoteNumber: value.debitNoteNumber,
          date: value.date,
          description: value.description,
          amount: value.amount,
          currency: value.currency,
          ...preparedByPayload(value.preparedBy, debitNote?.preparedBy, true),
        },
      });
      toast({ title: "Debit note updated" });
      setLocation(`/debit-notes/${id}`);
    } catch (err) {
      toast({ title: "Failed to update debit note", description: "Please try again.", variant: "destructive" });
    }
  };

  if (isLoading || !value) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={`/debit-notes/${id}`}>
            <Button aria-label="Back" variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <h1 className="min-w-0 break-all text-heading font-semibold">Edit {debitNote?.debitNoteNumber}</h1>
        </div>
        <Button onClick={handleSave} disabled={updateDebitNote.isPending} className="gap-2">
          {updateDebitNote.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save changes
        </Button>
      </div>

      <DebitNoteFormFields value={value} onChange={setValue} mode="edit" />
    </div>
  );
}