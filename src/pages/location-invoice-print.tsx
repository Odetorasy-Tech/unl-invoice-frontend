import { format } from "date-fns";
import type { LocationInvoiceDetail } from "@/api-client";
import { useGetLocationInvoice } from "@/api-client";
import { spellCurrency } from "@/lib/words";
import React from "react";
import { useParams } from "react-router-dom";

const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: "Extra breakfast",
  EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
  FULL_ACCOMMODATION: "Full accommodation",
  ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
};

function fmt(n: number | undefined | null) {
  if (n === undefined || n === null) return "0.00";
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatOrdinalDate(dateStr: string): string {
  if (!dateStr) return "";
  const date = new Date(dateStr + "T00:00:00");
  const day = date.getDate();
  const suffix =
    day >= 11 && day <= 13
      ? "th"
      : day % 10 === 1
        ? "st"
        : day % 10 === 2
          ? "nd"
          : day % 10 === 3
            ? "rd"
            : "th";
  return `${day}${suffix} ${format(date, "MMMM, yyyy")}`;
}

export function LocationInvoiceTemplate({ invoice }: { invoice: LocationInvoiceDetail }) {
  const border = "1px solid black";
  const td = (extra?: React.CSSProperties): React.CSSProperties => ({
    border,
    padding: "4px 6px",
    ...extra,
  });
  const snapshot = (invoice.bankAccountSnapshot ?? {}) as Record<string, any>;
  const isNGN = snapshot.currency === "NGN";
  const currLabel = isNGN ? "NGN" : "USD";
  const currSpell = isNGN ? "Naira" : "Dollars";
  const currCentSpell = isNGN ? "Kobo" : "Cents";

  return (
    <div className="max-w-[8.5in] mx-auto bg-white px-10 py-8 text-[12px] leading-snug font-['Times_New_Roman',Times,serif] print:px-8 print:py-4">
      {/* ── Header ── */}
      <div className="flex justify-between items-start mb-4 text-[11px]">
        <div className="space-y-[1px] w-1/3 italic">
          <p>Plot 7C Elf Road, Off Mother Cat,</p>
          <p>Trans Amadi Ind. Layout</p>
          <p>Port Harcourt, Rivers State. Nigeria</p>
          <p>Tel: +234(0)8152778561</p>
          <p>
            Email:{" "}
            <a href="mailto:info@unitermintl.com" className="text-blue-600 underline">
              info@unitermintl.com
            </a>
          </p>
        </div>

        <div className="w-1/3 flex flex-col items-center justify-start">
          <img src="/unl-logo.png" alt="Uniterm Logo" className="w-24 h-auto object-contain mb-1" />
          <span className="font-bold">RC: 504498</span>
        </div>

        <div className="text-right space-y-[1px] w-1/3 italic">
          <p>No. 13A Anifowoshe Street</p>
          <p>Off Adeola Odeku Street,</p>
          <p>Victoria Island (V/I), Lagos</p>
          <p>+234(0)8152778561</p>
        </div>
      </div>

      <div className="text-center mb-4 mt-2">
        <h1 className="text-[16px] font-bold underline-offset-4">INVOICE</h1>
        <p className="text-[11px] text-gray-600 mt-1">
          {invoice.kind === "RIG_RATE" ? "Rig Rate" : "Catering"}
        </p>
      </div>

      {/* ── Bill To / Invoice details ── */}
      <div className="flex mb-4">
        <div className="text-[12px] w-[55%] pr-4 leading-[1.7]">
          <p>
            <span>BILL To:</span>{"  "}
            <span className="font-bold">{invoice.clientName}</span>
          </p>
          <div className="mt-2 grid grid-cols-[90px_1fr] gap-y-[2px]">
            <span className="font-bold">Location:</span>
            <span>{invoice.locationName}</span>
          </div>
        </div>
        <div className="text-[12px] w-[45%] text-right leading-[1.7]">
          <p>
            <span className="font-bold">Invoice No: </span>
            {invoice.invoiceNumber}
          </p>
          <p>
            <span className="font-bold">Date: </span>
            {formatOrdinalDate(invoice.invoiceDate)}
          </p>
        </div>
      </div>

      {/* ── Period ── */}
      <div className="text-center mb-2">
        <p className="font-bold text-[10px]" style={{ paddingLeft: "25rem" }}>
          PERIOD: {invoice.period}
        </p>
      </div>

      {/* ── Line items ── */}
      {invoice.kind === "RIG_RATE" ? (
        <table className="w-full border-collapse mb-2" style={{ border }}>
          <thead>
            <tr>
              <th style={td()}>S/N</th>
              <th style={td({ textAlign: "left" })}>Description</th>
              <th style={td({ textAlign: "center", width: "10%" })}>Qty</th>
              <th style={td({ textAlign: "right", width: "18%" })}>Rate ({currLabel})</th>
              <th style={td({ textAlign: "right", width: "20%" })}>Amount ({currLabel})</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={td({ borderRight: border })}></td>
              <td colSpan={4} style={td({ fontWeight: "bold", textTransform: "uppercase" })}>
                {`${invoice.locationName} RIG RATE FOR ${invoice.period}`}
              </td>
            </tr>
            {(invoice.rateLines ?? []).map((l, i) => {
              const companyShareDays = l.billableDays * (l.companySharePercent / 100);
              const itemDescription = `Uniterm ${l.companySharePercent}% Day Rate (${l.billableDays}) ${l.rateName}`;
              return (
                <tr key={i}>
                  <td style={td({ textAlign: "center", verticalAlign: "top" })}>{i + 1}</td>
                  <td style={td({ verticalAlign: "top" })}>{itemDescription}</td>
                  <td style={td({ textAlign: "center", verticalAlign: "top" })}>{fmt(companyShareDays)}</td>
                  <td style={td({ textAlign: "right", verticalAlign: "top" })}>{fmt(l.dailyRate)}</td>
                  <td style={td({ textAlign: "right", verticalAlign: "top" })}>{fmt(l.amount)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <table className="w-full border-collapse mb-2" style={{ border }}>
          <thead>
            <tr>
              <th style={td()}>S/N</th>
              <th style={td({ textAlign: "left" })}>Description</th>
              <th style={td({ textAlign: "center" })}>Qty</th>
              <th style={td({ textAlign: "right" })}>Unit Price ({currLabel})</th>
              <th style={td({ textAlign: "right" })}>Amount ({currLabel})</th>
            </tr>
          </thead>
          <tbody>
            {(invoice.cateringLines ?? []).map((l, i) => (
              <tr key={i}>
                <td style={td({ textAlign: "center" })}>{i + 1}</td>
                <td style={td()}>{CATERING_LABELS[l.category] || l.category}</td>
                <td style={td({ textAlign: "center" })}>{l.quantity}</td>
                <td style={td({ textAlign: "right" })}>{fmt(l.unitPrice)}</td>
                <td style={td({ textAlign: "right" })}>{fmt(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* ── Totals ── */}
      <table className="w-full border-collapse mb-4" style={{ border }}>
        <tbody>
          <tr>
            <td style={{ ...td(), borderRight: "none", width: "45%" }}></td>
            <td style={td({ width: "35%", fontWeight: "bold" })}>Sub-Total</td>
            <td style={td({ textAlign: "right", width: "20%", fontWeight: "bold" })}>{fmt(invoice.subTotal)}</td>
          </tr>
          {invoice.splitPercent && invoice.splitPercent !== 100 && (
            <tr>
              <td style={{ ...td(), borderRight: "none" }}></td>
              <td style={td({ textTransform: "uppercase", fontWeight: "bold" })}>{invoice.splitPercent}% USD PAYABLE IN NGN</td>
              <td style={td({ textAlign: "right", fontWeight: "bold" })}>{fmt(invoice.splitAmount)}</td>
            </tr>
          )}
          <tr>
             <td style={{ ...td(), borderRight: "none" }}></td>
            <td style={td({ fontWeight: "bold" })}>7.5% Vat on Sub Mark Up(PHV21002504498)</td>
            <td style={td({ textAlign: "right", fontWeight: "bold" })}>{fmt(invoice.vat)}</td>
          </tr>
          <tr>
            <td style={td({ fontWeight: "bold" })} colSpan={2}>
              Amount in Words: {spellCurrency(invoice.total, currSpell, currCentSpell)}
            </td>
            <td style={td({ textAlign: "right", fontWeight: "bold" })}>{fmt(invoice.total)}</td>
          </tr>
        </tbody>
      </table>

      {/* ── Bank details ── */}
      <div className="text-[11px] leading-[1.6] mb-6 font-normal">
        <p className="font-bold mb-1">
          {isNGN ? "Naira Account" : "Dollar Account"}
        </p>
        <p>
          <span className="font-bold">Bank: </span>
          {snapshot.bankName}
        </p>
        <p>
          <span className="font-bold">Bank Address: </span>
          {snapshot.bankAddress || "N/A"}
        </p>
        {snapshot.swiftCode && (
          <p>
            <span className="font-bold">Swift Code: </span>
            {snapshot.swiftCode}
          </p>
        )}
        {snapshot.abaId && (
          <p>
            <span className="font-bold">ABA I.D: </span>
            {snapshot.abaId}
          </p>
        )}
        
        {snapshot.correspondentBankName && (
          <div className="mt-2">
            <p>
              <span className="font-bold">For Credit to: </span>
              {snapshot.correspondentBankName}
            </p>
            {snapshot.correspondentBankAddress && (
              <p>
                 <span className="font-bold">Bank Address: </span>
                 {snapshot.correspondentBankAddress}
              </p>
            )}
            {snapshot.correspondentSwiftCode && (
              <p>
                 <span className="font-bold">Swift Code: </span>
                 {snapshot.correspondentSwiftCode}
              </p>
            )}
            {snapshot.correspondentAccountNumber && (
              <p>
                <span className="font-bold">Account Number: </span>
                {snapshot.correspondentAccountNumber}
              </p>
            )}
          </div>
        )}
        <div className="mt-2">
            <p>
              <span className="font-bold">For Final Credit to: </span>
            </p>
            <p>
              <span className="font-bold">Account Name: </span>
              {snapshot.accountName}
            </p>
            <p>
              <span className="font-bold">Account Number: </span>
              {snapshot.accountNumber}
            </p>
        </div>
      </div>

      <div className="text-[11px]">
        <p className="font-bold">For: Uniterm Nigeria Limited</p>
        <div className="h-12" />
        <p className="font-bold">Ezugwu Lawrence</p>
        <p>Accountant (07066749339)</p>
      </div>

      <div className="mt-8 text-[9px] font-bold border-t pt-2 flex justify-between items-center">
        <p>Directors: Dr. Obioha Okoroafor, Engr. Austin Omobhude</p>
        <p>UNL-ADMIN-FM-01 Rev.: 4 16-07-2026</p>
      </div>
    </div>
  );
}

// ── Page ──
// Route target, e.g. <Route path="/location-invoices/:id/print" element={<LocationInvoicePrintPage />} />
// Reads :id from the URL, fetches the invoice, then hands it to the pure
// LocationInvoiceTemplate above. Keep LocationInvoiceTemplate prop-driven
// (no data fetching of its own) so it can still be reused anywhere the
// invoice is already in hand — e.g. inside a print-preview modal.
export function LocationInvoicePrintPage() {
  const { id } = useParams<{ id: string }>();
  const invoiceId = Number(id);

  // The generated `query` option type isn't wrapped in Partial<UseQueryOptions<...>>,
  // so TS demands a full queryKey we shouldn't be supplying ourselves. Narrow cast
  // just this option rather than fighting the generated types.
  const { data: invoice, isLoading, isError, error } = useGetLocationInvoice(invoiceId, {
    query: { enabled: Number.isFinite(invoiceId) } as any,
  });

  if (!id || !Number.isFinite(invoiceId)) {
    return <div className="p-8 text-center text-red-600">Invalid invoice id.</div>;
  }

  if (isLoading) {
    return <div className="p-8 text-center text-gray-500">Loading invoice…</div>;
  }

  if (isError || !invoice) {
    return (
      <div className="p-8 text-center text-red-600">
        Failed to load invoice{error instanceof Error ? `: ${error.message}` : "."}
      </div>
    );
  }

  return <LocationInvoiceTemplate invoice={invoice} />;
}

export default LocationInvoicePrintPage;