// WCC / Pro Forma Invoice (PFI) <-> SE reconciliation.
// Invoiced SEs count against the WCC/PFI they were issued against by themselves (in SE order; the SE
// that goes past the value carries the excess). Excess is used by hand: WCC excess on WCCs only,
// PFI excess on PFIs only. Statuses: Raised and sent, Partial SE, Fully covered, Excess.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";

export type Cur = "USD" | "NGN";
export type DocKind = "WCC" | "PFI";
export type Money = Record<Cur, number>;

export type CoverStatus = "RAISED_SENT" | "PARTIAL_SE" | "FULLY_COVERED" | "EXCESS" | "COVERED_BY_EXCESS";

export type DocRef = { kind: DocKind; id: number; number: string; title?: string };

export type ExcessMove = {
  id: number;
  /** OLD: a move made the old way (WCC to WCC, before SE-level tracking) */
  kind: "EXCESS" | "DIRECT" | "OLD";
  seId: number | null;
  seNumber: string;
  source: DocRef | null;
  target: DocRef;
  seCurrency: Cur;
  seAmount: number;
  targetCurrency: Cur;
  targetAmount: number;
  fxRate: number | null;
  note: string;
  createdAt: string;
  reversedAt: string | null;
  reverseReason: string;
};

export type SePosition = {
  id: number;
  seNumber: string;
  received: string | null;
  recorded: string | null;
  invoicedOn: string | null;
  invoices: { documentType: string; id: number; invoiceNumber: string; currency: Cur; beforeVat: number }[];
  value: Money;
  invoicedValue: Money;
  allocated: Money;
  excess: Money;
  excessUsed: Money;
  excessAvailable: Money;
  /** this currency's excess that went to cover the other currency (old records) */
  excessCoveredOther?: Money;
  /** more used than there is: needs a move reversed */
  excessOverUsed?: Money;
  excessFlags?: string[];
};

export type DocSummary = {
  kind: DocKind;
  id: number;
  number: string;
  clientId: number | null;
  title: string;
  raised: string | null;
  poNumber?: string;
  status: CoverStatus;
  statusLabel: string;
  fxRate: number | null;
  originalValue: Money;
  totalSeValue: Money;
  totalInvoicedSeValue: Money;
  coveredByOwnSes: Money;
  coveredByExcessReceived: Money;
  outstanding: Money;
  excessGenerated: Money;
  excessUtilised: Money;
  availableExcess: Money;
  excessCoveredOther?: Money;
  excessOverUsed?: Money;
  excessFlags?: string[];
  /** agreed rate (naira per dollar) for moving excess between currencies: the location's rate */
  excessRate?: number | null;
  seCount: number;
  notInvoiced: number;
};

export type DocView = DocSummary & { ses: SePosition[]; excessMoves: ExcessMove[]; oldManualCovers: ExcessMove[] };

/** kept for the WCC page */
export type WccReconcile = DocView;

export type SeStory = {
  id: number;
  seNumber: string;
  clientId: number | null;
  poNumber: string;
  issuedAgainst: (DocRef & { clientId: number | null; title: string; raised: string | null; status: CoverStatus; statusLabel: string; originalValue: Money }) | null;
  position: SePosition | null;
  excessUses: ExcessMove[];
  history: { action: string; detail: string; at: string }[];
};

/** Covers `amount` of the target in targetCurrency: the SE's same-currency excess first,
 *  then the rest from its other currency at the agreed rate. */
export type UseExcessInput = {
  seId: number;
  targetKind: DocKind;
  targetId: number;
  targetCurrency: Cur;
  amount: number;
  note?: string;
};

export type UseExcessPlan = {
  parts: { seCurrency: Cur; seAmount: number; targetAmount: number; fxRate: number | null }[];
  free: Money;
  need: number;
};

export function planExcessUse(body: UseExcessInput) {
  return customFetch<UseExcessPlan>("/api/reconcile/use-excess", { method: "POST", body: JSON.stringify({ ...body, dryRun: true }) });
}

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  for (const key of ["reconcile", "wcc-service-entries", "service-entries", "se-needs-linking", "/api/wccs", "pfi-reconciliation"]) {
    qc.invalidateQueries({ queryKey: [key] });
  }
}

export function useReconcileOverview(kind: DocKind, clientId?: number) {
  return useQuery({
    queryKey: ["reconcile", "overview", kind, clientId ?? null],
    queryFn: () =>
      customFetch<{ kind: DocKind; docs: DocSummary[]; outstanding: Money & { docs: number }; availableExcess: Money }>(
        `/api/reconcile?kind=${kind}${clientId ? `&clientId=${clientId}` : ""}`,
      ),
  });
}

export function useReconcileDoc(kind: DocKind | null, id: number | null | undefined) {
  return useQuery({
    queryKey: ["reconcile", "doc", kind, id],
    enabled: !!kind && !!id,
    queryFn: () => customFetch<DocView>(`/api/reconcile/doc/${kind}/${id}`),
  });
}

export function useSeStory(seId: number | null | undefined) {
  return useQuery({
    queryKey: ["reconcile", "se", seId],
    enabled: !!seId,
    queryFn: () => customFetch<SeStory>(`/api/reconcile/se/${seId}`),
  });
}

/** kept name: the WCC form reads the SE it creates a WCC for */
export const useReconcileSe = useSeStory;

export function useSeSearch(q: string) {
  return useQuery({
    queryKey: ["reconcile", "se-search", q],
    enabled: q.trim().length >= 2,
    queryFn: () =>
      customFetch<{ id: number; seNumber: string; wccId: number | null; pfiId: number | null }[]>(
        `/api/reconcile/se-search?q=${encodeURIComponent(q.trim())}`,
      ),
  });
}

export function useExcessTargets(seId: number | null | undefined) {
  return useQuery({
    queryKey: ["reconcile", "targets", seId],
    enabled: !!seId,
    queryFn: () => customFetch<DocSummary[]>(`/api/reconcile/se/${seId}/targets`),
  });
}

export function useUseExcess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UseExcessInput) =>
      customFetch<ExcessMove[]>("/api/reconcile/use-excess", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useReverseCoverage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) =>
      customFetch<ExcessMove>(`/api/reconcile/coverages/${id}/reverse`, { method: "POST", body: JSON.stringify({ reason: reason ?? "" }) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useSeCandidates(seId: number | null | undefined) {
  return useQuery({
    queryKey: ["reconcile", "candidates", seId],
    enabled: !!seId,
    queryFn: () => customFetch<{ samePo: DocSummary[]; others: DocSummary[] }>(`/api/service-entries/${seId}/candidates`),
  });
}

export function useLinkSe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seId, kind, id }: { seId: number; kind: DocKind; id: number }) =>
      customFetch<{ ok: boolean }>(`/api/service-entries/${seId}/link`, { method: "POST", body: JSON.stringify({ kind, id }) }),
    onSuccess: () => invalidate(qc),
  });
}

export function usePfiReconciliation(invoiceId: number | null | undefined) {
  return useQuery({
    queryKey: ["pfi-reconciliation", invoiceId],
    enabled: !!invoiceId,
    queryFn: () => customFetch<DocView | null>(`/api/invoices/${invoiceId}/pfi-reconciliation`),
  });
}

/** Badge colours per status. */
export const COVER_STATUS_STYLE: Record<string, string> = {
  RAISED_SENT: "bg-slate-100 text-slate-700 border-slate-200",
  PARTIAL_SE: "bg-amber-50 text-amber-800 border-amber-200",
  FULLY_COVERED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  EXCESS: "bg-violet-50 text-violet-800 border-violet-200",
  COVERED_BY_EXCESS: "bg-sky-50 text-sky-800 border-sky-200",
};

export const recMoney = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "$1,000.00 + ₦5,000.00", leaving out a zero currency */
export function moneyText(m: Money | null | undefined, zero = "—") {
  if (!m) return zero;
  const parts = [m.USD ? `$${recMoney(m.USD)}` : "", m.NGN ? `₦${recMoney(m.NGN)}` : ""].filter(Boolean);
  return parts.join(" + ") || zero;
}

// ── Where the excess came from (line by line) ────────────────────────────
export type ExcessReason = "QTY" | "RATE" | "NOT_ON_DOC" | "AMOUNT" | "OTHER";

export type ExcessLine = {
  key: string;
  wccLineId: number | null;
  description: string;
  unit: string;
  currency: Cur;
  allowedQty: number;
  allowedRate: number;
  allowedAmount: number;
  billedQty: number;
  billedRate: number;
  billedAmount: number;
  extraQty: number;
  difference: number;
  /** MATCH · EXCESS (billed more) · SHORT (billed less) · NOT_BILLED · COVERED (by excess on other lines) · USED (its excess covers other lines) */
  state: "MATCH" | "EXCESS" | "SHORT" | "NOT_BILLED" | "COVERED" | "USED";
  billedBy: { seId: number; seNumber: string; invoiceNumber: string; qty: number; rate: number; amount: number; extraQty: number;
    /** the invoice line behind it, so a person can move it to another line */
    lineRef: string; byHand: boolean; description: string }[];
  /** excess from other lines put on this line, and this line's excess put on other lines */
  coveredIn: number;
  coveredOut: number;
  coveredBy: { coverId: number; fromKey: string; fromDescription: string; amount: number; bySe: { seId: number; seNumber: string; amount: number }[] }[];
};

/** A person's choice: the excess on one line covers another line of the same WCC / PFI. */
export type LineCover = {
  id: number;
  fromKey: string;
  toKey: string;
  fromDescription: string;
  toDescription: string;
  currency: Cur;
  amount: number;
  /** what could be used (less than amount when the excess went down later) */
  applied: number;
  bySe: { seId: number; seNumber: string; amount: number }[];
  note: string;
  problem: string;
  createdAt: string;
};

export type ExcessItemInput = {
  seId: number;
  wccLineId?: number | null;
  component: string;
  reason: ExcessReason;
  currency: Cur;
  unit?: string;
  allowedQty?: number | null;
  billedQty?: number | null;
  excessQty?: number | null;
  unitRate?: number | null;
  amount?: number | null;
  note?: string;
};

export type ExcessSuggestion = ExcessItemInput & {
  seNumber: string;
  invoiceNumber: string;
  reasonLabel: string;
  amount: number;
  logged: boolean;
  /** the WCC / PFI line it is on (null: billed but not on the document) */
  lineKey: string | null;
};

export type ExcessItem = ExcessItemInput & {
  id: number;
  seNumber: string | null;
  reasonLabel: string;
  amount: number;
  createdAt: string;
  removedAt: string | null;
  /** false: logged on a line this SE never billed on an invoice, so it is not counted */
  invoiced?: boolean;
};

export type ExcessBreakdown = {
  lines: ExcessLine[];
  notOnDoc: { lineRef: string; byHand: boolean; seId: number; seNumber: string; invoiceNumber: string; description: string; unit: string; currency: Cur; qty: number; rate: number; amount: number }[];
  /** every invoice line of the SEs, and the WCC / PFI line it is counted on ("" = not on it) */
  invoiceLines: { lineRef: string; seId: number; seNumber: string; invoiceNumber: string; description: string; currency: Cur; qty: number; rate: number; amount: number; matchedKey: string; byHand: boolean }[];
  docLines: { key: string; description: string; currency: Cur; rate: number; qty: number }[];
  suggestions: ExcessSuggestion[];
  ses: { id: number; seNumber: string }[];
  covers: LineCover[];
  logged: ExcessItem[];
  excess: Money;
  explained: Money;
  suggestedTotal: Money;
  perSe: { seId: number; seNumber: string; excess: Money; explained: Money }[];
};

export function useExcessBreakdown(kind: DocKind | null, id: number | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["reconcile", "excess-breakdown", kind, id],
    enabled: enabled && !!kind && !!id,
    queryFn: () => customFetch<ExcessBreakdown>(`/api/reconcile/doc/${kind}/${id}/excess-breakdown`),
  });
}

/** Say which WCC / PFI line an invoice line bills. docLineKey "" = not on it, null = back to automatic. */
export function useSetLineLink(kind: DocKind, docId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { lineRef: string; docLineKey: string | null }) =>
      customFetch<ExcessBreakdown>(`/api/reconcile/doc/${kind}/${docId}/line-link`, { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: () => invalidate(qc),
  });
}

/** The excess on line fromKey covers line toKey. amount null = as much as both lines allow. */
export function useAddLineCover(kind: DocKind, docId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { fromKey: string; toKey: string; amount: number | null; note: string }) =>
      customFetch<ExcessBreakdown>(`/api/reconcile/doc/${kind}/${docId}/line-covers`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useRemoveLineCover(kind: DocKind, docId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      customFetch<ExcessBreakdown>(`/api/reconcile/doc/${kind}/${docId}/line-covers/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidate(qc),
  });
}

export function useSaveExcessItem(kind: DocKind, docId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: ExcessItemInput }) =>
      customFetch<ExcessItem>(id ? `/api/reconcile/excess-items/${id}` : `/api/reconcile/doc/${kind}/${docId}/excess-items`, {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reconcile", "excess-breakdown", kind, docId] }),
  });
}

export function useRemoveExcessItem(kind: DocKind, docId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<{ removed: boolean }>(`/api/reconcile/excess-items/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reconcile", "excess-breakdown", kind, docId] }),
  });
}
