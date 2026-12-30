import { format, isPast, parseISO } from "date-fns";
import { type Invoice, type LocationInvoice, type DebitNote, customFetch } from "@/api-client";

/* ============================================================
   TYPES
============================================================ */

export type DocumentType =
  | "invoice"
  | "location_invoice"
  | "debit_note";

export type TrackingTab =
  | "all"
  | "invoice"
  | "location_invoice"
  | "debit_note";

export type PaymentStatus =
  | "NOT_PAID"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERPAID";

export type TrackingDocument = {
  id: number;
  type: DocumentType;
  number: string;
  clientId?: number;
  clientName: string;
  clientCode?: string;
  date: string;
  currency: string;
  total: number;

  sentDate?: string | null;
  dueDate?: string | null;
  rejectedDate?: string | null;
  resubmittedDate?: string | null;

  posted: boolean;
  paid: boolean;

  paymentAdviceNumber?: string | null;

  sapSalesOrderNumber?: string | null;
  sapInvoiceNumber?: string | null;

  locationName?: string;
  locationKind?: string;
  description?: string;

  original: Invoice | LocationInvoice | DebitNote;
};

export type Payment = {
  id: number;
  paymentDate: string;
  grossAmount: number;
  vatDeducted?: number | null;
  whtAmount?: number | null;
  ncdAmount?: number | null;
  cabotageTaxAmount?: number | null;
  bankCharges?: number | null;
  netAmountReceived: number;
  reference?: string | null;
};

export type PaymentForm = {
  paymentDate: string;
  grossAmount: string;
  vatDeducted: string;
  whtAmount: string;
  ncdAmount: string;
  cabotageTaxAmount: string;
  bankCharges: string;
  netAmountReceived: string;
  reference: string;
};

export const today = () => format(new Date(), "yyyy-MM-dd");

export const emptyPaymentForm: PaymentForm = {
  paymentDate: today(),
  grossAmount: "",
  vatDeducted: "",
  whtAmount: "",
  ncdAmount: "",
  cabotageTaxAmount: "",
  bankCharges: "",
  netAmountReceived: "",
  reference: "",
};

/* ============================================================
   HELPERS
============================================================ */

export function safeNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function formatMoney(
  amount: number,
  currency: string,
): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency:
      currency === "USD"
        ? "USD"
        : "NGN",
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatDate(
  value?: string | null,
): string {
  if (!value) return "—";

  try {
    return format(
      parseISO(value),
      "dd MMM yyyy",
    );
  } catch {
    return value;
  }
}

export function getPaymentTotals(
  total: number,
  payments: Payment[],
) {
  const totalPaid = payments.reduce(
    (sum, payment) =>
      sum + safeNumber(payment.grossAmount),
    0,
  );

  const outstanding = Math.max(
    0,
    total - totalPaid,
  );

  let status: PaymentStatus;

  if (totalPaid <= 0) {
    status = "NOT_PAID";
  } else if (totalPaid < total) {
    status = "PARTIALLY_PAID";
  } else if (
    Math.abs(totalPaid - total) < 0.01
  ) {
    status = "PAID";
  } else {
    status = "OVERPAID";
  }

  return {
    totalPaid,
    outstanding,
    status,
  };
}

export function getLifecycleStatus(
  document: TrackingDocument,
  paymentStatus: PaymentStatus,
): string {
  if (paymentStatus === "PAID") {
    return "Paid";
  }

  if (paymentStatus === "PARTIALLY_PAID") {
    return "Partially Paid";
  }

  if (document.rejectedDate) {
    return "Rejected";
  }

  if (
    document.resubmittedDate &&
    !document.posted
  ) {
    return "Resubmitted";
  }

  if (document.posted) {
    if (
      document.dueDate &&
      isPast(parseISO(document.dueDate))
    ) {
      return "Payment Overdue";
    }

    return "Awaiting Payment";
  }

  if (document.sentDate) {
    return "Awaiting SAP";
  }

  return "Created";
}

export function getStatusClasses(status: string) {
  switch (status) {
    case "Paid":
      return "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";

    case "Partially Paid":
      return "bg-blue-500/10 text-blue-600 border-blue-500/20";

    case "Payment Overdue":
      return "bg-red-500/10 text-red-600 border-red-500/20";

    case "Rejected":
      return "bg-red-500/10 text-red-600 border-red-500/20";

    case "Resubmitted":
      return "bg-amber-500/10 text-amber-600 border-amber-500/20";

    case "Awaiting SAP":
      return "bg-purple-500/10 text-purple-600 border-purple-500/20";

    case "Awaiting Payment":
      return "bg-orange-500/10 text-orange-600 border-orange-500/20";

    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export function matchesSearch(
  document: TrackingDocument,
  search: string,
) {
  const term = search.trim().toLowerCase();

  if (!term) return true;

  const values = [
    document.number,
    document.clientName,
    document.clientCode,
    document.locationName,
    document.locationKind,
    document.description,
    document.currency,
  ];

  return values.some((value) =>
    String(value ?? "")
      .toLowerCase()
      .includes(term),
  );
}

/* ============================================================
   GLOBAL API HELPER FOR TRACKING
============================================================ */

export async function updateTrackingFn(doc: TrackingDocument, data: any) {
  if (doc.type === "invoice") {
    await customFetch(`/api/invoices/${doc.id}/tracking`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  } else if (doc.type === "location_invoice") {
    await customFetch(`/api/location-invoices/${doc.id}/tracking`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  } else if (doc.type === "debit_note") {
    await customFetch(`/api/debit-notes/${doc.id}/tracking`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  }
}

/** A document record from the API (invoice, location invoice or debit note) as the tracking panel shows it. */
export function recordToTracking(
  kind: DocumentType,
  r: any,
  extra: { clientName?: string; clientCode?: string } = {},
): TrackingDocument {
  const common = {
    id: r.id,
    clientId: r.clientId,
    clientName: r.clientName || extra.clientName || "Unknown Client",
    clientCode: r.clientCode || extra.clientCode || undefined,
    currency: r.currency,
    sentDate: r.sentDate,
    dueDate: r.dueDate,
    rejectedDate: r.rejectedDate,
    resubmittedDate: r.resubmittedDate,
    paid: Boolean(r.paid),
    original: r,
  };
  if (kind === "location_invoice") {
    return {
      ...common, type: "location_invoice", number: r.invoiceNumber, date: r.invoiceDate,
      total: safeNumber(r.total), posted: Boolean(r.posted), paymentAdviceNumber: r.paymentAdviceNumber,
      locationName: r.locationName, locationKind: r.kind, description: `${r.kind} location invoice`,
    };
  }
  if (kind === "debit_note") {
    return {
      ...common, type: "debit_note", number: r.debitNoteNumber, date: r.date,
      total: safeNumber(r.amount), posted: false, paymentAdviceNumber: undefined, description: r.description,
    };
  }
  return {
    ...common, type: "invoice", number: r.invoiceNumber, date: r.invoiceDate,
    total: safeNumber(r.total), posted: Boolean(r.posted), paymentAdviceNumber: r.paymentAdviceNumber,
    sapSalesOrderNumber: r.sapSalesOrderNumber, sapInvoiceNumber: r.sapInvoiceNumber,
    locationName: undefined, locationKind: undefined, description: r.description ?? undefined,
  };
}
