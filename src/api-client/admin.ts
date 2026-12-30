// Users & roles, audit log, reports, reminders and automations.
import { refreshAfterChange } from "./refresh";
import { runAsJob } from "./jobs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiUrl, customFetch } from "./custom-fetch";
import { useCurrentUser, type SafeUser } from "./auth";
import type { PendingPaymentRow } from "./sap";

// ── Roles ────────────────────────────────────────────────────────────────
export type Role = "VIEWER" | "PREPARER" | "APPROVER" | "ADMIN";
export const ROLES: { value: Role; label: string; help: string }[] = [
  { value: "VIEWER", label: "Viewer", help: "Sees everything, changes nothing" },
  { value: "PREPARER", label: "Preparer", help: "Creates and edits invoices, WCCs, debit notes; sends emails" },
  { value: "APPROVER", label: "Approver", help: "Also payments, posting, SAP batches, deletes, reminders" },
  { value: "ADMIN", label: "Admin", help: "Also settings, clients, banks, users, audit log" },
];
const RANK: Record<Role, number> = { VIEWER: 0, PREPARER: 1, APPROVER: 2, ADMIN: 3 };

/** True when the signed-in user has at least this role. */
export function useHasRole(min: Role): boolean {
  const { data } = useCurrentUser();
  const role = ((data?.user as (SafeUser & { role?: Role }) | null)?.role ?? "VIEWER") as Role;
  return RANK[role] >= RANK[min];
}

// ── Users ────────────────────────────────────────────────────────────────
export type AdminUser = SafeUser & { role: Role };

export function useAdminUsers(enabled = true) {
  return useQuery({ queryKey: ["admin-users"], queryFn: () => customFetch<AdminUser[]>("/api/users"), enabled });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { email: string; firstName: string; lastName: string; position?: string; role: Role }) =>
      customFetch<{ user: AdminUser; temporaryPassword: string }>("/api/users", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<{ role: Role; firstName: string; lastName: string; position: string }> }) =>
      customFetch<AdminUser>(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });
}

export function useResetUser() {
  return useMutation({
    mutationFn: ({ id, resetMfa }: { id: string; resetMfa: boolean }) =>
      customFetch<{ temporaryPassword: string; mfaReset: boolean }>(`/api/users/${id}/reset`, {
        method: "POST",
        body: JSON.stringify({ resetMfa }),
      }),
  });
}

// ── Audit log ────────────────────────────────────────────────────────────
export type AuditRow = {
  id: number;
  userId: string | null;
  userEmail: string | null;
  method: string;
  path: string;
  statusCode: number;
  objectType: string | null;
  objectId: string | null;
  summary: unknown;
  ipAddress: string | null;
  createdAt: string;
};

export function useAuditLogs(f: { userId?: string; objectType?: string; before?: number | null }) {
  const p = new URLSearchParams();
  if (f.userId) p.set("userId", f.userId);
  if (f.objectType) p.set("objectType", f.objectType);
  if (f.before) p.set("before", String(f.before));
  const s = p.toString();
  return useQuery({
    queryKey: ["audit-logs", f],
    queryFn: () => customFetch<{ rows: AuditRow[]; nextBefore: number | null }>(`/api/audit-logs${s ? `?${s}` : ""}`),
  });
}

// ── Reports ──────────────────────────────────────────────────────────────
type Money = Record<string, number>;

export type CashForecast = {
  asOf: string;
  weeks: { weekStart: string; weekEnd: string; totals: Money; count: number }[];
  late: Money;
  beyond: Money;
  unknownDate: Money;
  clientDelays: { clientId: number; clientCode: string | null; avgDaysLate: number; payments: number }[];
};

export function useCashForecast(f: { weeks?: number; clientId?: number | null; currency?: string | null }) {
  const p = new URLSearchParams();
  if (f.weeks) p.set("weeks", String(f.weeks));
  if (f.clientId) p.set("clientId", String(f.clientId));
  if (f.currency) p.set("currency", f.currency);
  return useQuery({
    queryKey: ["cash-forecast", f],
    queryFn: () => customFetch<CashForecast>(`/api/reports/cash-forecast?${p.toString()}`),
  });
}

export type WccToInvoiceRow = {
  wccId: number;
  wccNumber: string;
  wccType: string;
  clientId: number;
  clientCode: string | null;
  jobDescription: string | null;
  wellName: string | null;
  poNumber: string | null;
  invoicingSourceType: string | null;
  invoicingSourceDate: string | null;
  createdAt: string | null;
  linesTotal: number;
  linesPending: number;
  pendingUsd: number;
  pendingNgn: number;
  daysWaiting: number | null;
  readyToInvoice: boolean;
};

export function useWccsToInvoice(clientId?: number | null) {
  return useQuery({
    queryKey: ["wccs-to-invoice", clientId ?? null],
    queryFn: () =>
      customFetch<{ rows: WccToInvoiceRow[]; totals: { count: number; usd: number; ngn: number } }>(
        `/api/reports/wccs-to-invoice${clientId ? `?clientId=${clientId}` : ""}`,
      ),
  });
}

export function wccsToInvoiceExportUrl() {
  return apiUrl("/api/reports/wccs-to-invoice?format=xlsx");
}

export type WeeklySummaryRow = {
  reportName: string;
  currency: string;
  sentCount?: number;
  sentAmount?: number;
  paidGross?: number;
  wht?: number;
  ncd?: number;
  net?: number;
  outstanding?: number;
  overdue?: number;
  _bold?: boolean;
};

export type WeeklyReport = {
  start: string;
  end: string;
  summary: WeeklySummaryRow[];
  sent: { reportName: string; number: string; date: string; description: string; currency: string; amount: number; sentDate: string; dueDate: string | null }[];
  paid: { reportName: string; number: string; description: string; currency: string; paymentDate: string; gross: number; wht: number; ncd: number; net: number; reference: string | null }[];
  outstanding: (PendingPaymentRow & { reportName: string })[];
};

export function useWeeklyReport(range: { start?: string; end?: string }) {
  const p = new URLSearchParams();
  if (range.start && range.end) {
    p.set("start", range.start);
    p.set("end", range.end);
  }
  return useQuery({
    queryKey: ["weekly-report", range],
    queryFn: () => customFetch<WeeklyReport>(`/api/reports/weekly?${p.toString()}`),
  });
}

export function weeklyReportExportUrl(start: string, end: string) {
  return apiUrl(`/api/reports/weekly?start=${start}&end=${end}&format=xlsx`);
}

export function useSendWeeklyReport() {
  return useMutation({
    mutationFn: (data: { start?: string; end?: string; recipients?: string[] }) =>
      customFetch<{ status: string }>("/api/reports/weekly/send", { method: "POST", body: JSON.stringify(data) }),
  });
}

// ── Reminders ────────────────────────────────────────────────────────────
export type ReminderPreview = {
  clientId: number;
  clientCode: string;
  clientName: string;
  enabled: boolean;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  count: number;
  totals: Money;
  rows: PendingPaymentRow[];
};

export function useReminderPreview(minDays?: number | null) {
  return useQuery({
    queryKey: ["reminders-preview", minDays ?? null],
    queryFn: () =>
      customFetch<ReminderPreview[]>(`/api/reminders/preview${minDays != null ? `?minDays=${minDays}` : ""}`),
  });
}

export type ReminderResult = { clientCode: string; status: "SENT" | "FAILED" | "SKIPPED"; error: string | null; count?: number };

export function useSendReminders() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { clientIds: number[]; minDays?: number | null }) =>
      runAsJob<{ results: ReminderResult[] }>("/api/reminders/send", {
        method: "POST",
        body: JSON.stringify(data.minDays == null ? { clientIds: data.clientIds } : data),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email-logs"] }),
  });
}

// ── Automations ──────────────────────────────────────────────────────────
export type AutomationSettings = {
  remindersEnabled: boolean;
  reminderMinDaysOverdue: number;
  weeklyReportEnabled: boolean;
  weeklyReportRecipients: string[];
  weeklySapEnabled: boolean;
  sapBatchRecipients: string[];
  /** daily digest time (Lagos hour, 0-23); each person turns it on in My profile */
  digestHour: number;
  /** weekly statements of account to the clients ticked here */
  statementsEnabled: boolean;
  statementsWeekday: number; // 0 = Monday
  statementsHour: number;
  statementsClientIds: number[];
  schedule: Record<string, string>;
};

export function useAutomationSettings() {
  return useQuery({ queryKey: ["automation-settings"], queryFn: () => customFetch<AutomationSettings>("/api/automation/settings") });
}

export function useUpdateAutomationSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Omit<AutomationSettings, "schedule">>) =>
      customFetch<AutomationSettings>("/api/automation/settings", { method: "PUT", body: JSON.stringify(data) }),
    onSuccess: (d) => qc.setQueryData(["automation-settings"], d),
  });
}

export type JobName = "reminders" | "weekly-report" | "weekly-sap" | "digest" | "statements";

export function useRunJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (job: JobName) => runAsJob<Record<string, unknown>>(`/api/automation/run/${job}`, { method: "POST" }),
    onSuccess: () => refreshAfterChange(qc),
  });
}

export type ClientReportSettings = { clientId: number; label: string; splitKeywords: string[] };

export function useClientReportSettings(clientId: number | null) {
  return useQuery({
    queryKey: ["client-report-settings", clientId],
    queryFn: () => customFetch<ClientReportSettings>(`/api/clients/${clientId}/report-settings`),
    enabled: !!clientId,
  });
}

export function useUpdateClientReportSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, data }: { clientId: number; data: { label?: string; splitKeywords?: string[] } }) =>
      customFetch<ClientReportSettings>(`/api/clients/${clientId}/report-settings`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: (d) => qc.setQueryData(["client-report-settings", d.clientId], d),
  });
}

// ── Bulk invoices ────────────────────────────────────────────────────────
export type BulkInvoicePlan = {
  group: string;
  row: number;
  clientCode: string;
  invoiceNumber: string;
  invoiceCount: number;
  lines: number;
  currency: string;
  split: string;
  total: number;
  proforma?: boolean;
  period?: string;
  possibleDuplicates?: string[];
};

export type BulkInvoiceResult = {
  ok: boolean;
  created: number;
  invoices: BulkInvoicePlan[];
  errors: string[];
  warnings?: string[];
};

export function bulkInvoiceTemplateUrl() {
  return apiUrl("/api/invoices/bulk/template");
}

/** dryRun=true only checks. Returns the result body even when the file has errors. */
export function useBulkCreateInvoices() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, dryRun }: { file: File; dryRun: boolean }) => {
      const form = new FormData();
      form.append("file", file);
      // runs in the background on the API: a big sheet no longer hits the 26 s proxy limit
      try {
        return await runAsJob<BulkInvoiceResult>(`/api/invoices/bulk${dryRun ? "?dryRun=true" : ""}`, {
          method: "POST",
          body: form,
        });
      } catch (err) {
        // a sheet with mistakes comes back as a list of errors to show, not as a failure
        const data = (err as { data?: { errors?: unknown } }).data;
        if (data && Array.isArray(data.errors)) return data as unknown as BulkInvoiceResult;
        throw err;
      }
    },
    onSuccess: (r, v) => {
      if (!v.dryRun && r.created) refreshAfterChange(qc);
    },
  });
}

// ── Ageing / statements of account ──────────────────────────────────────
export const AGEING_BUCKETS = ["Not due", "1-30 days", "31-60 days", "61-90 days", "Over 90 days", "No due date"] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];
export type AgeingSummaryRow = { clientId: number; clientName: string; currency: string; total: number; count: number } & Record<AgeingBucket, number>;
export type AgeingRow = {
  documentType: string;
  id: number;
  number: string;
  date: string;
  clientId: number;
  clientName: string;
  currency: string;
  amountDue: number;
  received: number;
  outstanding: number;
  sentDate: string | null;
  dueDate: string | null;
  daysOverdue: number | null;
  aging: AgeingBucket;
};
export type AgeingReport = {
  buckets: AgeingBucket[];
  summary: AgeingSummaryRow[];
  totals: Record<string, Record<AgeingBucket | "total" | "count", number>>;
  rows: AgeingRow[];
};

export function useAgeing(params: { clientId?: number | null; stage: "sent" | "all" }) {
  const qs = new URLSearchParams({ stage: params.stage });
  if (params.clientId) qs.set("clientId", String(params.clientId));
  return useQuery({
    queryKey: ["ageing", params],
    queryFn: () => customFetch<AgeingReport>(`/api/reports/ageing?${qs}`),
  });
}

export function ageingExcelUrl(params: { clientId?: number | null; stage: "sent" | "all" }) {
  const qs = new URLSearchParams({ stage: params.stage });
  if (params.clientId) qs.set("clientId", String(params.clientId));
  return apiUrl(`/api/reports/ageing/download?${qs}`);
}

export function statementPdfUrl(clientId: number, stage: "sent" | "all" = "sent") {
  return apiUrl(`/api/reports/ageing/statement/${clientId}?stage=${stage}`);
}

export function useSendStatements() {
  return useMutation({
    mutationFn: (clientIds: number[]) =>
      customFetch<{ results: { clientId: number; clientName: string; ok: boolean; message: string }[] }>(
        "/api/reports/ageing/send",
        { method: "POST", body: JSON.stringify({ clientIds }) },
      ),
  });
}
