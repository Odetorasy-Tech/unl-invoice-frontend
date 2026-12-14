import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  generateDebitNotePdfBlob,
  DebitNotePayload,
} from "@/lib/generateDebitNotePdf";
import { useListClients } from "@/api-client";

/**
 * Builds the debit note number the usual way: UNL/CODE/YYMM + sequence.
 * We're not wired up to the backend yet, so the sequence is always "01"
 * for now — swap this back to a DB-driven lookup once that lands.
 */
function buildDebitNoteNumber(clientCode: string): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `UNL/${clientCode}/${yy}${mm}01`;
}

export const DebitNoteDashboard: React.FC = () => {
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];

  const [clientId, setClientId] = useState<number | "">("");
  const [date, setDate] = useState<string>(
    new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  );
  const [description, setDescription] = useState(
    "Being Amount for Rig Move from ASSN 007 to ISENI 07...",
  );
  const [amount, setAmount] = useState<number>(0);
  const [currency, setCurrency] = useState<"USD" | "NGN">("USD");
  const [preparedBy, setPreparedBy] = useState("");

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId),
    [clients, clientId],
  );

  // ── Auto-generate the debit note number: UNL/CODE/YYMM01 ──
  const debitNoteNumber = useMemo(() => {
    if (!selectedClient?.code) return "";
    return buildDebitNoteNumber(selectedClient.code);
  }, [selectedClient]);

  const formData: DebitNotePayload = {
    debitNoteNumber,
    clientName: selectedClient?.name ?? "",
    date,
    description,
    amount,
    currency,
    preparedBy,
  };

  const updatePreview = useCallback(async () => {
    if (!selectedClient) {
      setPdfUrl(null);
      return;
    }
    setIsGenerating(true);
    try {
      const blob = await generateDebitNotePdfBlob(formData);
      const url = URL.createObjectURL(blob);
      setPdfUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev); // Clean up memory
        return url;
      });
    } catch (error) {
      console.error("Failed to generate preview", error);
    } finally {
      setIsGenerating(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedClient,
    debitNoteNumber,
    date,
    description,
    amount,
    currency,
    preparedBy,
  ]);

  useEffect(() => {
    updatePreview();
  }, [updatePreview]);

  return (
    <div className="flex flex-col lg:flex-row gap-8 p-6 bg-gray-50 min-h-screen">
      {/* Form Controls */}
      <div className="w-full lg:w-1/3 bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h2 className="text-xl font-bold mb-6 text-gray-800">
          Debit Note Details
        </h2>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Client
            </label>
            <select
              value={clientId}
              onChange={(e) =>
                setClientId(e.target.value ? Number(e.target.value) : "")
              }
              className="w-full p-2 border rounded focus:ring-2 focus:ring-blue-600 outline-none bg-white"
            >
              <option value="">Select a client…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Debit Note Number
            </label>
            <input
              type="text"
              value={debitNoteNumber || "Select a client to generate"}
              className="w-full p-2 border rounde"
            />
            <p className="text-xs text-gray-400 mt-1">
              Auto-generated as UNL/CODE/YYMM01. Sequence is fixed at 01 until
              backend integration tracks issued numbers.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Date
            </label>
            <input
              type="text"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full p-2 border rounded focus:ring-2 focus:ring-blue-600 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Currency
            </label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as "USD" | "NGN")}
              className="w-full p-2 border rounded focus:ring-2 focus:ring-blue-600 outline-none bg-white"
            >
              <option value="USD">USD - Dollar</option>
              <option value="NGN">NGN - Naira</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              className="w-full p-2 border rounded focus:ring-2 focus:ring-blue-600 outline-none resize-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Amount
            </label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="w-full p-2 border rounded focus:ring-2 focus:ring-blue-600 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Prepared By
            </label>
            <input
              type="text"
              value={preparedBy}
              onChange={(e) => setPreparedBy(e.target.value)}
              placeholder="e.g. Osayanhu Imoisili"
              className="w-full p-2 border rounded focus:ring-2 focus:ring-blue-600 outline-none"
            />
          </div>

          <button
            onClick={updatePreview}
            disabled={isGenerating || !selectedClient}
            className="w-full bg-blue-900 text-white font-semibold py-2 px-4 rounded hover:bg-blue-800 transition-colors mt-4 disabled:opacity-50"
          >
            {isGenerating ? "Updating..." : "Refresh Preview"}
          </button>
        </div>
      </div>

      {/* Live PDF Preview */}
      <div className="w-full lg:w-2/3 flex flex-col">
        <div className="bg-white p-4 rounded-t-lg border border-gray-200 border-b-0 flex justify-between items-center">
          <h2 className="text-lg font-bold text-gray-800">
            Document Preview
          </h2>
          {pdfUrl && (
            <a
              href={pdfUrl}
              download={`Debit_Note_${debitNoteNumber.replace(/\//g, "_")}.pdf`}
              className="text-sm bg-green-600 text-white py-1 px-3 rounded hover:bg-green-700 transition-colors"
            >
              Download PDF
            </a>
          )}
        </div>
        <div className="flex-grow bg-gray-200 border border-gray-200 rounded-b-lg overflow-hidden min-h-[600px]">
          {pdfUrl ? (
            <iframe
              src={pdfUrl}
              className="w-full h-full border-none"
              title="PDF Preview"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-gray-500">
              {selectedClient
                ? "Loading document preview..."
                : "Select a client to preview the debit note"}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};