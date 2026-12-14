import { useCallback, useEffect, useMemo, useState } from "react";
import { generateDebitNotePdfBlob, DebitNotePayload } from "@/lib/generateDebitNotePdf";
import { useListClients, useNextDebitNoteNumber, useCurrentUser } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PreparedBySelect } from "@/components/prepared-by-select";
import { userDisplayName } from "@/lib/prepared-by";

export interface DebitNoteFormValue {
  clientId: number | "";
  debitNoteNumber: string;
  date: string;
  description: string;
  amount: number;
  currency: "USD" | "NGN";
  preparedBy: string;
}

// Shared by the create and edit pages — the form fields plus a live PDF
// preview generated client-side from whatever's currently typed in. Saving
// (POST/PUT to the backend) is handled by the parent page, not here.
export function DebitNoteFormFields({
  value,
  onChange,
  mode,
}: {
  value: DebitNoteFormValue;
  onChange: (next: DebitNoteFormValue) => void;
  mode: "create" | "edit";
}) {
  const { data: me } = useCurrentUser();
  // Blank "Prepared By" means the server will use the logged-in user on create,
  // so show that name in the live preview. On edit, blank stays blank (older
  // documents fall back to their original preparer when the PDF is drawn).
  const previewPreparedBy =
    value.preparedBy || (mode === "create" ? userDisplayName(me?.user) : "");

  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];
  const selectedClient = useMemo(
    () => clients.find((c) => c.id === value.clientId),
    [clients, value.clientId],
  );

  // On create, the number is server-previewed as soon as a client is picked
  // (mirrors the real sequence — the old version faked this with a fixed
  // "01" that never matched what the server would actually assign). On
  // edit, the existing number is kept as typed by the caller.
  const { data: nextNumberData } = useNextDebitNoteNumber(
    { clientId: value.clientId || 0 },
    {
      query: {
        enabled: mode === "create" && !!value.clientId,
        queryKey: ["nextDebitNoteNumber", { clientId: value.clientId || 0 }],
      },
    },
  );
  useEffect(() => {
    if (mode === "create" && nextNumberData?.debitNoteNumber) {
      onChange({ ...value, debitNoteNumber: nextNumberData.debitNoteNumber });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, nextNumberData?.debitNoteNumber]);

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const payload: DebitNotePayload = {
    debitNoteNumber: value.debitNoteNumber,
    clientName: selectedClient?.name ?? "",
    date: value.date,
    description: value.description,
    amount: value.amount,
    currency: value.currency,
    preparedBy: previewPreparedBy,
  };

  const updatePreview = useCallback(async () => {
    if (!selectedClient) {
      setPdfUrl(null);
      return;
    }
    setIsGenerating(true);
    try {
      const blob = await generateDebitNotePdfBlob(payload);
      const url = URL.createObjectURL(blob);
      setPdfUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (error) {
      console.error("Failed to generate preview", error);
    } finally {
      setIsGenerating(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClient, value.debitNoteNumber, value.date, value.description, value.amount, value.currency, previewPreparedBy]);

  useEffect(() => {
    updatePreview();
  }, [updatePreview]);

  return (
    <div className="flex flex-col lg:flex-row gap-8">
      <div className="w-full lg:w-1/3 bg-card p-6 rounded-lg shadow-sm border space-y-4">
        <h2 className="text-lg font-bold">Debit Note Details</h2>

        <div className="space-y-2">
          <Label>Client</Label>
          <Select
            value={value.clientId ? String(value.clientId) : undefined}
            onValueChange={(v) => onChange({ ...value, clientId: Number(v) })}
            disabled={mode === "edit"}
          >
            <SelectTrigger><SelectValue placeholder="Select a client…" /></SelectTrigger>
            <SelectContent>
              {clients.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>{c.name} ({c.code})</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {mode === "edit" && (
            <p className="text-xs text-muted-foreground">Client can't be changed after creation.</p>
          )}
        </div>

        <div className="space-y-2">
          <Label>Debit Note Number</Label>
          <Input
            value={value.debitNoteNumber}
            onChange={(e) => onChange({ ...value, debitNoteNumber: e.target.value })}
            readOnly={mode === "create"}
            placeholder={mode === "create" ? "Select a client to generate" : ""}
          />
          {mode === "create" && (
            <p className="text-xs text-muted-foreground">
              Auto-generated by the server as UNL/CODE/YYMM + next sequence for that client and month.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label>Date</Label>
          <Input value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />
        </div>

        <div className="space-y-2">
          <Label>Currency</Label>
          <Select value={value.currency} onValueChange={(v) => onChange({ ...value, currency: v as "USD" | "NGN" })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD - Dollar</SelectItem>
              <SelectItem value="NGN">NGN - Naira</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>Description</Label>
          <Textarea
            value={value.description}
            onChange={(e) => onChange({ ...value, description: e.target.value })}
            rows={4}
          />
        </div>

        <div className="space-y-2">
          <Label>Amount</Label>
          <Input
            type="number"
            value={value.amount}
            onChange={(e) => onChange({ ...value, amount: Number(e.target.value) })}
          />
        </div>

        <PreparedBySelect
          className="space-y-2"
          value={value.preparedBy}
          onChange={(preparedBy) => onChange({ ...value, preparedBy })}
        />
      </div>

      <div className="w-full lg:w-2/3 flex flex-col">
        <div className="bg-card p-4 rounded-t-lg border border-b-0 flex justify-between items-center">
          <h2 className="text-base font-bold">Document Preview</h2>
          {pdfUrl && (
            <a
              href={pdfUrl}
              download={`Debit_Note_${(value.debitNoteNumber || "draft").replace(/\//g, "_")}.pdf`}
              className="text-sm bg-emerald-600 text-white py-1 px-3 rounded hover:bg-emerald-700 transition-colors"
            >
              Download PDF
            </a>
          )}
        </div>
        <div className="flex-grow bg-muted border rounded-b-lg overflow-hidden min-h-[600px]">
          {pdfUrl ? (
            <iframe src={pdfUrl} className="w-full h-full border-none" title="PDF Preview" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-muted-foreground">
              {isGenerating
                ? "Loading document preview..."
                : "Select a client to preview the debit note"}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}