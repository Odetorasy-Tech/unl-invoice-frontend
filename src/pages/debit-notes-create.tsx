import { useState } from "react";
import { useLocation, Link } from "wouter";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import { useCreateDebitNote } from "@/api-client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { DebitNoteFormFields, type DebitNoteFormValue } from "@/components/debit-note-form-fields";
import { preparedByPayload } from "@/lib/prepared-by";

export default function DebitNoteCreate() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const createDebitNote = useCreateDebitNote();

  const [value, setValue] = useState<DebitNoteFormValue>({
    clientId: "",
    debitNoteNumber: "",
    date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
    description: "Being Amount for Rig Move from ASSN 007 to ISENI 07...",
    amount: 0,
    currency: "USD",
    preparedBy: "",
  });

  const handleSave = async () => {
    if (!value.clientId) {
      toast({ title: "Select a client first", variant: "destructive" });
      return;
    }
    try {
      const result = await createDebitNote.mutateAsync({
        data: {
          clientId: value.clientId,
          date: value.date,
          description: value.description,
          amount: value.amount,
          currency: value.currency,
          ...preparedByPayload(value.preparedBy),
          // Let the server assign the number — it's only shown here as a
          // preview. Sending it back risks a stale/raced sequence if
          // another debit note was created for this client in between.
        },
      });
      toast({ title: "Debit note created" });
      setLocation(`/debit-notes/${result.id}`);
    } catch (err) {
      toast({ title: "Failed to create debit note", description: "Please try again.", variant: "destructive" });
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-24">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/debit-notes">
            <Button aria-label="Back" variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">New debit <span className="font-accent text-primary">note</span></h1>
        </div>
        <Button onClick={handleSave} disabled={createDebitNote.isPending} className="gap-2">
          {createDebitNote.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save
        </Button>
      </div>

      <DebitNoteFormFields value={value} onChange={setValue} mode="create" />
    </div>
  );
}