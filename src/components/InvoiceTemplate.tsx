import { format } from "date-fns";
import React from "react";
import type { Invoice } from "@/api-client";
import { spellCurrency } from "@/lib/words";
import { useListClients } from "@/api-client";

function ordinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return "th";
  switch (day % 10) {
    case 1: return "st";
    case 2: return "nd";
    case 3: return "rd";
    default: return "th";
  }
}

function formatOrdinalDate(dateStr: string): string {
  if (!dateStr) return "";
  const date = new Date(dateStr + "T00:00:00");
  const day = date.getDate();
  return `${day}${ordinalSuffix(day)} ${format(date, "MMMM, yyyy")}`;
}

function fmt(n: number | undefined | null) {
  if (n === undefined || n === null) return "0.00";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

type LineItem = {
  serialNo: number;
  description: string;
  qty: number;
  rate: number;
  amount: number;
};

// Mirrors generateInvoicePdf.tsx as closely as HTML/CSS allows, so the
// on-screen preview and the downloaded PDF never drift apart.
export function InvoiceTemplate({
  invoice
}: {
  invoice: Invoice;
}) {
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

  const cur = invoice.currency || "NGN";
  const clientCode = client?.code || "BORR";
  const isHelix = clientCode === "HELIX";
  const isEsso = clientCode === "ESSO";
  const isRen = clientCode === "REN";
  const isSnepco = clientCode === "SNEPCO";
  const isHPtp = clientCode === "HPTP" || clientCode === "H-PTP";
  const isRenOrSnepco = isRen || isSnepco;
  const isEssoPaidToHelix =
    isEsso && (invoice.invoiceNumber || "").toUpperCase().startsWith("HEGES");
  const markupPct = invoice.markupPercent ?? 10;
  const fixedMarkup = Number((invoice as any).markupAmount) > 0; // a set markup value, not a percentage
  const hasMarkup = markupPct > 0 || fixedMarkup;
  const lineItems = (invoice.lineItems || []) as LineItem[];
  const showPoBlock = invoice.invoiceType === "PO" || invoice.invoiceType === "NON_PO";
  const showSeOrRigWellRow = !!(invoice.seNumber || invoice.rigWellName);

  const border = "1px solid black";
  const td = (extra?: React.CSSProperties): React.CSSProperties => ({
    border,
    padding: "4px 6px",
    ...extra,
  });

  const addressLines = client?.addressLines ? [...client.addressLines] : [];
  const attentionLine = "Attention: Accounts Payable Department";
  if (!addressLines.some((line) => line.includes("Attention:"))) {
    addressLines.push(attentionLine);
  }

  return (
    <div className="max-w-[8.5in] min-h-[11in] mx-auto bg-white px-10 py-8 text-[12px] leading-snug font-['Arial'] print:px-8 print:py-4">
      {/* ── Header: matches generateInvoicePdf.tsx ── */}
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
        <h1 className="text-[16px] font-bold">{(invoice as any).isProforma ? "PRO FORMA INVOICE" : "INVOICE"}</h1>
      </div>

      {/* ── Bill To / Invoice Details ── */}
      <div className="flex mb-4">
        <div className="text-[13px] w-[55%] pr-4 leading-[1.7]">
          <p>
            <span>BILL To:</span>{" "}
            <span className="font-bold">{client?.name}</span>
          </p>

          {addressLines.map((line, index) => (
            <p key={index} style={{ paddingLeft: "2.5rem" }}>
              {line}
            </p>
          ))}

          <div className="mt-2 grid grid-cols-[90px_1fr] gap-y-[2px]">
            <span className="font-bold">TIN Number:</span>
            <span>{isEsso ? "56-2360042" : "03815261-0001"}</span>
            <span className="font-bold">Contract No:</span>
            <span>{invoice.contractNo || ""}</span>

            {(isEsso || isRenOrSnepco || isHPtp) && (
              <>
                <span className="font-bold">Well Name:</span>
                <span>{invoice.rigWellName || ""}</span>
              </>
            )}
          </div>
        </div>

        <div className="w-[45%]">
          <div className="text-[13px] grid grid-cols-[110px_1fr] gap-y-[3px]">
            <span className="font-bold">Invoice No:</span>
            <span>{String(invoice.invoiceNumber || "")}</span>
            <span className="font-bold">Date:</span>
            <span>{formatOrdinalDate(invoice.invoiceDate)}</span>
          </div>

          <div className="mt-5 grid grid-cols-[110px_1fr] gap-y-[3px]">
            {isRenOrSnepco && invoice.invoiceType === "PO" && (
              <>
                <span className="font-bold">Service Entry</span>
                <span>{invoice.seNumber || ""}</span>
              </>
            )}

            {showPoBlock && (
              <>
                <span className="font-bold">
                  {invoice.invoiceType === "PO"
                    ? isEsso
                      ? "PO:"
                      : isRenOrSnepco
                        ? "Po:"
                        : "PO NUMBER:"
                    : "NON PO REF NO:"}
                </span>
                <span>
                  {invoice.invoiceType === "PO"
                    ? invoice.poNumber ?? "NON PO"
                    : invoice.nonPoRefNo ?? "NON PO"}
                </span>
              </>
            )}

            {showSeOrRigWellRow && (
              <>
                {isEsso && invoice.invoiceType === "PO" ? (
                  <>
                    <span className="font-bold">SE:</span>
                    <span>{invoice.seNumber || ""}</span>
                  </>
                ) : (
                  !isEsso &&
                  !isRenOrSnepco &&
                  !isHPtp && (
                    <>
                      <span className="font-bold">
                        {isHelix ? "Vessel:" : "Rig/Well Name:"}
                      </span>
                      <span>{invoice.rigWellName || ""}</span>
                    </>
                  )
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Period ── */}
      {!isSnepco && (
        <div className="text-right mb-2">
          <p className="font-bold">PERIOD: {invoice.period || ""}</p>
        </div>
      )}

      {/* ── Line Items Table ── */}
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
              Rate ({cur})
            </th>
            <th className="p-1.5 text-right w-32 font-bold">
              Amount ({cur})
            </th>
          </tr>
        </thead>

        <tbody>
          {lineItems.map((item, idx) => (
            <React.Fragment key={`frag-${idx}`}>
              {idx === 0 && (
                <tr>
                  <td style={td({ borderRight: border })}></td>
                  <td
                    colSpan={2}
                    style={td({
                      fontWeight: "bold",
                      textTransform: "uppercase",
                      borderRight: "inherit",
                      borderLeft: "none",
                    })}
                  >
                    {invoice.description?.toUpperCase() ||
                      item.description.toUpperCase()}
                  </td>
                  <td style={td({ borderRight: "inherit" })}></td>
                  <td style={td({ borderRight: "inherit" })}></td>
                </tr>
              )}

              <tr>
                <td style={td({ textAlign: "center", verticalAlign: "top" })}>
                  {item.serialNo}
                </td>
                <td style={td({ verticalAlign: "top" })}>
                  {item.description}
                </td>
                <td style={td({ textAlign: "center", verticalAlign: "top" })}>
                  {item.qty ?? ""}
                </td>
                <td
                  style={td({
                    textAlign: "right",
                    verticalAlign: "top",
                    fontWeight: "bold",
                  })}
                >
                  {fmt(item.rate)}
                </td>
                <td
                  style={td({
                    textAlign: "right",
                    verticalAlign: "top",
                    fontWeight: "bold",
                  })}
                >
                  {fmt(item.amount)}
                </td>
              </tr>
            </React.Fragment>
          ))}

          <tr>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={td({ textAlign: "center", fontWeight: "bold" })}>
              Sub-Total
            </td>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={{ ...td(), borderRight: "inherit" }}></td>
            <td style={td({ textAlign: "right", fontWeight: "bold" })}>
              {fmt(invoice.subTotalA)}
            </td>
          </tr>

          {hasMarkup && (
            <>
              <tr>
                <td style={{ ...td(), borderRight: "inherit" }}></td>
                <td colSpan={2} style={td({ fontWeight: "bold" })}>
                  {fixedMarkup ? "Service Charge" : `${markupPct}% Service Charge`}
                </td>
                <td style={{ ...td(), borderRight: "inherit" }}></td>
                <td style={td({ textAlign: "right", fontWeight: "bold" })}>
                  {fmt(invoice.serviceCharge)}
                </td>
              </tr>

              <tr>
                <td style={{ ...td(), borderRight: "inherit" }}></td>
                <td colSpan={2} style={td({ textAlign: "center", fontWeight: "bold" })}>
                  Sub Total B
                </td>
                <td style={{ ...td(), borderRight: "inherit" }}></td>
                <td style={td({ textAlign: "right", fontWeight: "bold" })}>
                  {fmt(invoice.subTotalB)}
                </td>
              </tr>

              <tr>
                <td style={{ ...td(), borderRight: "inherit" }}></td>
                <td style={td({ fontWeight: "bold" })}>
                  7.5% Vat on Sub Mark Up (PHV21002504498)
                </td>
                <td style={{ ...td(), borderRight: "inherit" }}></td>
                <td style={{ ...td(), borderRight: "inherit" }}></td>
                <td style={td({ textAlign: "right", fontWeight: "bold" })}>
                  {fmt(invoice.vat)}
                </td>
              </tr>
            </>
          )}

          {!hasMarkup && (
            <tr>
              <td style={{ ...td(), borderRight: "inherit" }}></td>
              <td style={td({ fontWeight: "bold" })}>
                7.5% Vat on Sub Mark Up(PHV21002504498)
              </td>
              <td style={{ ...td(), borderRight: "inherit" }}></td>
              <td style={{ ...td(), borderRight: "inherit" }}></td>
              <td style={td({ textAlign: "right", fontWeight: "bold" })}>
                {fmt(invoice.vat)}
              </td>
            </tr>
          )}

          {/* If this invoice is one row of a payment split (see
              InvoiceInput.splits), call that out explicitly — the amounts
              above already reflect only this split's share; splitCurrency
              is the currency this particular row is actually paid out in,
              which can differ from the invoice's own billed `currency`. */}
          {invoice.isSplit && invoice.splitPercent != null && (
            <tr>
              <td style={{ ...td(), borderRight: "inherit" }}></td>
              <td colSpan={2} style={td({ fontWeight: "bold" })}>
                {invoice.splitPercent}% Split — Payable in {invoice.splitCurrency}
              </td>
              <td style={{ ...td(), borderRight: "inherit" }}></td>
              <td style={td({ textAlign: "right", fontWeight: "bold" })}>
                {fmt(invoice.total)}
              </td>
            </tr>
          )}

          <tr>
            <td
              colSpan={3}
              style={td({ fontWeight: "bold", verticalAlign: "middle" })}
            >
              {spellCurrency(
                invoice.total,
                cur === "NGN" ? "Naira" : "Dollars",
                cur === "NGN" ? "Kobo" : "Cents",
              )}
            </td>
            <td style={td({ textAlign: "center", fontWeight: "bold" })}>
              Total
            </td>
            <td style={td({ textAlign: "right", fontWeight: "bold" })}>
              {fmt(invoice.total)}
            </td>
          </tr>
        </tbody>
      </table>

      {/* ── Bank Details: matches generateInvoicePdf.tsx (none on a pro forma) ── */}
      {(invoice as any).isProforma ? (
        <p className="text-[12px] italic mb-6">This is a pro forma invoice and is not a demand for payment.</p>
      ) : (
      <div className="text-[12px] leading-[1.6] mb-6">
        {isEssoPaidToHelix ? (
          <>
            <p className="font-bold mb-1">Dollar Account</p>
            <div className="grid grid-cols-[140px_1fr] gap-y-[3px]">
              <span>Bank:</span>
              <span className="font-bold">Amegy Bank of Texas, NA</span>
              <span>Bank Address:</span>
              <span className="font-bold">Houston, Texas, 77227-7459</span>
              <span>Account Name:</span>
              <span className="font-bold">Helix Energy Solutions Group, Inc</span>
              <span>Account No:</span>
              <span className="font-bold">5796162864</span>
              <span>Swift Code:</span>
              <span className="font-bold">ZFNBUS55</span>
              <span>ABA No:</span>
              <span className="font-bold">113011258</span>
            </div>
          </>
        ) : isEsso || cur === "NGN" ? (
          <>
            <p className="font-bold mb-1">
              {isEsso && cur === "USD" ? "Dollar Account" : "Naira Account"}
            </p>
            <div className="grid grid-cols-[140px_1fr] gap-y-[3px]">
              {isEsso ? (
                <>
                  <span>Beneficiary:</span>
                  <span className="font-bold">Uniterm Nigeria Limited</span>
                  <span>Bank:</span>
                  <span className="font-bold">Guaranty Trust Bank Plc</span>
                  <span>Branch:</span>
                  <span className="font-bold">Trans Amadi Port Harcourt</span>
                  <span>Account Number:</span>
                  <span className="font-bold">0165203651</span>
                </>
              ) : (
                <>
                  <span>Beneficiary:</span>
                  <span className="font-bold">Uniterm Nigeria Limited</span>
                  <span>Bank:</span>
                  <span className="font-bold">Access Bank Plc</span>
                  <span>Account Number:</span>
                  <span className="font-bold">0001223084</span>
                  <span>Sort Code:</span>
                  <span className="font-bold">044210102</span>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="font-bold mb-1">Dollar Account</p>
            <div className="grid grid-cols-[170px_1fr] gap-y-[3px]">
              <span>Bank</span>
              <span className="font-bold">Citibank New York</span>
              <span>Bank Address:</span>
              <span className="font-bold">111 Wall Street, New York, NY 10043.</span>
              <span>Swift Code:</span>
              <span className="font-bold">CITI US33</span>
              <span>ABA I.D:</span>
              <span className="font-bold">021-000-089</span>
              <span>For Credit to:</span>
              <span className="font-bold">ACCESS BANK PLC</span>
              <span>Bank Name:</span>
              <span className="font-bold">
                466/467 Trans Amadi Industrial Area, Port Harcourt.
              </span>
              <span>Swift Code:</span>
              <span className="font-bold">ABNGNGLA</span>
              <span>Account Number:</span>
              <span className="font-bold">36145842</span>
              <span>Account Name:</span>
              <span className="font-bold">UNITERM NIGERIA LIMITED</span>
              <span>Account Number:</span>
              <span className="font-bold">0001259207</span>
            </div>
          </>
        )}
      </div>
      )}

      {/* ── Signature ── */}
      <div className="mt-6">
        <p className="mb-8 font-bold">For: Uniterm Nigeria Limited</p>
        <p className="font-bold">Ezugwu Lawrence</p>
        <p>Accountant (07066749339)</p>
      </div>

      {/* ── Footer: fixed to the bottom like generateInvoicePdf.tsx ── */}
      <div className="mt-8 pt-2 border-t text-[9px] font-bold flex justify-between">
        <span>Directors: Dr. Obioha Okoroafor, Engr. Austin Omobhude</span>
        <span>UNL-ADMIN-FM-01 Rev.: 4 16-07-2026</span>
      </div>
    </div>
  );
}