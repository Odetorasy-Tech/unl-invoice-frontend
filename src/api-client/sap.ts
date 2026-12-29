// Hooks for pending postings / payments and SAP ByD sales-order upload files.
import { refreshAfterChange } from "./refresh";
import { runAsJob } from "./jobs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiUrl, customFetch } from "./custom-fetch";

export type PostingDocType = "INVOICE" | "LOCATION_INVOICE";
export type PostingStatus = "PENDING" | "UPLOADED";

export type PendingPostingRow = {
  documentType: PostingDocType;
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  clientId: number;
  clientCode: string | null;
  clientName: string | null;
  description: string;
  currency: string;
  amount: number;
  sentDate: string | null;
  postingStatus: PostingStatus;
  uploadBatchId: number | null;
  uploadedAt: string | null;
  /** SENDING / UNCERTAIN: a direct send is running, or SAP's answer was lost (check SAP before resending) */
  sapSendState?: "SENDING" | "UNCERTAIN" | null;
};

export type PendingPaymentRow = {
  documentType: PostingDocType | "DEBIT_NOTE";
  id: number;
  number: string;
  date: string;
  clientId: number;
  clientCode: string | null;
  clientName: string | null;
  description: string;
  currency: string;
  amountDue: number;
  received: number;
  outstanding: number;
  sentDate: string | null;
  dueDate: string | null;
  daysOverdue: number | null;
  aging: string;
  posted: boolean | null;
  sapSalesOrderNumber: string | null;
};

type Totals = Record<string, { count: number; amount: number }>;

export type TrackingFilters = { clientId?: number | null; currency?: string | null };

function qs(params: Record<string, string | number | null | undefined>) {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== "all-clients") p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function usePendingPostings(f: TrackingFilters & { status?: PostingStatus | null }) {
  return useQuery({
    queryKey: ["pending-postings", f],
    queryFn: () =>
      customFetch<{ rows: PendingPostingRow[]; totals: Totals }>(
        `/api/tracking/pending-postings${qs({ clientId: f.clientId, currency: f.currency, status: f.status })}`,
      ),
  });
}

export function usePendingPayments(f: TrackingFilters & { stage?: "all" | "sent" | "posted" }) {
  return useQuery({
    queryKey: ["pending-payments", f],
    queryFn: () =>
      customFetch<{ rows: PendingPaymentRow[]; totals: Totals; aging: Record<string, Record<string, number>> }>(
        `/api/tracking/pending-payments${qs({ clientId: f.clientId, currency: f.currency, stage: f.stage })}`,
      ),
  });
}

/** Excel export URL for either list (uses the session cookie). */
export function trackingExportUrl(
  kind: "pending-postings" | "pending-payments",
  params: Record<string, string | number | null | undefined>,
) {
  return apiUrl(`/api/tracking/${kind}${qs({ ...params, format: "xlsx" })}`);
}

export function useMarkPosted() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      items: { documentType: PostingDocType; id: number; sapSalesOrderNumber?: string | null }[];
      posted?: boolean;
    }) => customFetch<{ updated: number }>("/api/tracking/mark-posted", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => refreshAfterChange(qc),
  });
}

// ── SAP files ────────────────────────────────────────────────────────────
export type SapDocRef = { documentType: PostingDocType; id: number; postingDate?: string | null };

export type SapPreview = {
  postingDate: string;
  ready: boolean;
  files: {
    documentType: PostingDocType;
    documentId: number;
    invoiceNumber: string;
    clientName: string;
    problems: string[];
    /** bulk posting: period month-end if made in a later month, else the day it was made */
    suggestedDate?: string | null;
    chosenByHand?: boolean;
    salesOrder: null | {
      accountId: string;
      salesUnit: string;
      description: string;
      externalReference: string;
      currency: string;
      postingDate: string;
      items: { productId: string; quantity: number; itemType: string; amount: number | null }[];
    };
    warnings?: string[];
  }[];
};

export function useSapPreview() {
  return useMutation({
    mutationFn: (data: { items: SapDocRef[]; postingDate?: string | null }) =>
      customFetch<SapPreview>("/api/sap/preview", { method: "POST", body: JSON.stringify(data) }),
  });
}

/** Generates the batch and downloads the zip of upload files. */
export function useGenerateSapBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: { items: SapDocRef[]; postingDate?: string | null }) => {
      const res = await fetch(apiUrl("/api/sap/batches"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const err = new Error(body.error || "Could not generate the SAP files") as Error & { data?: unknown };
        err.data = body;
        throw err;
      }
      const blob = await res.blob();
      const name =
        /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "SAP_Upload_Batch.zip";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      return { name, batchId: Number(res.headers.get("X-Batch-Id")) || null };
    },
    onSuccess: () => refreshAfterChange(qc),
  });
}

export type SapBatch = {
  id: number;
  postingDate: string;
  fileCount: number;
  createdAt: string;
  invoiceNumbers: string[];
  downloadable: boolean;
};

export function useSapBatches() {
  return useQuery({ queryKey: ["sap-batches"], queryFn: () => customFetch<SapBatch[]>("/api/sap/batches") });
}

export function sapBatchDownloadUrl(id: number) {
  return apiUrl(`/api/sap/batches/${id}/download`);
}

export type SapImportResult = {
  file: string;
  invoiceNumber?: string;
  salesOrderId?: string;
  status: string;
};

export function useImportSapResults() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (files: File[]) => {
      const form = new FormData();
      files.forEach((f) => form.append("files", f));
      return customFetch<{ results: SapImportResult[]; posted: number }>("/api/sap/results", {
        method: "POST",
        body: form,
      });
    },
    onSuccess: () => refreshAfterChange(qc),
  });
}

// ── SAP settings ─────────────────────────────────────────────────────────
export type SapSettings = {
  shipFrom: string;
  itemType: string;
  locationSalesUnit: string;
  rigRateSalesUnit: string;
  cateringProductUsd: string;
  cateringProductNgn: string;
  rigRateProductUsd: string;
  rigRateProductNgn: string;
};

export type SapClientConfig = {
  accountId: string;
  salesUnit: string;
  mainProduct: string;
  markupProduct: string;
  noMarkupProduct: string;
  locationSalesUnit: string;
  rigRateSalesUnit: string;
  cateringProductUsd: string;
  cateringProductNgn: string;
  rigRateProductUsd: string;
  rigRateProductNgn: string;
};

export function useSapSettings() {
  return useQuery({ queryKey: ["sap-settings"], queryFn: () => customFetch<SapSettings>("/api/sap/settings") });
}

export function useUpdateSapSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<SapSettings>) =>
      customFetch<SapSettings>("/api/sap/settings", { method: "PUT", body: JSON.stringify(data) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sap-settings"] }),
  });
}

export function useSapClientConfigs() {
  return useQuery({
    queryKey: ["sap-client-configs"],
    queryFn: () =>
      customFetch<{ clientId: number; clientCode: string; clientName: string; config: SapClientConfig | null }[]>(
        "/api/sap/client-configs",
      ),
  });
}

export function useUpdateSapClientConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, data }: { clientId: number; data: Partial<SapClientConfig> }) =>
      customFetch<SapClientConfig>(`/api/clients/${clientId}/sap`, { method: "PUT", body: JSON.stringify(data) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sap-client-configs"] }),
  });
}

// ── Direct to SAP (no Excel upload) ──────────────────────────────────────
export type SapConnection = {
  connected: boolean;
  endpointUrl: string | null;
  username: string | null;
  connectedAt: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
  /** SAP's Query Sales Orders link (blank = next to the manage link) */
  queryEndpointUrl: string | null;
  /** live "is it already in SAP?" checks are set up */
  queryReady: boolean;
};

export function useSapConnection() {
  return useQuery({ queryKey: ["sap-connection"], queryFn: () => customFetch<SapConnection>("/api/sap/connection") });
}

export function useConnectSap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { endpointUrl: string; username: string; password: string }) =>
      customFetch<SapConnection>("/api/sap/connection", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: (d) => qc.setQueryData(["sap-connection"], d),
  });
}

/** Saves (and tests) the Query Sales Orders link. Blank = the link next to the Manage Sales Orders one. */
export function useSetSapQueryLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (queryEndpointUrl: string) =>
      customFetch<SapConnection>("/api/sap/connection", { method: "PUT", body: JSON.stringify({ queryEndpointUrl }) }),
    onSuccess: (d) => qc.setQueryData(["sap-connection"], d),
  });
}

export type SapCheckResult = {
  documentType: "INVOICE" | "LOCATION_INVOICE";
  documentId: number;
  invoiceNumber: string;
  salesOrderId?: string | null;
  /** posted | already set | not in SAP | canceled in SAP | not changed: … | check: … */
  status: string;
};

/** Asks SAP directly whether these invoices are already there. Found ones get their SO number. */
export function useCheckInSap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: { documentType: "INVOICE" | "LOCATION_INVOICE"; id: number }[]) =>
      runAsJob<{ results: SapCheckResult[]; found: number; notInSap: number }>("/api/sap/check", {
        method: "POST",
        body: JSON.stringify({ items }),
      }),
    onSuccess: () => refreshAfterChange(qc),
    onSettled: () => qc.invalidateQueries({ queryKey: ["pending-postings"] }),
  });
}

export function useDisconnectSap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => customFetch<SapConnection>("/api/sap/connection", { method: "DELETE" }),
    onSuccess: (d) => qc.setQueryData(["sap-connection"], d),
  });
}

export type SapDirectResult = {
  documentType: "INVOICE" | "LOCATION_INVOICE";
  documentId: number;
  invoiceNumber: string;
  /** CHECK_SAP: SAP's answer was lost; it may have created the order. Not resent until someone checks. */
  status: "POSTED" | "FAILED" | "SKIPPED" | "OK" | "CHECK_SAP";
  salesOrderId?: string;
  message?: string;
};

export type SapParts = { shipFrom: boolean; price: boolean; attach: boolean };

export type SapDirectItem = { documentType: "INVOICE" | "LOCATION_INVOICE"; id: number; postingDate?: string | null };

/**
 * One invoice per request (keeps each call inside the proxy time limit).
 * check = SAP only checks, nothing is saved. Stops early if SAP rejects the login.
 */
export function useSendToSap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      items,
      postingDate,
      check = false,
      attachPdf = true,
      parts,
      onProgress,
      onResult,
    }: {
      items: SapDirectItem[];
      postingDate: string | null;
      check?: boolean;
      attachPdf?: boolean;
      /** check only: which parts to include ("Find the cause") */
      parts?: SapParts;
      onProgress?: (done: number) => void;
      /** called after each invoice, so the screen can show results as they come */
      onResult?: (r: SapDirectResult) => void;
    }) => {
      const all: SapDirectResult[] = [];
      for (const item of items) {
        // The invoice PDF is made here (same as Download) and uploaded; SAP gets that file.
        let pdfObjectPath = "";
        if (attachPdf && !check) {
          try {
            const { buildAndUpload } = await import("@/lib/document-packages"); // loaded only when needed
            const [built] = await buildAndUpload(item.documentType, [
              { documentId: item.id, filename: `${item.documentType}-${item.id}.pdf` },
            ]);
            pdfObjectPath = built.objectPath;
          } catch {
            pdfObjectPath = ""; // the server makes it instead
          }
        }
        const res = await runAsJob<{ results: SapDirectResult[] }>("/api/sap/direct", {
          method: "POST",
          body: JSON.stringify({ items: [item], postingDate, check, attachPdf, parts, pdfObjectPath }),
        });
        all.push(...res.results);
        res.results.forEach((r) => onResult?.(r));
        onProgress?.(all.length);
        if (res.results.some((r) => r.status === "FAILED" && /login failed/i.test(r.message ?? ""))) break;
      }
      return all;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["pending-postings"] });
      qc.invalidateQueries({ queryKey: ["sap-connection"] });
    },
  });
}

// ── SAP catalog: sales units (project types) and products ────────────────
export type SapCategory = "RIG_RATE" | "CATERING" | "REIMBURSABLE" | "MARKUP" | "SERVICE";
export type SapSalesUnit = { id: number; code: string; name: string; active: boolean };
export type SapProduct = {
  id: number;
  code: string;
  name: string;
  salesUnitId: number;
  salesUnitCode: string;
  salesUnitName: string;
  categories: SapCategory[];
  active: boolean;
};
export type SapCatalog = {
  categories: { code: SapCategory; name: string }[];
  salesUnits: SapSalesUnit[];
  products: SapProduct[];
};

export function useSapCatalog() {
  return useQuery({ queryKey: ["sap-catalog"], queryFn: () => customFetch<SapCatalog>("/api/sap/catalog") });
}

export function useSaveSapSalesUnit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id?: number; data: { code: string; name: string; active?: boolean } }) =>
      customFetch<SapSalesUnit>(id ? `/api/sap/sales-units/${id}` : "/api/sap/sales-units", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sap-catalog"] }),
  });
}

export function useDeleteSapSalesUnit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<void>(`/api/sap/sales-units/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sap-catalog"] }),
  });
}

export function useSaveSapProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id?: number;
      data: { code: string; name: string; salesUnitId: number; categories: SapCategory[]; active?: boolean };
    }) =>
      customFetch<SapProduct>(id ? `/api/sap/products/${id}` : "/api/sap/products", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sap-catalog"] }),
  });
}

export function useDeleteSapProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<void>(`/api/sap/products/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sap-catalog"] }),
  });
}

// ── SAP choices saved on one invoice: one sales unit, a product per line ──
export type InvoiceSapChoices = {
  plan: SapPreview["files"][number];
  /** saved on the invoice; "" = use the default */
  salesUnit: string;
  markupProduct?: string;
  hasMarkup?: boolean;
  lines?: { serialNo: number; description: string; amount: number | null; sapProduct: string; defaultProduct: string }[];
  product?: string; // location invoice
  /** what is used when nothing is picked */
  defaults?: { salesUnit: string; markupProduct?: string; product?: string };
};

const sapChoicesUrl = (docType: PostingDocType, id: number) =>
  docType === "INVOICE" ? `/api/invoices/${id}/sap` : `/api/location-invoices/${id}/sap`;

export function useInvoiceSapChoices(docType: PostingDocType, id: number) {
  return useQuery({
    queryKey: ["sap-choices", docType, id],
    enabled: !!id,
    queryFn: () => customFetch<InvoiceSapChoices>(sapChoicesUrl(docType, id)),
  });
}

export function useSaveInvoiceSapChoices(docType: PostingDocType, id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { salesUnit?: string | null; markupProduct?: string | null; lineProducts?: (string | null)[]; product?: string | null }) =>
      customFetch<InvoiceSapChoices>(sapChoicesUrl(docType, id), { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: (data) => {
      qc.setQueryData(["sap-choices", docType, id], data);
      qc.invalidateQueries({ queryKey: ["pending-postings"] });
    },
  });
}

/** After an unclear SAP answer: save the SO number found in SAP, or (empty) allow sending again. */
export function useResolveSapSend() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { documentType: PostingDocType; id: number; salesOrderNumber: string }) =>
      customFetch<{ id: number; sapSalesOrderNumber: string | null }>("/api/sap/direct/resolve", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pending-postings"] }),
  });
}
