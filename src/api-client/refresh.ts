// After a document changes (invoice, payment, WCC, SE...), refresh what shows documents, money
// and status, but not the settings and look-up lists that such a change never touches.
import type { QueryClient } from "@tanstack/react-query";

const UNCHANGED_BY_DOCUMENTS = new Set([
  "locations", "location", "location-exchange-rate", "sap-catalog", "sap-settings", "sap-connection",
  "sap-client-configs", "admin-users", "microsoft-status", "email-placeholders", "email-templates",
  "automation-settings", "auth", "auth-sessions", "client-report-settings", "audit-logs",
  "/api/clients", "/api/bank-accounts", "/api/auth/users", "/api/settings/company",
]);

export function refreshAfterChange(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (q) => !UNCHANGED_BY_DOCUMENTS.has(String(q.queryKey[0] ?? "")),
  });
}
