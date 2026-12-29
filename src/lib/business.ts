// Business values that used to be typed into the code: letterhead, VAT, TIN, and each client's
// invoice layout and form defaults. They live in Settings (the API fills in missing values with
// the same defaults as below, kept in step with api/lib/business.py).
import { customFetch } from "@/api-client";

export type Office = { lines: string[]; email: string; extra: string };

export type CompanyProfile = {
  legalName: string;
  offices: Office[];
  directorsLine: string;
  formRevision: string;
  tinNumber: string;
  vatNumber: string;
  vatRatePercent: number;
  defaultMarkupPercent: number;
  defaultPaymentTermsDays: number;
  numberPrefix: string;
  defaultClientCode: string;
  /** payment IDs look like <prefix>-<year>-0001 */
  paymentIdPrefix: string;
  attentionLine: string;
};

export type ClientSite = { name: string; poNumber: string; contractNo: string };
export type AltPayee = { code: string; label: string; currency: string };

export type ClientProfile = {
  numberStyle: "WITH_INV" | "NO_INV";
  tinNumber: string;
  wellNameInBillTo: boolean;
  poLabel: string;
  rigLabel: string;
  showSeBesidePo: boolean;
  showPeriod: boolean;
  defaultCurrency: "NGN" | "USD";
  currencyByType: Partial<Record<"PO" | "NON_PO", "NGN" | "USD">>;
  defaultRig: string;
  defaultContractNo: string;
  sites: ClientSite[];
  rigFieldLabel: string;
  rigOptional: boolean;
  showSeField: boolean;
  seFieldLabel: string;
  autoPeriod: boolean;
  periodPlaceholder: string;
  altPayees: AltPayee[];
};

export const COMPANY_DEFAULTS: CompanyProfile = {
  legalName: "Uniterm Nigeria Limited",
  offices: [
    {
      lines: ["Plot 7C Elf Road, Off Mother Cat,", "Trans Amadi Ind. Layout", "Port Harcourt, Rivers State. Nigeria", "Tel: +234(0)8152778561"],
      email: "info@unitermintl.com",
      extra: "",
    },
    {
      lines: ["No. 13A Anifowoshe Street", "Off Adeola Odeku Street,", "Victoria Island (V/I), Lagos", "+234(0)8152778561"],
      email: "",
      extra: "RC: 504498",
    },
  ],
  directorsLine: "Directors: Dr. Obioha Okoroafor, Engr. Austin Omobhude",
  formRevision: "UNL-ADMIN-FM-01 Rev.: 4 16-07-2026",
  tinNumber: "03815261-0001",
  vatNumber: "PHV21002504498",
  vatRatePercent: 7.5,
  defaultMarkupPercent: 10,
  defaultPaymentTermsDays: 15,
  numberPrefix: "UNL",
  defaultClientCode: "BORR",
  paymentIdPrefix: "PMT",
  attentionLine: "Attention: Accounts Payable Department",
};

export const CLIENT_DEFAULTS: ClientProfile = {
  numberStyle: "WITH_INV",
  tinNumber: "",
  wellNameInBillTo: false,
  poLabel: "PO NUMBER:",
  rigLabel: "Rig/Well Name:",
  showSeBesidePo: false,
  showPeriod: true,
  defaultCurrency: "NGN",
  currencyByType: {},
  defaultRig: "",
  defaultContractNo: "",
  sites: [],
  rigFieldLabel: "Rig/Well/Vessel Name",
  rigOptional: false,
  showSeField: false,
  seFieldLabel: "Service Entry",
  autoPeriod: true,
  periodPlaceholder: "e.g. JULY 2026",
  altPayees: [],
};

function merge<T extends object>(defaults: T, stored: unknown): T {
  const out = { ...defaults };
  if (stored && typeof stored === "object") {
    for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
      if (k in defaults && v !== null && v !== undefined) (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

/** A client's invoice layout and form defaults (missing values: the defaults). */
export function clientProfile(client: object | null | undefined): ClientProfile {
  // any client-like object: the generated Client type does not list invoiceProfile yet
  return merge(CLIENT_DEFAULTS, (client as { invoiceProfile?: unknown } | null | undefined)?.invoiceProfile);
}

let companyCache: Promise<CompanyProfile> | null = null;
let companyLoaded: CompanyProfile = COMPANY_DEFAULTS;

/** The settings as last loaded (defaults until loadCompanyProfile() has finished once). */
export function companyNow(): CompanyProfile {
  return companyLoaded;
}

/** The company's letterhead, TIN and VAT settings, fetched once per page load. */
export function loadCompanyProfile(): Promise<CompanyProfile> {
  companyCache ??= customFetch<{ profile?: unknown }>("/api/settings/company")
    .then((r) => (companyLoaded = merge(COMPANY_DEFAULTS, r.profile)))
    .catch(() => {
      companyCache = null;
      return COMPANY_DEFAULTS;
    });
  return companyCache;
}

/** Call after saving company settings so the next PDF uses them. */
export function forgetCompanyProfile() {
  companyCache = null;
}

export function vatFraction(company: CompanyProfile, invoiceVatRate?: number | string | null): number {
  const r = invoiceVatRate === null || invoiceVatRate === undefined || invoiceVatRate === "" ? NaN : Number(invoiceVatRate);
  return Number.isFinite(r) ? r : company.vatRatePercent / 100;
}

/** "7.5% Vat on Sub Mark Up (PHV...)" with the invoice's own rate. */
export function vatLabel(company: CompanyProfile, invoiceVatRate?: number | string | null): string {
  const pct = +(vatFraction(company, invoiceVatRate) * 100).toFixed(4);
  return `${pct}% Vat on Sub Mark Up${company.vatNumber ? ` (${company.vatNumber})` : ""}`;
}
