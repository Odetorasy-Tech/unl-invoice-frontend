// Hooks for the new backend endpoints: default bank accounts per client,
// email settings, per-client email templates, and sending documents by email.
import { refreshAfterChange } from "./refresh";
import { runAsJob } from "./jobs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch, friendlyHttpMessage } from "./custom-fetch";
import { getListClientsQueryKey } from "./generated/api";

// ── Default bank account per client per currency ─────────────────────────
export type DefaultBankAccounts = { NGN: number | null; USD: number | null };

/** The client list now includes `defaultBankAccounts`; the generated type doesn't know it yet. */
export function clientDefaultBank(
  client: unknown,
  currency: "NGN" | "USD",
): number | null {
  const d = (client as { defaultBankAccounts?: DefaultBankAccounts } | undefined)?.defaultBankAccounts;
  return d?.[currency] ?? null;
}

export function useUpdateClientDefaultBanks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, data }: { clientId: number; data: Partial<DefaultBankAccounts> }) =>
      customFetch<DefaultBankAccounts>(`/api/clients/${clientId}/default-bank-accounts`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: getListClientsQueryKey() }),
  });
}

// ── Email settings ───────────────────────────────────────────────────────
export type EmailProvider = "turbify" | "microsoft_smtp" | "microsoft_oauth" | "microsoft_graph" | "ses" | "console";
export type EmailSettings = {
  generalCc: string[];
  replyTo: string | null;
  provider?: EmailProvider | "";
  fallbackProvider?: EmailProvider | "";
  approvalRequired?: boolean;
  defaultApproverUserId?: string | null;
  defaultApproverEmail?: string;
  defaultProvider?: EmailProvider;
  providers?: { value: EmailProvider; label: string; configured: boolean }[];
};
export type ClientEmailSettings = {
  clientId: number;
  toEmails: string[];
  ccEmails: string[];
  remindersEnabled?: boolean;
  statementToEmails?: string[];
  statementCcEmails?: string[];
};
export type EmailDocumentType = "INVOICE" | "PROFORMA" | "LOCATION_INVOICE" | "WCC" | "REMINDER" | "STATEMENT" | "PAYMENT_ADVICE";
export type EmailTemplate = {
  id: number;
  clientId: number | null;
  locationId?: number | null;
  documentType: EmailDocumentType;
  subject: string;
  body: string;
  unknownPlaceholders: string[];
};
export type Placeholder = { name: string; description: string };

const EMAIL_SETTINGS_KEY = ["email-settings"];
const clientEmailKey = (id: number) => ["client-email-settings", id];
const TEMPLATES_KEY = ["email-templates"];

export function useEmailSettings() {
  return useQuery({
    queryKey: EMAIL_SETTINGS_KEY,
    queryFn: () => customFetch<EmailSettings>("/api/email/settings"),
  });
}

export type MicrosoftStatus = {
  appConfigured: boolean;
  redirectUri: string;
  connected: boolean;
  email: string | null;
  displayName: string | null;
  connectedAt: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
};

export function useMicrosoftStatus() {
  return useQuery({ queryKey: ["microsoft-status"], queryFn: () => customFetch<MicrosoftStatus>("/api/email/microsoft") });
}

/** Gets the Microsoft sign-in link and sends the browser there. */
export function useConnectMicrosoft() {
  return useMutation({
    mutationFn: async () => {
      const { url } = await customFetch<{ url: string }>("/api/email/microsoft/connect", { method: "POST" });
      window.location.assign(url);
    },
  });
}

export function useDisconnectMicrosoft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => customFetch<MicrosoftStatus>("/api/email/microsoft", { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["microsoft-status"] });
      qc.invalidateQueries({ queryKey: EMAIL_SETTINGS_KEY });
    },
  });
}

export function useSendTestEmail() {
  return useMutation({
    mutationFn: (data: { to: string; provider?: EmailProvider }) =>
      customFetch<{ status: string; provider: string; providerLabel: string }>("/api/email/test", {
        method: "POST",
        body: JSON.stringify(data),
      }),
  });
}

export function useUpdateEmailSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<EmailSettings>) =>
      customFetch<EmailSettings>("/api/email/settings", { method: "PUT", body: JSON.stringify(data) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: EMAIL_SETTINGS_KEY }),
  });
}

export function useClientEmailSettings(clientId: number | null) {
  return useQuery({
    queryKey: clientEmailKey(clientId ?? 0),
    queryFn: () => customFetch<ClientEmailSettings>(`/api/clients/${clientId}/email-settings`),
    enabled: !!clientId,
  });
}

export function useUpdateClientEmailSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, data }: { clientId: number; data: { toEmails: string[]; ccEmails: string[]; remindersEnabled?: boolean; statementToEmails?: string[]; statementCcEmails?: string[] } }) =>
      customFetch<ClientEmailSettings>(`/api/clients/${clientId}/email-settings`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: clientEmailKey(v.clientId) }),
  });
}

export function useEmailTemplates() {
  return useQuery({
    queryKey: TEMPLATES_KEY,
    queryFn: () => customFetch<EmailTemplate[]>("/api/email/templates"),
  });
}

export function useEmailPlaceholders() {
  return useQuery({
    queryKey: ["email-placeholders"],
    queryFn: () => customFetch<Record<EmailDocumentType, Placeholder[]>>("/api/email/placeholders"),
    staleTime: Infinity,
  });
}

export function useSaveEmailTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: { id?: number; clientId: number | null; locationId?: number | null; documentType: EmailDocumentType; subject: string; body: string }) =>
      t.id
        ? customFetch<EmailTemplate>(`/api/email/templates/${t.id}`, { method: "PUT", body: JSON.stringify(t) })
        : customFetch<EmailTemplate>("/api/email/templates", { method: "POST", body: JSON.stringify(t) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_KEY }),
  });
}

export function useDeleteEmailTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => customFetch<void>(`/api/email/templates/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_KEY }),
  });
}

// ── Sending documents ────────────────────────────────────────────────────
export type EmailTarget =
  | { kind: "invoice"; id: number }
  | { kind: "location-batch"; splitBatchId: string }
  | { kind: "wcc"; id: number; useEffectiveQuantityOnly?: boolean };

export type EmailMode = "client" | "internal";

export type EmailDraft = {
  documentType: EmailDocumentType;
  documentIds: number[];
  clientId: number;
  clientName: string;
  mode: EmailMode;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  templateId: number | null;
  unknownPlaceholders: string[];
  attachments: { documentId?: number | null; filename: string; supportingDocuments: string[] }[];
};

/** A PDF package made in the browser and uploaded; the server sends this file as-is. */
export type PrebuiltAttachment = { documentId: number; objectPath: string };

export type EmailSendResult = { status: "SENT"; logId: number; to: string[]; cc: string[]; warnings: string[] };

function emailPath(t: EmailTarget) {
  if (t.kind === "invoice") return `/api/invoices/${t.id}/email`;
  if (t.kind === "wcc") return `/api/wccs/${t.id}/email`;
  return `/api/location-invoices/batches/${encodeURIComponent(t.splitBatchId)}/email`;
}

export function useEmailDraft(target: EmailTarget, mode: EmailMode, enabled: boolean) {
  return useQuery({
    queryKey: ["email-draft", emailPath(target), mode],
    queryFn: () => customFetch<EmailDraft>(`${emailPath(target)}?mode=${mode}`),
    enabled,
    staleTime: 0,
  });
}

export function useSendDocumentEmail(target: EmailTarget) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      mode: EmailMode;
      to: string[];
      cc: string[];
      userIds: string[];
      subject: string;
      body: string;
      markAsSent: boolean;
      attachments?: PrebuiltAttachment[];
    }) =>
      runAsJob<EmailSendResult>(emailPath(target), {
        method: "POST",
        body: JSON.stringify({
          ...data,
          useEffectiveQuantityOnly: target.kind === "wcc" ? !!target.useEffectiveQuantityOnly : false,
        }),
      }),
    // Sending to the client can fill in the sent date, so refresh everything.
    onSuccess: () => refreshAfterChange(qc),
  });
}

/** Splits "a@x.com, b@y.com; c@z.com" or one-per-line text into addresses. */
export function parseEmailList(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Best-effort message from the API's {"error": "..."} body. */
/** A message the user can act on, for any error (never "HTTP 500"). */
export function apiErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const e = err as { status?: number; data?: unknown; message?: string } | null;
  if (e && typeof e.status === "number") return friendlyHttpMessage(e.status, e.data ?? null);
  const data = (e?.data ?? null) as { error?: string } | null;
  if (data?.error) return friendlyHttpMessage(400, data);
  const msg = err instanceof Error ? err.message : "";
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return friendlyHttpMessage(0, null);
  if (!msg || /^HTTP \d{3}|undefined|null|is not a function|cannot read/i.test(msg)) return fallback;
  return msg;
}


// ── Supervisor approval ──────────────────────────────────────────────────
type PersonRef = { id: string; name: string; email: string } | null;

export type EmailApproval = {
  id: number;
  documentType: EmailDocumentType;
  bundleKey: string;
  documentIds: number[];
  clientId: number;
  clientName: string | null;
  clientCode: string | null;
  summary: string;
  requestedBy: PersonRef;
  approver: PersonRef;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  markAsSent: boolean;
  requestNote: string;
  status: "PENDING" | "SENT" | "REJECTED" | "FAILED" | "REPLACED";
  decisionNote: string;
  decidedBy: PersonRef;
  decidedAt: string | null;
  error: string;
  createdAt: string;
  attachments?: { filename: string; supportingDocuments: string[] }[];
  canDecide?: boolean;
};

export function useRequestApproval(target: EmailTarget) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      approverEmail: string;
      approverName?: string;
      to: string[];
      cc: string[];
      subject: string;
      body: string;
      markAsSent: boolean;
      note?: string;
      attachments?: PrebuiltAttachment[];
    }) =>
      runAsJob<EmailApproval>(`${emailPath(target)}/request-approval`, {
        method: "POST",
        body: JSON.stringify({
          ...data,
          useEffectiveQuantityOnly: target.kind === "wcc" ? !!target.useEffectiveQuantityOnly : false,
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["approvals"] }),
  });
}

export function useApprovals(f: { status?: string; mine?: boolean }) {
  const p = new URLSearchParams({ status: f.status ?? "PENDING" });
  if (f.mine) p.set("mine", "1");
  return useQuery({
    queryKey: ["approvals", f],
    queryFn: () => customFetch<EmailApproval[]>(`/api/approvals?${p.toString()}`),
    refetchInterval: 60_000,
  });
}

export function useApproval(id: number | null) {
  return useQuery({
    queryKey: ["approvals", "item", id],
    queryFn: () => customFetch<EmailApproval>(`/api/approvals/${id}`),
    enabled: !!id,
  });
}

export function useApprove() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: { to?: string[]; cc?: string[]; subject?: string; body?: string; note?: string } }) =>
      runAsJob<EmailApproval>(`/api/approvals/${id}/approve`, { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => refreshAfterChange(qc),
  });
}

export type ApproveManyResult = { id: number; status: "SENT" | "FAILED"; summary?: string; error?: string };

/** "Approved - send to client" for many at once (4 per request). */
export function useApproveMany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, onProgress }: { ids: number[]; onProgress?: (done: number) => void }) => {
      const all: ApproveManyResult[] = [];
      for (let i = 0; i < ids.length; i += 4) {
        const res = await runAsJob<{ results: ApproveManyResult[] }>("/api/approvals/send", {
          method: "POST",
          body: JSON.stringify({ ids: ids.slice(i, i + 4) }),
        });
        all.push(...res.results);
        onProgress?.(all.length);
      }
      return all;
    },
    onSettled: () => refreshAfterChange(qc),
  });
}

export function useReject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note: string }) =>
      customFetch<EmailApproval>(`/api/approvals/${id}/reject`, { method: "POST", body: JSON.stringify({ note }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["approvals"] }),
  });
}

// ── Email history for one document ──────────────────────────────────────
export type EmailLogEntry = {
  id: number;
  documentType: string;
  documentIds: number[];
  toEmails: string[];
  ccEmails: string[];
  subject: string;
  status: "SENT" | "FAILED";
  provider: string;
  error: string | null;
  sentByUserId: string | null;
  attachments: { filename: string; size: number }[];
  createdAt: string;
};

export function useEmailHistory(documentType: string, documentId: number | undefined) {
  return useQuery({
    queryKey: ["email-history", documentType, documentId],
    queryFn: () =>
      customFetch<EmailLogEntry[]>(`/api/email/logs?documentType=${documentType}&documentId=${documentId}`),
    enabled: !!documentId,
  });
}
