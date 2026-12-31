import { useEffect } from "react";
import { useLocation } from "wouter";

/**
 * The browser tab shows which page you are on: "Invoices · Uniterm Invoice App".
 * The app name comes from index.html's <title>, so it is not repeated here.
 */
const APP = typeof document !== "undefined" ? document.title || "Uniterm Invoice App" : "";

// first match wins: put the specific paths before the general ones
const PAGES: [RegExp, string][] = [
  [/^\/(dashboard)?$/, "Dashboard"],
  [/^\/login$/, "Sign in"],
  [/^\/profile$/, "My profile"],
  [/^\/invoices\/new$/, "New invoice"],
  [/^\/invoices\/[^/]+\/edit$/, "Edit invoice"],
  [/^\/invoices\/[^/]+\/copy$/, "Copy invoice"],
  [/^\/invoices\/[^/]+\/print$/, "Print invoice"],
  [/^\/invoices\/[^/]+\/package$/, "Invoice package"],
  [/^\/invoices\/[^/]+$/, "Invoice"],
  [/^\/invoices$/, "Invoices"],
  [/^\/reimbursable\/new$/, "New reimbursable"],
  [/^\/location-invoices\/new$/, "New location invoice"],
  [/^\/location-invoices\/[^/]+\/edit$/, "Edit location invoice"],
  [/^\/location-invoices\/[^/]+\/print$/, "Print location invoice"],
  [/^\/location-invoices\/[^/]+$/, "Location invoice"],
  [/^\/location-invoices$/, "Location invoices"],
  [/^\/tracking$/, "Tracking"],
  [/^\/postings$/, "Postings"],
  [/^\/reports$/, "Reports"],
  [/^\/approvals(\/[^/]+)?$/, "Approvals"],
  [/^\/service-entries$/, "Service entries"],
  [/^\/reconcile$/, "Reconcile"],
  [/^\/proformas$/, "Pro formas"],
  [/^\/tracker$/, "Tracker"],
  [/^\/receive-payment$/, "Receive payment"],
  [/^\/payment-advices$/, "Payment advices"],
  [/^\/payments\/report$/, "Payment report"],
  [/^\/payments\/unpaid$/, "Unpaid invoices"],
  [/^\/payments\/[^/]+$/, "Payment"],
  [/^\/stuck$/, "Needs attention"],
  [/^\/settings(\/[^/]+)?$/, "Settings"],
  [/^\/debit-notes\/new$/, "New debit note"],
  [/^\/debit-notes\/[^/]+\/edit$/, "Edit debit note"],
  [/^\/debit-notes\/[^/]+$/, "Debit note"],
  [/^\/debit-notes$/, "Debit notes"],
  [/^\/wcc\/new$/, "New WCC"],
  [/^\/wcc\/[^/]+\/edit$/, "Edit WCC"],
  [/^\/wcc\/[^/]+$/, "WCC"],
  [/^\/wcc$/, "WCCs"],
];

export function pageName(path: string): string {
  const p = path.replace(/\/+$/, "") || "/";
  return PAGES.find(([re]) => re.test(p))?.[1] ?? "Page not found";
}

/** Keeps the tab title in step with the page. A page can add a detail, e.g. the invoice number. */
export function PageTitle() {
  const [path] = useLocation();
  useEffect(() => {
    document.title = `${pageName(path)} · ${APP}`;
  }, [path]);
  return null;
}

/** For detail pages: "Invoice INV-0042 · Uniterm Invoice App". Call once the record has loaded. */
export function usePageDetail(detail: string | null | undefined) {
  const [path] = useLocation();
  useEffect(() => {
    if (detail) document.title = `${pageName(path)} ${detail} · ${APP}`;
  }, [path, detail]);
}
