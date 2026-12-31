// Service entries (WCC -> SE -> invoice), WCC excess knock-offs, and pro forma invoices.
import { refreshAfterChange } from "./refresh";
import { runAsJob } from "./jobs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiUrl, customFetch } from "./custom-fetch";
import { confirmDialog } from "@/components/feedback";

export type SeInvoice = {
  documentType: "INVOICE" | "LOCATION_INVOICE";
  id: number;
  invoiceNumber: string;
  currency: string;
  amount: number;
  invoiceDate: string;
  paid: boolean;
};

export type ServiceEntry = {
  id: number;
  seNumber: string;
  clientId: number | null;
  clientName: string | null;
  wccId: number | null;
  wccNumber: string | null;
  wccDescription: string | null;
  poNumber: string;
  amountUsd: number | null;
  amountNgn: number | null;
  /** own amount, or what its invoices billed before VAT */
  effectiveUsd?: number | null;
  effectiveNgn?: number | null;
  amountFromInvoices?: boolean;
  seDate: string | null;
  notes: string;
  invoices: SeInvoice[];
  invoicedUsd: number;
  invoicedNgn: number;
};

export type ServiceEntryInput = {
  seNumber: string;
  clientId?: number | null;
  wccId?: number | null;
  poNumber?: string;
  amountUsd?: number | null;
  amountNgn?: number | null;
  seDate?: string | null;
  notes?: string;
  /** save even though it looks like an SE already in the app */
  allowDuplicate?: boolean;
};

export type CurrencyBalance = {
  wcc: number;
  se: number;
  covered: number;
  coveredIn: number;
  remaining: number;
  excess: number;
  appliedOut: number;
  available: number;
};

export type ExcessApplication = {
  id: number;
  fromWccId: number;
  toWccId: number;
  fromWccNumber: string | null;
  toWccNumber: string | null;
  currency: "USD" | "NGN";
  amount: number;
  note: string;
  createdAt: string;
};

export type WccServiceEntries = {
  summary: { USD: CurrencyBalance; NGN: CurrencyBalance };
  serviceEntries: ServiceEntry[];
  excessUsed: ExcessApplication[];
  excessReceived: ExcessApplication[];
  reconcile?: import("./reconcile").WccReconcile;
};

export type NeedsLinking = {
  serviceEntries: ServiceEntry[];
  wccs: {
    id: number;
    wccNumber: string;
    clientName: string | null;
    poNumber: string | null;
    jobDescription: string | null;
    totalUsd: number | null;
    totalNgn: number | null;
  }[];
  invoices: {
    documentType: "INVOICE" | "LOCATION_INVOICE";
    id: number;
    invoiceNumber: string;
    clientName: string | null;
    poNumber: string | null;
    invoiceDate: string;
  }[];
};

const SE_KEY = ["service-entries"];

function invalidateSe(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: SE_KEY });
  qc.invalidateQueries({ queryKey: ["wcc-service-entries"] });
  qc.invalidateQueries({ queryKey: ["se-needs-linking"] });
}

export function useServiceEntries(params: { q?: string; clientId?: number; wccId?: number; filter?: "no_wcc" | "no_invoice" } = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== "" && v !== null) qs.set(k, String(v));
  });
  return useQuery({
    queryKey: [...SE_KEY, params],
    queryFn: () => customFetch<ServiceEntry[]>(`/api/service-entries${qs.toString() ? `?${qs}` : ""}`),
  });
}

/** The person chose "Go back" on the duplicate warning: nothing to report. */
export class SeSaveCancelled extends Error {
  constructor() {
    super("Not saved.");
    this.name = "SeSaveCancelled";
  }
}

type SeDuplicateError = { code?: string; duplicates: { id: number; seNumber: string; reason: string }[] };

export function useSaveServiceEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: ServiceEntryInput }) => {
      const send = (body: ServiceEntryInput) =>
        customFetch<ServiceEntry>(id ? `/api/service-entries/${id}` : "/api/service-entries", {
          method: id ? "PUT" : "POST",
          body: JSON.stringify(body),
        });
      try {
        return await send(data);
      } catch (err) {
        // looks like an SE already in the app: show the matches, save only if the person says so
        const info = err instanceof ApiError ? (err.data as SeDuplicateError | null) : null;
        if (info?.code !== "possible_duplicate") throw err;
        const ok = await confirmDialog({
          title: "This SE may be a duplicate",
          description:
            "These SEs look the same:\n\n" +
            info.duplicates.map((d) => `• ${d.seNumber}: ${d.reason}`).join("\n") +
            "\n\nSave this SE anyway?",
          confirmText: "Save anyway",
          cancelText: "Go back",
        });
        if (!ok) throw new SeSaveCancelled();
        return send({ ...data, allowDuplicate: true });
      }
    },
    onSuccess: () => {
      invalidateSe(qc);
      qc.invalidateQueries({ queryKey: ["/api/invoices"] });
    },
  });
}

export function useDeleteServiceEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<void>(`/api/service-entries/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateSe(qc),
  });
}

export function useSyncServiceEntries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      customFetch<{ created: number; linkedToWcc: number; total: number }>("/api/service-entries/sync", { method: "POST" }),
    onSuccess: () => invalidateSe(qc),
  });
}

export function useNeedsLinking() {
  return useQuery({
    queryKey: ["se-needs-linking"],
    queryFn: () => customFetch<NeedsLinking>("/api/service-entries/needs-linking"),
  });
}

export function useLinkInvoiceSe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { documentType: "INVOICE" | "LOCATION_INVOICE"; id: number; seNumber: string }) =>
      customFetch<ServiceEntry>("/api/service-entries/link-invoice", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => invalidateSe(qc),
  });
}

export function useWccServiceEntries(wccId: number | undefined) {
  return useQuery({
    queryKey: ["wcc-service-entries", wccId],
    queryFn: () => customFetch<WccServiceEntries>(`/api/wccs/${wccId}/service-entries`),
    enabled: !!wccId,
  });
}



// ── Pro forma invoices ──────────────────────────────────────────────────

export function useProformas() {
  return useQuery({
    queryKey: ["proformas"],
    queryFn: () => customFetch<any[]>("/api/invoices?proforma=true"),
  });
}

export function useConvertProforma() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, invoiceNumber, invoiceDate, splits }: {
      id: number; invoiceNumber: string; invoiceDate?: string;
      /** turn a pro forma that is not split into a split invoice; amounts stay in its own currency */
      splits?: { percent: number; payableIn: "USD" | "NGN"; bankAccountId?: number | null }[];
    }) =>
      customFetch<any[]>(`/api/invoices/${id}/convert`, {
        method: "POST",
        body: JSON.stringify({ invoiceNumber, invoiceDate, ...(splits ? { splits } : {}) }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["proformas"] });
      qc.invalidateQueries({ queryKey: ["/api/invoices"] });
    },
  });
}

// ── Duplicate check before saving an invoice ────────────────────────────

export type PossibleDuplicate = {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  total: number;
  reason: string;
};

export function findDuplicateInvoices(p: {
  clientId: number;
  period: string;
  total?: number;
  poNumber?: string | null;
  currency?: string;
  excludeId?: number;
  seNumber?: string | null;
  invoiceNumber?: string;
}) {
  const qs = new URLSearchParams({ clientId: String(p.clientId), period: p.period });
  if (p.seNumber) qs.set("seNumber", p.seNumber);
  if (p.invoiceNumber) qs.set("invoiceNumber", p.invoiceNumber);
  if (p.total != null) qs.set("total", p.total.toFixed(2));
  if (p.poNumber) qs.set("poNumber", p.poNumber);
  if (p.currency) qs.set("currency", p.currency);
  if (p.excludeId) qs.set("excludeId", String(p.excludeId));
  return customFetch<PossibleDuplicate[]>(`/api/invoices/duplicates?${qs}`);
}

// ── Offline tracker upload ──────────────────────────────────────────────

export type TrackerKind = "OUT_INV" | "SENT_INV" | "OUT_WCC" | "SENT_WCC" | "PAID" | "BH_OUT" | "BH_PAID" | "BH_ALL";

export type TrackerPreview = {
  sheets: { sheet: string; kind: TrackerKind; label: string; rows: number }[];
  /** sheets of the other tracker in the same file: not uploaded here */
  skipped?: string[];
  /** paid in the app, outstanding on the tracker, no payment advice: will be marked unpaid */
  unpaid?: number;
  /** outstanding on the tracker but left paid (payment advice exists, or paid through a bank receipt) */
  keptPaid?: string[];
  changes: number;
  added: number;
  notFound: string[];
  items: { sheet: string; kind: TrackerKind; row: number; customer: string; invoiceNumbers: string[]; changes: string[] }[];
};

export type TrackerRowView = {
  id: number;
  kind: TrackerKind;
  sheet: string;
  row: number;
  customer: string;
  month: string;
  serviceType: string;
  rig: string;
  invoiceNumbers: string;
  data: Record<string, any>;
  app: { documentType: string; id: number; number: string; sent: boolean; paid: boolean; posted: boolean }[];
};

export type TrackerRows = {
  rows: TrackerRowView[];
  kinds: Record<TrackerKind, string>;
  customers: string[];
  lastImport: { filename: string; at: string; counts: Record<string, number | string> } | null;
};

/** The invoice tracker and the WCC tracker are uploaded and downloaded separately. */
export type TrackerType = "INVOICES" | "WCC";

function trackerForm({ file, clientIds, addMissing, trackerType }: TrackerUpload) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("trackerType", trackerType);
  fd.append("clientIds", clientIds.join(","));
  fd.append("addMissing", addMissing ? "true" : "false");
  return fd;
}

export type TrackerUpload = { file: File; clientIds: number[]; addMissing: boolean; trackerType: TrackerType };

export function usePreviewTracker() {
  return useMutation({
    mutationFn: (u: TrackerUpload) =>
      customFetch<TrackerPreview>("/api/tracker/preview", { method: "POST", body: trackerForm(u) }),
  });
}

export function useImportTracker() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (u: TrackerUpload) =>
      runAsJob<Record<string, number>>("/api/tracker/import", { method: "POST", body: trackerForm(u) }),
    onSuccess: () => refreshAfterChange(qc),
  });
}

export function useTrackerRows(clientIds: number[], trackerType: TrackerType) {
  const ids = clientIds.join(",");
  return useQuery({
    queryKey: ["tracker-rows", ids, trackerType],
    queryFn: () => customFetch<TrackerRows>(`/api/tracker/rows?trackerType=${trackerType}${ids ? `&clientIds=${ids}` : ""}`),
  });
}

export type TrackerSchedule = {
  sheets: { kind: TrackerKind; label: string; rows: number; fromApp: number }[];
  fileName: string;
};

export function useTrackerSchedule(clientIds: number[], trackerType: TrackerType) {
  const ids = clientIds.join(",");
  return useQuery({
    queryKey: ["tracker-schedule", ids, trackerType],
    enabled: !!ids,
    queryFn: () => customFetch<TrackerSchedule>(`/api/tracker/schedule?trackerType=${trackerType}&clientIds=${ids}`),
  });
}

export function trackerScheduleUrl(clientIds: number[], trackerType: TrackerType) {
  return apiUrl(`/api/tracker/schedule/download?trackerType=${trackerType}&clientIds=${clientIds.join(",")}`);
}


export type SeBilling = {
  found: boolean;
  seNumber?: string;
  currency?: string;
  amount?: number | null;
  invoiced?: number;
  left?: number | null;
};

/** What is left to invoice on an SE in one currency, before VAT. */
export function useSeBilling(seNumber: string, currency: string) {
  const n = seNumber.trim();
  return useQuery({
    queryKey: ["se-billing", n.toUpperCase(), currency],
    enabled: n.length >= 3 && !!currency,
    staleTime: 30_000,
    queryFn: () =>
      customFetch<SeBilling>(
        `/api/service-entries/billing?seNumber=${encodeURIComponent(n)}&currency=${encodeURIComponent(currency)}`,
      ),
  });
}

/** Undoes an excess move made the old way (before the Reconcile page). */
export function useDeleteWccExcess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<void>(`/api/wcc-excess/${id}`, { method: "DELETE" }),
    onSuccess: () => refreshAfterChange(qc),
  });
}
