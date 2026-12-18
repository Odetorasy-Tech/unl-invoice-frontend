// WCC <-> SE reconciliation: link SEs to WCCs, cover WCCs with SE money (own WCC first, then excess).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";

export type Cur = "USD" | "NGN";

export type WccCoverStatus = "NO_SE" | "SE_UNRECONCILED" | "PARTLY_COVERED" | "COVERED" | "COVERED_BY_EXCESS";

export type WccBalance = Record<Cur, { needed: number; covered: number; direct: number; excess: number; legacy: number; outstanding: number }>;
export type SeBalance = Record<Cur, { amount: number; used: number; left: number }>;

export type Coverage = {
  id: number;
  kind: "DIRECT" | "EXCESS";
  seId: number;
  seNumber: string;
  wccId: number;
  wccNumber: string;
  seCurrency: Cur;
  seAmount: number;
  wccCurrency: Cur;
  wccAmount: number;
  fxRate: number | null;
  note: string;
  createdAt: string;
  reversedAt: string | null;
  reverseReason: string;
};

export type WccBrief = {
  id: number;
  fxRate: number | null;
  wccNumber: string | null;
  clientId: number | null;
  poNumber: string | null;
  wellName: string | null;
  jobDescription: string | null;
  createdAt: string | null;
  status: WccCoverStatus;
  statusLabel: string;
  balance: WccBalance;
};

export type ReconcileOverview = {
  ses: {
    id: number;
    seNumber: string;
    clientId: number | null;
    clientCode: string;
    wccId: number | null;
    wccNumber: string;
    poNumber: string;
    balance: SeBalance;
    hasLeft: boolean;
  }[];
  outstanding: { USD: number; NGN: number; wccs: number };
};

export type ReconcileSe = {
  se: { id: number; seNumber: string; clientId: number | null; wccId: number | null; poNumber: string; balance: SeBalance };
  ownWcc: WccBrief | null;
  ownCovered: boolean;
  otherWccs: WccBrief[];
  coverages: Coverage[];
};

export type WccReconcile = {
  wccId: number;
  status: WccCoverStatus;
  statusLabel: string;
  balance: WccBalance;
  fxRate: number | null;
  ownSes: { id: number; seNumber: string; balance: SeBalance }[];
  coverages: Coverage[];
};

export type CoverInput = { seId: number; wccId: number; seCurrency: Cur; wccCurrency: Cur; amount: number; note?: string };

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ["reconcile"] });
  qc.invalidateQueries({ queryKey: ["wcc-service-entries"] });
  qc.invalidateQueries({ queryKey: ["service-entries"] });
  qc.invalidateQueries({ queryKey: ["se-needs-linking"] });
  qc.invalidateQueries({ queryKey: ["/api/wccs"] });
}

export function useReconcileOverview(clientId?: number) {
  return useQuery({
    queryKey: ["reconcile", "overview", clientId ?? null],
    queryFn: () => customFetch<ReconcileOverview>(`/api/reconcile${clientId ? `?clientId=${clientId}` : ""}`),
  });
}

export function useReconcileSe(seId: number | null | undefined) {
  return useQuery({
    queryKey: ["reconcile", "se", seId],
    enabled: !!seId,
    queryFn: () => customFetch<ReconcileSe>(`/api/reconcile/se/${seId}`),
  });
}

export function useCoverWccs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (covers: CoverInput[]) =>
      customFetch<{ coverages: Coverage[] }>("/api/reconcile/cover", { method: "POST", body: JSON.stringify({ covers }) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useReverseCoverage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) =>
      customFetch<Coverage>(`/api/reconcile/coverages/${id}/reverse`, { method: "POST", body: JSON.stringify({ reason: reason ?? "" }) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useWccCandidates(seId: number | null | undefined) {
  return useQuery({
    queryKey: ["reconcile", "candidates", seId],
    enabled: !!seId,
    queryFn: () => customFetch<{ samePo: WccBrief[]; others: WccBrief[] }>(`/api/service-entries/${seId}/wcc-candidates`),
  });
}

export function useLinkSeToWcc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seId, wccId }: { seId: number; wccId: number }) =>
      customFetch<{ ok: boolean }>(`/api/service-entries/${seId}/link-wcc`, { method: "POST", body: JSON.stringify({ wccId }) }),
    onSuccess: () => invalidate(qc),
  });
}

/** Badge colours per WCC cover status. */
export const COVER_STATUS_STYLE: Record<string, string> = {
  NO_SE: "bg-slate-100 text-slate-700 border-slate-200",
  SE_UNRECONCILED: "bg-amber-50 text-amber-800 border-amber-200",
  PARTLY_COVERED: "bg-sky-50 text-sky-800 border-sky-200",
  COVERED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  COVERED_BY_EXCESS: "bg-violet-50 text-violet-800 border-violet-200",
};
