import { clientProfile, companyNow, vatFraction } from "@/lib/business";
// Shared invoice helpers. Replaces the copies of getInvoiceCodePrefix / computeNextSeq /
// MONTHS / totals maths that lived separately in reim-payments, location-invoices-create,
// invoice-form, etc.

export const MONTHS = [
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
] as const;

/**
 * Postgres `numeric` columns arrive from the API as strings ("10.00"), even though the
 * generated types say `number`. Anything that compares a value to an option
 * (<Select value="10">) or validates with z.number() must go through this first.
 */
export function toNum(value: unknown, fallback = 0): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (value === null || value === undefined || value === "") return fallback;
  const n = parseFloat(String(value));
  return Number.isFinite(n) ? n : fallback;
}

export function fmtMoney(value: unknown): string {
  return toNum(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function currencySymbol(currency: string | null | undefined): string {
  switch ((currency || "").toUpperCase()) {
    case "USD": return "$";
    case "GBP": return "£";
    case "EUR": return "€";
    default: return "₦";
  }
}

/** "2026-03-14T00:00:00.000Z" -> "2026-03-14" without any timezone shifting. */
export function toDateInput(value: string | null | undefined, fallback = ""): string {
  if (!value) return fallback;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return m ? m[1] : fallback;
}

export function periodFromDate(isoDate: string): string {
  const [y, m] = isoDate.split("-");
  const month = MONTHS.find((x) => x.value === m);
  return month && y ? `${month.label.toUpperCase()} ${y}` : "";
}

// ---------------------------------------------------------------------------
// Invoice numbering
// ---------------------------------------------------------------------------

export function getInvoiceCodePrefix(clientCode: string): string {
  return companyNow().numberPrefix + clientCode;
}

/**
 * <prefix><CLIENT>INV<yy><mm>, or without "INV" when the client's number style says so
 * (Settings -> Clients -> Invoice layout). `isoDate` is yyyy-MM-dd.
 */
export function buildInvoicePrefix(
  clientCode: string,
  isoDate: string,
  client?: { invoiceProfile?: unknown } | null,
): string {
  const [yyyy, mm] = isoDate.split("-");
  const yy = (yyyy || "").slice(-2);
  const base = getInvoiceCodePrefix(clientCode);
  return clientProfile(client).numberStyle === "NO_INV" ? `${base}${yy}${mm}` : `${base}INV${yy}${mm}`;
}

/** Pro forma numbers: "PF" in the middle, e.g. UNLSNEPCOPF261201. */
export function buildProformaPrefix(clientCode: string, isoDate: string): string {
  const [yyyy, mm] = isoDate.split("-");
  return `${getInvoiceCodePrefix(clientCode)}PF${(yyyy || "").slice(-2)}${mm}`;
}

/** Location invoices store several numbers in one field ("A01,A02"); flatten them. */
function flattenNumbers(numbers: Iterable<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const n of numbers) {
    if (!n) continue;
    for (const part of n.split(",")) {
      const t = part.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

/**
 * Returns `count` consecutive, unused invoice numbers for `prefix`.
 * Pass every existing number you know about (main invoices + location invoices).
 */
export function allocateInvoiceNumbers(
  prefix: string,
  existing: Iterable<string | null | undefined>,
  count = 1,
): string[] {
  let max = 0;
  for (const n of flattenNumbers(existing)) {
    if (!n.startsWith(prefix)) continue;
    const rest = n.slice(prefix.length);
    if (!/^\d+$/.test(rest)) continue;
    max = Math.max(max, parseInt(rest, 10));
  }
  return Array.from({ length: count }, (_, i) => {
    const seq = max + 1 + i;
    return `${prefix}${seq < 10 ? "0" + seq : seq}`;
  });
}

// ---------------------------------------------------------------------------
// Totals (same maths the edit form used)
// ---------------------------------------------------------------------------

export interface TotalsInput {
  lineItems: Array<{ qty?: unknown; rate?: unknown }>;
  markupPercent?: unknown;
  /** a set markup value instead of a percentage */
  markupAmount?: unknown;
  applyVatOnSubtotal?: boolean;
  /** the invoice's own VAT rate (fraction); empty = today's rate from Settings */
  vatRate?: number | string | null;
}

export function calcTotals({ lineItems, markupPercent, markupAmount, applyVatOnSubtotal, vatRate }: TotalsInput) {
  const rate = vatFraction(companyNow(), vatRate);
  const subTotalA = lineItems.reduce((s, i) => s + toNum(i.qty) * toNum(i.rate), 0);
  const fixed = toNum(markupAmount);
  const serviceCharge = fixed > 0 ? fixed : subTotalA * (toNum(markupPercent) / 100);
  const subTotalB = subTotalA + serviceCharge;
  let vat = 0;
  if (serviceCharge > 0) vat = serviceCharge * rate;
  else if (applyVatOnSubtotal) vat = subTotalA * rate;
  return { subTotalA, serviceCharge, subTotalB, vat, total: subTotalB + vat };
}