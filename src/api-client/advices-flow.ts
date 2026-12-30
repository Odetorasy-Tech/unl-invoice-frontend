// Payment advices (our own ID PA-2026-0001), document flow, and the download reports.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiUrl, customFetch } from "./custom-fetch";

export type AdviceDocType = "INVOICE" | "LOCATION_INVOICE" | "DEBIT_NOTE";

export type AdviceSource = "LOGGED" | "RECEIPT" | "DOCUMENT";

export type PaymentAdviceItem = {
  documentType: AdviceDocType;
  documentId: number;
  number?: string;
  gross: number;
  /** VAT withheld by the client */
  vat: number;
  wht: number;
  ncd: number;
  net: number;
};

export type PaymentAdvice = {
  id: number;
  internalId: string;
  clientId: number;
  clientCode: string;
  clientName: string;
  clientAdviceNumber: string;
  adviceDate: string | null;
  currency: "USD" | "NGN";
  amount: number;
  receiptId: number | null;
  /** LOGGED: logged by hand · RECEIPT: made when a bank receipt was knocked off · DOCUMENT: payment recorded on the document */
  source: AdviceSource;
  sourceLabel: string;
  /** The payment ID (PMT-2026-0001) of the bank receipt it is linked to. */
  paymentId: string | null;
  notes: string;
  cancelledAt: string | null;
  createdAt: string;
  items?: PaymentAdviceItem[];
};

export type PaymentAdviceInput = {
  clientId: number;
  clientAdviceNumber?: string;
  adviceDate?: string | null;
  currency: "USD" | "NGN";
  notes?: string;
  items: { documentType: AdviceDocType; documentId: number; gross: number; vat?: number; wht?: number; ncd?: number; net?: number | null }[];
};

const ADVICES = ["payment-advices"];

/** The advice as a PDF (opens in a new tab, ready to print). */
export const paymentAdvicePdfUrl = (id: number) => apiUrl(`/api/payment-advices/${id}/pdf`);

/** Cancelled advices are left out unless status is "cancelled" (or "all"). */
export function usePaymentAdvices(clientId?: number, q?: string, source?: AdviceSource, status?: "cancelled" | "all") {
  return useQuery({
    queryKey: [...ADVICES, clientId ?? null, q ?? "", source ?? "", status ?? ""],
    queryFn: () => {
      const p = new URLSearchParams();
      if (clientId) p.set("clientId", String(clientId));
      if (q) p.set("q", q);
      if (source) p.set("source", source);
      if (status) p.set("status", status);
      return customFetch<PaymentAdvice[]>(`/api/payment-advices?${p}`);
    },
  });
}

export function useSavePaymentAdvice(id?: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PaymentAdviceInput) =>
      customFetch<PaymentAdvice>(id ? `/api/payment-advices/${id}` : "/api/payment-advices", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ADVICES });
      qc.invalidateQueries({ queryKey: ["document-flow"] });
    },
  });
}

export function useCancelPaymentAdvice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<PaymentAdvice>(`/api/payment-advices/${id}/cancel`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ADVICES }),
  });
}

// ---------------------------------------------------------------- document flow

export type FlowStep = { key: string; label: string; done: boolean; date: string | null; ref: string | null; href: string | null; note: string | null };
export type FlowInvoice = { documentType: "INVOICE" | "LOCATION_INVOICE"; id: number; number: string; se: { id: number; number: string } | null; steps: FlowStep[] };
export type DocumentFlow = {
  origin: { kind: "WCC" | "PFI"; id: number; number: string; title?: string; date: string | null; sent: string | null; href: string } | null;
  ses: { id: number; number: string; date: string | null; href: string; invoices: FlowInvoice[] }[];
  loose: FlowInvoice[];
  stages: string[];
};
export type FlowKind = "WCC" | "PFI" | "SE" | "INVOICE" | "LOCATION_INVOICE";

export function useDocumentFlow(kind: FlowKind, id: number | null | undefined) {
  return useQuery({
    queryKey: ["document-flow", kind, id],
    enabled: !!id,
    queryFn: () => customFetch<DocumentFlow>(`/api/document-flow/${kind}/${id}`),
  });
}

// ---------------------------------------------------------------- reports (direct downloads)

function qs(params: Record<string, string | number | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const reportUrls = {
  ageing: (clientId?: number | null, stage: "sent" | "all" = "all") => apiUrl(`/api/reports/ageing/download${qs({ clientId, stage })}`),
  tradeReceivables: (asAt?: string, clientId?: number | null) => apiUrl(`/api/reports/trade-receivables/download${qs({ asAt, clientId })}`),
  seReport: (locationId?: number | null, clientId?: number | null) => apiUrl(`/api/reports/se/download${qs({ locationId, clientId })}`),
  location: (locationId: number, asAt?: string) => apiUrl(`/api/reports/location/download${qs({ locationId, asAt })}`),
  fullTracker: (clientIds: number[]) => apiUrl(`/api/tracker/schedule/download?trackerType=FULL&clientIds=${clientIds.join(",")}`),
};
