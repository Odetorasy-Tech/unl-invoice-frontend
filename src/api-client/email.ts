// Hooks for the new backend endpoints: default bank accounts per client,
// email settings, per-client email templates, and sending documents by email.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";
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
  defaultProvider?: EmailProvider;
  providers?: { value: EmailProvider; label: string; configured: boolean }[];
};
export type ClientEmailSettings = { clientId: number; toEmails: string[]; ccEmails: string[]; remindersEnabled?: boolean };
export type EmailDocumentType = "INVOICE" | "LOCATION_INVOICE" | "WCC" | "REMINDER";
export type EmailTemplate = {
  id: number;
  clientId: number | null;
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
    mutationFn: ({ clientId, data }: { clientId: number; data: { toEmails: string[]; ccEmails: string[]; remindersEnabled?: boolean } }) =>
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
    mutationFn: (t: { id?: number; clientId: number | null; documentType: EmailDocumentType; subject: string; body: string }) =>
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
  attachments: { filename: string; supportingDocuments: string[] }[];
};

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
    }) =>
      customFetch<EmailSendResult>(emailPath(target), {
        method: "POST",
        body: JSON.stringify({
          ...data,
          useEffectiveQuantityOnly: target.kind === "wcc" ? !!target.useEffectiveQuantityOnly : false,
        }),
      }),
    // Sending to the client can fill in the sent date, so refresh everything.
    onSuccess: () => qc.invalidateQueries(),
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
export function apiErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  const data = (err as { data?: { error?: string } } | null)?.data;
  return data?.error || (err instanceof Error ? err.message : fallback);
}
