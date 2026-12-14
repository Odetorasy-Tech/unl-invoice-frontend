import { format } from "date-fns";
import type { LocationInvoiceDetail } from "@/api-client";
import { spellCurrency } from "@/lib/words";
import { useListClients } from "@/api-client";
import React from "react";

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

// Mirrors generateLocationInvoicePdf.ts as closely as HTML/CSS allows, so
// the on-screen preview and the downloaded PDF never drift apart.
export function LocationInvoiceTemplate({ invoice }: { invoice: LocationInvoiceDetail }) {
  const { data: clients, isLoading } = useListClients();
 // 2. Return a friendly loading state while fetching
  if (isLoading) {
    return <div className="p-8 text-center text-muted-foreground">Loading client data...</div>;
  }

  // 3. Only show an error if it finished loading and is STILL missing
  if (!clients) {
    return <div className="p-8 text-center text-red-500">Error: Clients data not available.</div>;
  }

  const client = clients.find((c) => c.id === invoice.clientId);
  
  if (!client) {
    return <div className="p-8 text-center text-red-500">Error: Client not found for this invoice.</div>;
  }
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

  const addressLines = client.addressLines ? [...client.addressLines] : [];
  const attentionLine = "Attention: Accounts Payable Department";
  if (!addressLines.some((line) => line.includes("Attention:"))) {
    addressLines.push(attentionLine);
  }

  return (
    <div className="max-w-[8.5in] min-h-[11in] mx-auto bg-white px-10 py-8 text-[12px] leading-snug font-['Arial'] print:px-8 print:py-4">
      {/* ── Header: matches generateLocationInvoicePdf.ts (shared with InvoiceTemplate) ── */}
      <div className="relative mb-6 min-h-[115px]">
        <div
          className="absolute left-0 top-0 w-[42%] space-y-[1px]"
          style={{ fontStyle: "italic" }}
        >
          <p>Plot 7C Elf Road, Off Mother Cat,</p>
          <p>Trans Amadi Ind. Layout</p>
          <p>Port Harcourt, Rivers State. Nigeria</p>
          <p>Tel: +234(0)8152778561</p>
          <p>
            Email:{" "}
            <a
              href="mailto:info@unitermintl.com"
              className="text-blue-600 underline"
            >
              info@unitermintl.com
            </a>
          </p>
        </div>

        <div className="absolute left-1/2 top-[-2px] -translate-x-1/2 flex w-1/4 flex-col items-center">
          <img
            src="/unl-logo.png"
            alt="Uniterm Logo"
            className="w-24 h-auto object-contain"
          />
        </div>

        <div
          className="absolute right-0 top-0 w-[42%] space-y-[1px] text-right"
          style={{ fontStyle: "italic" }}
        >
          <p>No. 13A Anifowoshe Street</p>
          <p>Off Adeola Odeku Street,</p>
          <p>Victoria Island (V/I), Lagos</p>
          <p>+234(0)8152778561</p>
          <p className="font-bold" style={{ fontStyle: "normal" }}>
            RC: 504498
          </p>
        </div>

        <div
          className="absolute left-0 right-0 top-[80px] border-t"
          style={{ borderColor: "rgb(255, 153, 0)" }}
        />
      </div>

      {/* ── INVOICE title ── */}
      <div className="text-center mb-4 mt-1">
        <h1 className="text-[16px] font-bold">INVOICE</h1>
      </div>

      {/* ── Bill To / Invoice Details ── */}
      <div className="flex mb-4">
        <div className="text-[13px] w-[55%] pr-4 leading-[1.7]">
          <p>
            <span>BILL To:</span>{" "}
            <span className="font-bold">{client.name}</span>
          </p>

          {addressLines.map((line, index) => (
            <p key={index} style={{ paddingLeft: "2.5rem" }}>
              {line}
            </p>
          ))}
        </div>

        <div className="w-[45%]">
          <div className="text-[13px] grid grid-cols-[110px_1fr] gap-y-[3px]">
            <span className="font-bold">Invoice No:</span>
            <span>{invoice.invoiceNumber}</span>
            <span className="font-bold">Date:</span>
            <span>{formatOrdinalDate(invoice.invoiceDate)}</span>
          </div>
        </div>
      </div>

      {/* ── Period ── */}
      <div className="text-right mb-2">
        <p className="font-bold">PERIOD: {invoice.period}</p>
      </div>

      {/* ── Line Items + Totals Table (one table, matching the single autoTable in the PDF) ── */}
      <table
        className="w-full border-collapse border border-black mb-6"
        style={{ border, borderCollapse: "collapse" }}
      >
        <thead>
          <tr>
            <th className="p-1.5 text-center w-12 font-bold" style={{ borderRight: border }}>
              S/N
            </th>
            <th className="p-1.5 text-left font-bold" style={{ borderRight: border }}>
              Description
            </th>
            <th className="p-1.5 text-center w-16 font-bold" style={{ borderRight: border }}>
              Qty
            </th>
            <th className="p-1.5 text-right w-28 font-bold" style={{ borderRight: border }}>
              Rate
            </th>
            <th className="p-1.5 text-right w-32 font-bold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.kind === "RIG_RATE" ? (
            <>
              <tr>
                <td style={td({ borderRight: border })}></td>
                <td
                  colSpan={4}
                  style={td({ fontWeight: "bold", textTransform: "uppercase" })}
                >
                  {`${invoice.locationName} RIG RATE FOR ${invoice.period}`}
                </td>
              </tr>
              {(invoice.rateLines ?? []).map((l, i) => {
                const itemDescription = `Uniterm ${l.companySharePercent}% Day Rate (${l.days}) ${l.rateName}`;
                return (
                  <tr key={i}>
                    <td style={td({ textAlign: "center", verticalAlign: "top" })}>{i + 1}</td>
                    <td style={td({ verticalAlign: "top" })}>{itemDescription}</td>
                    <td style={td({ textAlign: "center", verticalAlign: "top" })}>
                      {fmt(l.billableDays)}
                    </td>
                    <td style={td({ textAlign: "right", verticalAlign: "top" })}>
                      {fmt(l.dailyRate)}
                    </td>
                    <td style={td({ textAlign: "right", verticalAlign: "top" })}>
                      {fmt(l.amount)}
                    </td>
                  </tr>
                );
              })}
            </>
          ) : (
            <>
              <tr>
                <td style={td({ borderRight: border })}></td>
                <td
                  colSpan={4}
                  style={td({ fontWeight: "bold", textTransform: "uppercase" })}
                >
                  {`PROVISION OF CATERING SERVCIES FOR ${invoice.locationName} ${invoice.period}`}
                </td>
              </tr>
              {(invoice.cateringLines ?? []).map((l, i) => (
                <tr key={i}>
                  <td style={td({ textAlign: "center", verticalAlign: "top" })}>{i + 1}</td>
                  <td style={td({ verticalAlign: "top" })}>
                    {CATERING_LABELS[l.category] || l.category}
                  </td>
                  <td style={td({ textAlign: "center", verticalAlign: "top" })}>{l.quantity}</td>
                  <td style={td({ textAlign: "right", verticalAlign: "top" })}>
                    {fmt(l.unitPrice)}
                  </td>
                  <td style={td({ textAlign: "right", verticalAlign: "top" })}>{fmt(l.amount)}</td>
                </tr>
              ))}
            </>
          )}

          <tr>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={td({ fontWeight: "bold" })}>Sub-Total</td>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={td({ textAlign: "right", fontWeight: "bold" })}>{fmt(invoice.subTotal)}</td>
          </tr>

          {/* A Location Invoice is only ever percentage-split within a single
              currency — never a currency conversion (that's handled upstream
              by generating separate 100%-NGN / 100%-USD rows instead). So
              this is just "this bank account's share of the total", never a
              cross-currency payable. */}
          {invoice.splitPercent != null && invoice.splitPercent !== 100 && (
            <tr>
              <td style={{ ...td(), borderRight: "inherit" }}></td>
              <td colSpan={2} style={td({ fontWeight: "bold" })}>
                {invoice.splitPercent}% Split ({currLabel})
              </td>
              <td style={{ ...td(), borderRight: "inherit" }}></td>
              <td style={td({ textAlign: "right", fontWeight: "bold" })}>
                {fmt(invoice.splitAmount)}
              </td>
            </tr>
          )}

          <tr>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={td({ fontWeight: "bold" })}>
              7.5% Vat on Sub Mark Up (PHV21002504498)
            </td>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={td({ textAlign: "right", fontWeight: "bold" })}>{fmt(invoice.vat)}</td>
          </tr>

          <tr>
            <td
              colSpan={3}
              style={td({ fontWeight: "bold", verticalAlign: "middle" })}
            >
              {spellCurrency(invoice.total, currSpell, currCentSpell)}
            </td>
            <td style={td({ textAlign: "center", fontWeight: "bold" })}>Total</td>
            <td style={td({ textAlign: "right", fontWeight: "bold" })}>{fmt(invoice.total)}</td>
          </tr>
        </tbody>
      </table>

      {/* ── Bank Details: matches generateLocationInvoicePdf.ts ── */}
      <div className="text-[12px] leading-[1.6] mb-6">
        <p className="font-bold mb-1">{isNGN ? "Naira Account" : "Dollar Account"}</p>
        <div className="grid grid-cols-[140px_1fr] gap-y-[3px]">
          <span>Bank:</span>
          <span className="font-bold">{snapshot.bankName || ""}</span>
          <span>Bank Address:</span>
          <span className="font-bold">{snapshot.bankAddress || ""}</span>
          {snapshot.swiftCode && (
            <>
              <span>Swift Code:</span>
              <span className="font-bold">{snapshot.swiftCode}</span>
            </>
          )}
          {snapshot.abaNumber && (
            <>
              <span>ABA I.D:</span>
              <span className="font-bold">{snapshot.abaNumber}</span>
            </>
          )}
          {snapshot.correspondentBankName && (
            <>
              <span>For Credit to:</span>
              <span className="font-bold">{snapshot.correspondentBankName}</span>
              {snapshot.correspondentBankAddress && (
                <>
                  <span>Bank Address:</span>
                  <span className="font-bold">{snapshot.correspondentBankAddress}</span>
                </>
              )}
              {snapshot.correspondentSwiftCode && (
                <>
                  <span>Swift Code:</span>
                  <span className="font-bold">{snapshot.correspondentSwiftCode}</span>
                </>
              )}
              {snapshot.correspondentAccountNumber && (
                <>
                  <span>Account Number:</span>
                  <span className="font-bold">{snapshot.correspondentAccountNumber}</span>
                </>
              )}
            </>
          )}
        </div>
        {snapshot.correspondentBankName && (
          <p className="font-bold mt-2">For Final Credit to:</p>
        )}
        <div className="grid grid-cols-[140px_1fr] gap-y-[3px] mt-1">
          <span>Account Name:</span>
          <span className="font-bold">{snapshot.accountName || ""}</span>
          <span>Account Number:</span>
          <span className="font-bold">{snapshot.accountNumber || ""}</span>
        </div>
      </div>

      {/* ── Signature ── */}
      <div className="mt-6">
        <p className="mb-8 font-bold">For: Uniterm Nigeria Limited</p>
        <p className="font-bold">Ezugwu Lawrence</p>
        <p>Accountant (07066749339)</p>
      </div>

      {/* ── Footer: fixed to the bottom like generateLocationInvoicePdf.ts ── */}
      <div className="mt-8 pt-2 border-t text-[9px] font-bold flex justify-between">
        <span>Directors: Dr. Obioha Okoroafor, Engr. Austin Omobhude</span>
        <span>UNL-ADMIN-FM-01 Rev.: 4 16-07-2026</span>
      </div>
    </div>
  );
}