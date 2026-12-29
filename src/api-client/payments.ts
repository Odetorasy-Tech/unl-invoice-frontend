// Receive payments: open invoices with suggested deductions, receipts and knock-off.
import { refreshAfterChange } from "./refresh";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiUrl, customFetch } from "./custom-fetch";

export type PayDocType = "INVOICE" | "LOCATION_INVOICE" | "DEBIT_NOTE";

export type PaymentSettings = {
  clientId: number;
  deductsVat: boolean;
  whtPercent: number;
  ncdApplies: boolean;
  ncdPercent: number;
  deductionBase: "MARKUP_ELSE_NET" | "NET";
  whtOn: WhtOn;
};

/** what WHT is taken on */
export type WhtOn = "MARKUP" | "REIM" | "BOTH";

export type OpenItem = {
  type: PayDocType;
  id: number;
  number: string;
  currency: string;
  date: string | null;
  description: string;
  amountDue: number;
  paidSoFar: number;
  outstanding: number;
  vat: number;
  base: number;
  baseIsMarkup: boolean;
  markupPart: number;
  reimPart: number;
  noDeductions: boolean;
  deductVat: boolean;
  whtPercent: number;
  whtOn: WhtOn;
  ncdPercent: number;
  sentDate: string | null;
};

export type Receipt = {
  id: number;
  /** our payment ID, e.g. PMT-2026-0001 */
  internalId: string;
  clientId: number;
  clientCode: string;
  clientName: string;
  currency: string;
  amount: number;
  receivedDate: string;
  bankReference: string;
  paymentAdviceNumber: string;
  status: "AWAITING_ADVICE" | "ALLOCATED";
  items: { type: PayDocType; id: number }[];
  notes: string;
  adviceRequestedAt: string | null;
  createdAt: string;
};

export type KnockOffItem = {
  type: PayDocType;
  id: number;
  deductVat: boolean;
  whtPercent: number;
  whtOn: WhtOn;
  ncdPercent: number;
  net?: number | null;
};

const RECEIPTS = ["receipts"];

export function useOpenItems(clientId: number | null, currency: string) {
  return useQuery({
    queryKey: ["open-items", clientId, currency],
    enabled: !!clientId,
    queryFn: () =>
      customFetch<{ settings: PaymentSettings; items: OpenItem[] }>(
        `/api/payments/open-items?clientId=${clientId}&currency=${currency}`,
      ),
  });
}

export function useSavePaymentSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: PaymentSettings) =>
      customFetch<PaymentSettings>(`/api/payments/settings/${s.clientId}`, { method: "PUT", body: JSON.stringify(s) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["open-items"] }),
  });
}

export function useReceipts(status?: string) {
  return useQuery({
    queryKey: [...RECEIPTS, status ?? "all"],
    queryFn: () => customFetch<Receipt[]>(`/api/payments/receipts${status ? `?status=${status}` : ""}`),
  });
}

export type NewReceipt = {
  clientId: number;
  currency: string;
  amount: number;
  receivedDate: string;
  bankReference?: string;
  notes?: string;
  items?: KnockOffItem[];
  knockOff?: boolean;
  mode?: "SETTLE" | "ACTUAL";
  paymentAdviceNumber?: string;
  requestAdvice?: boolean;
};

export function useCreateReceipt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (r: NewReceipt) =>
      customFetch<{ receipt: Receipt; result: { paid: number; partPaid: number } | null; adviceSentTo: string[] | null; adviceError?: string }>(
        "/api/payments/receipts",
        { method: "POST", body: JSON.stringify(r) },
      ),
    onSuccess: () => refreshAfterChange(qc),
  });
}

export function useKnockOffReceipt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; items: KnockOffItem[]; mode: "SETTLE" | "ACTUAL"; paymentAdviceNumber?: string }) =>
      customFetch<{ receipt: Receipt; result: { paid: number; partPaid: number } }>(
        `/api/payments/receipts/${v.id}/knock-off`,
        { method: "POST", body: JSON.stringify(v) },
      ),
    onSuccess: () => refreshAfterChange(qc),
  });
}

export function useUndoReceipt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<Receipt>(`/api/payments/receipts/${id}/undo`, { method: "POST" }),
    onSuccess: () => refreshAfterChange(qc),
  });
}

export function useDeleteReceipt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<void>(`/api/payments/receipts/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: RECEIPTS }),
  });
}

export function useRequestAdvice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      customFetch<{ sentTo: string[] }>(`/api/payments/receipts/${id}/advice`, { method: "POST", body: "{}" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: RECEIPTS }),
  });
}

// ---------------------------------------------------------------- maths (same as the server)

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type RowChoice = { deductVat: boolean; whtPercent: number; whtOn: WhtOn; ncdPercent: number; net?: number | null };

export function whtBase(item: OpenItem, on: WhtOn) {
  return on === "MARKUP" ? item.markupPart : on === "REIM" ? item.reimPart : item.markupPart + item.reimPart;
}

export function rowDeductions(item: OpenItem, c: RowChoice) {
  if (item.noDeductions) return { vat: 0, wht: 0, ncd: 0, net: r2(item.outstanding) };
  const vat = c.deductVat ? r2(item.vat) : 0;
  const wht = r2((whtBase(item, c.whtOn) * (c.whtPercent || 0)) / 100);
  const ncd = r2((item.base * (c.ncdPercent || 0)) / 100);
  return { vat, wht, ncd, net: r2(item.outstanding - vat - wht - ncd) };
}

/** Invoices whose net payable adds up to the amount (exact within 1.00), oldest first if no exact match. */
export function pickForAmount(items: { key: string; net: number }[], amount: number): string[] {
  const target = r2(amount);
  if (items.length && items.length <= 18) {
    let best: string[] | null = null;
    const n = items.length;
    for (let mask = 1; mask < 1 << n; mask++) {
      let sum = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) sum += items[i].net;
      if (Math.abs(r2(sum) - target) <= 1) {
        const pick = items.filter((_, i) => mask & (1 << i)).map((x) => x.key);
        if (!best || pick.length < best.length) best = pick;
      }
    }
    if (best) return best;
  }
  const out: string[] = [];
  let sum = 0;
  for (const it of items) {
    if (sum + it.net > target + 1) continue;
    out.push(it.key);
    sum += it.net;
  }
  return out;
}

// ── Payment detail and payment report ─────────────────────────────────────
// Money withheld by the client on each document a payment settled (all in the document's currency).
export type PaymentAmounts = {
  gross: number;
  vat: number;
  wht: number;
  ncd: number;
  cabotage: number;
  /** bank charges, or the difference when the client paid more (negative) or less than expected */
  bankCharges: number;
  /** cabotage + bank charges/difference */
  otherDeductions: number;
  /** vat + wht + ncd + other */
  totalDeductions: number;
  net: number;
};

export type PaymentLine = PaymentAmounts & {
  paymentLineId: number;
  receiptId: number | null;
  documentType: PayDocType;
  documentId: number;
  documentNumber: string;
  href: string | null;
  clientCode: string;
  clientName: string;
  currency: string;
  paymentDate: string;
  reference: string;
};

export type PaymentDetail = Receipt & {
  lines: PaymentLine[];
  totals: PaymentAmounts;
  /** received but not yet knocked off onto documents */
  unallocated: number;
  advices: { id: number; internalId: string; clientAdviceNumber: string }[];
};

export type PaymentReportGroup = {
  key: string;
  receiptId: number | null;
  /** "" for payments recorded straight on a document (no payment ID) */
  paymentId: string;
  recordedOnDocument: boolean;
  clientCode: string;
  clientName: string;
  currency: string;
  date: string;
  bankReference: string;
  adviceNumbers: string;
  received: number | null;
  documents: string;
  lines: PaymentLine[];
  totals: PaymentAmounts;
};

export type PaymentReport = {
  from: string | null;
  to: string | null;
  payments: PaymentReportGroup[];
  totals: Record<string, PaymentAmounts & { count: number }>;
};

export type PaymentReportFilters = { from?: string; to?: string; clientId?: string; currency?: string };

const reportQuery = (f: PaymentReportFilters) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v && v !== "ALL") p.set(k, v);
  return p.toString();
};

export function usePaymentDetail(id: number) {
  return useQuery({
    queryKey: [...RECEIPTS, "detail", id],
    queryFn: () => customFetch<PaymentDetail>(`/api/payments/receipts/${id}/detail`),
    enabled: id > 0,
  });
}

export const paymentDetailExcelUrl = (id: number) => apiUrl(`/api/payments/receipts/${id}/detail?format=xlsx`);

export function usePaymentReport(f: PaymentReportFilters) {
  const qs = reportQuery(f);
  return useQuery({
    queryKey: [...RECEIPTS, "report", qs],
    queryFn: () => customFetch<PaymentReport>(`/api/payments/report${qs ? `?${qs}` : ""}`),
  });
}

export const paymentReportExcelUrl = (f: PaymentReportFilters) => {
  const qs = reportQuery(f);
  return apiUrl(`/api/payments/report?${qs ? `${qs}&` : ""}format=xlsx`);
};
