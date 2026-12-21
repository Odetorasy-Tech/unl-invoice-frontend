// generateInvoicePdf.ts
import jsPDF from "jspdf";
import { embedFonts } from "@/lib/pdf-fonts";
import autoTable from "jspdf-autotable";
import { format } from "date-fns";
import { spellCurrency } from "@/lib/words";
import { drawPreparedBy } from "@/lib/prepared-by";
import {
  DEFAULT_LAYOUT,
  MARGIN_X,
  PAGE_WIDTH,
  decoratePages,
  ensureSpace,
  loadLogoDataUrl,
  tableMargin,
} from "@/lib/pdf-layout";
import type { Invoice, Client, UserListItem } from "@/api-client";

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

// Formatter: handles strings, squashes float drift, adds commas, always shows 2 decimals
function fmt(val: string | number | undefined | null) {
  if (val === undefined || val === null || val === "") return "0.00";
  const n = Number(val);
  if (isNaN(n)) return "0.00";

  // Guard against JS float drift (e.g., 333.33333333)
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;

  return rounded.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

// Breaks string at word boundaries for a given max length
function wrapText(text: string, maxLen: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    if ((currentLine + word).length > maxLen) {
      if (currentLine) {
        lines.push(currentLine.trim());
        currentLine = word + " ";
      } else {
        // If a single word is absurdly long, just push it
        lines.push(word);
        currentLine = "";
      }
    } else {
      currentLine += word + " ";
    }
  }
  if (currentLine) lines.push(currentLine.trim());
  return lines.length > 0 ? lines : [""];
}

type LineItem = {
  serialNo: number;
  description: string;
  qty: number;
  rate: number;
  amount: number;
};

export async function generateInvoicePdfBytes(
  invoice: Invoice,
  client: Client,
  users: UserListItem[] = [],
): Promise<ArrayBuffer> {
  const layout = DEFAULT_LAYOUT;
  const cur = invoice.currency || "NGN";
  const clientCode = client.code || "BORR";
  const isHelix = clientCode === "HELIX";
  const isEsso = clientCode === "ESSO";
  const isRen = clientCode === "REN";
  const isSnepco = clientCode === "SNEPCO";
  const isHPtp = clientCode === "HPTP" || clientCode === "H-PTP";
  const isRenOrSnepco = isRen || isSnepco;
  const markupPct = invoice.markupPercent ?? 10;
  const fixedMarkup = Number((invoice as any).markupAmount) > 0; // a set markup value, not a percentage
  const hasMarkup = markupPct > 0 || fixedMarkup;
  const lineItems = (invoice.lineItems || []) as LineItem[];

  const snapshot = (invoice.bankAccountSnapshot ?? {}) as Record<string, any>;
  const isNGN = snapshot.currency === "NGN";

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  await embedFonts(doc);

  const pageWidth = PAGE_WIDTH;
  const marginX = MARGIN_X;
  let y = 15;

  // Letterhead + footer are stamped on every page at the end (decoratePages)
  y = Math.max(y + 30, 45);

  // ── INVOICE title ──
  doc.setFont("times", "bold");
  doc.setFontSize(14);
  doc.text((invoice as any).isProforma ? "PRO FORMA INVOICE" : "INVOICE", pageWidth / 2, y, { align: "center" });
  y += 10;

  // ── Bill To (left) / Invoice meta (right) ──
  const billToTop = y;
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");

  doc.text("BILL To:", marginX, y);

  // Dynamically wrap client name based on 30 character increments
  doc.setFont("helvetica", "bold");
  const nameLines = wrapText(client.name || "", 30);
  nameLines.forEach((line, i) => {
    doc.text(line, marginX + 16, y + (i * 5));
  });

  // Advance Y coordinate based on how many lines the name used
  y += (nameLines.length - 1) * 5;
  doc.setFont("helvetica", "normal");

  // Retrieve dynamic address lines
  const addressLines = client.addressLines ? [...client.addressLines] : [];
  const attentionLine = "Attention: Accounts Payable Department";

  // Universally append the attention line if it isn't already present
  if (!addressLines.some(line => line.includes("Attention:"))) {
    addressLines.push(attentionLine);
  }

  // Render the lines
  addressLines.forEach((line, i) => {
    doc.text(line, marginX + 16, y + (i + 1) * 5);
  });

  y += (addressLines.length + 1) * 5;

  doc.setFont("helvetica", "bold");
  doc.text("TIN Number:", marginX, y + 3);
  doc.setFont("helvetica", "normal");
  doc.text(isEsso ? "56-2360042" : "03815261-0001", marginX + 28, y + 3);
  doc.setFont("helvetica", "bold");
  doc.text("Contract No:", marginX, y + 8);
  doc.setFont("helvetica", "normal");
  doc.text(invoice.contractNo || "", marginX + 28, y + 8);
  if (isEsso || isRenOrSnepco || isHPtp) {
    doc.setFont("helvetica", "bold");
    doc.text("Well Name:", marginX, y + 13);
    doc.setFont("helvetica", "normal");
    doc.text(invoice.rigWellName || "", marginX + 28, y + 13);
  }

  // Right column: Invoice No / Date / PO or Non-PO / Rig-Vessel
  const rightColX = pageWidth / 2 + 10;
  let ry = billToTop;
  doc.setFont("times", "bold");
  doc.text("Invoice No:", rightColX, ry);
  doc.setFont("times", "normal");
  doc.text(String(invoice.invoiceNumber || ""), rightColX + 30, ry);
  ry += 5;
  doc.setFont("times", "bold");
  doc.text("Date:", rightColX, ry);
  doc.setFont("times", "normal");
  doc.text(formatOrdinalDate(invoice.invoiceDate), rightColX + 30, ry);
  ry += 12;

  if (invoice.invoiceType === "PO" || invoice.invoiceType === "NON_PO") {
    if (invoice.seNumber) {
      doc.setFont("helvetica", "bold");
      doc.text("Service Entry", rightColX, ry);
      doc.setFont("helvetica", "normal");
      doc.text(String(invoice.seNumber || ""), rightColX + 30, ry);
      ry += 5;
    }
    doc.setFont("helvetica", "bold");
    doc.text(
      invoice.invoiceType === "PO"
        ? isEsso
          ? "PO:"
          : isRenOrSnepco
            ? "Po:"
            : "PO NUMBER:"
        : "NON PO REF NO:",
      rightColX,
      ry,
    );
    doc.setFont("helvetica", "normal");
    doc.text(
      String(
        invoice.invoiceType === "PO"
          ? invoice.poNumber ?? "NON PO"
          : invoice.nonPoRefNo ?? "NON PO",
      ),
      rightColX + 30,
      ry,
    );
  }
  ry += 5;

  if (invoice.seNumber || invoice.rigWellName) {
    if (isEsso && invoice.invoiceType === "PO") {
      doc.setFont("helvetica", "bold");
      doc.text("SE:", rightColX, ry);
      doc.setFont("helvetica", "normal");
      doc.text(String(invoice.seNumber || ""), rightColX + 30, ry);
    } else if (!isEsso && !isRenOrSnepco && !isHPtp) {
      doc.setFont("helvetica", "bold");
      doc.text(isHelix ? "Vessel:" : "Rig/Well Name:", rightColX, ry);
      doc.setFont("helvetica", "normal");
      doc.text(String(invoice.rigWellName || ""), rightColX + 30, ry);
    }
  }

  y = Math.max(y + (isEsso || isRenOrSnepco || isHPtp ? 15 : 10), ry + 8);

  // ── Period ──
  if (!isSnepco) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(`PERIOD: ${invoice.period || ""}`, pageWidth - marginX, y, {
      align: "right",
    });
    y += 6;
  }

  // ── Line items table ──
  const body: (string | { content: string; styles?: any; colSpan?: number })[][] = [];

  lineItems.forEach((item, idx) => {
    if (idx === 0) {
      body.push([
        "",
        {
          content: invoice.description?.toUpperCase() || item.description.toUpperCase(),
          colSpan: 2,
          styles: { fontStyle: "bold" },
        },
        "",
        "",
        "",
      ]);
    }

    body.push([
      String(item.serialNo),
      item.description,
      String(item.qty ?? ""),
      { content: fmt(item.rate), styles: { fontStyle: "bold", halign: "right" } },
      { content: fmt(item.amount), styles: { fontStyle: "bold", halign: "right" } },
    ]);
  });

  // Always show 100% Sub-Total A
  body.push([
    "",
    { content: "Sub-Total", styles: { halign: "center", fontStyle: "bold" } },
    "",
    "",
    { content: fmt(invoice.subTotalA), styles: { halign: "right", fontStyle: "bold" } },
  ]);

  if (hasMarkup) {
    body.push([
      "",
      { content: fixedMarkup ? "Service Charge" : `${markupPct}% Service Charge`, styles: { fontStyle: "bold" } },
      "",
      "",
      { content: fmt(invoice.serviceCharge), styles: { halign: "right", fontStyle: "bold" } },
    ]);
    body.push([
      "",
      { content: "Sub Total B", styles: { halign: "center", fontStyle: "bold" } },
      "",
      "",
      { content: fmt(invoice.subTotalB), styles: { halign: "right", fontStyle: "bold" } },
    ]);
  }

  // Inject split details with blank rows for spacing
  if (invoice.isSplit && invoice.splitPercent != null) {
    body.push(["", "", "", "", ""]); // Empty line space before split

    body.push([
      "",
      {
        content: `${invoice.splitPercent}% Split — Payable in ${invoice.splitCurrency}`,
        styles: { fontStyle: "bold" },
      },
      "",
      "",
      { content: fmt(invoice.splitAmount), styles: { halign: "right", fontStyle: "bold" } },
    ]);

    body.push(["", "", "", "", ""]); // Empty line space after split
  }

  // Always show VAT row at the end
  body.push([
    "",
    { content: "7.5% Vat on Sub Mark Up (PHV21002504498)", styles: { fontStyle: "bold" } },
    "",
    "",
    { content: fmt(invoice.vat), styles: { halign: "right", fontStyle: "bold" } },
  ]);

  // Dynamically calculate the final total
  const displayTotal = invoice.isSplit
    ? Number(invoice.splitAmount || 0) + Number(invoice.vat || 0)
    : Number(invoice.total || 0);

  body.push([
    {
      content: spellCurrency(
        displayTotal,
        cur === "NGN" ? "Naira" : "Dollars",
        cur === "NGN" ? "Kobo" : "Cents",
      ),
      colSpan: 3,
      styles: { fontStyle: "bold", valign: "middle" },
    },
    { content: "Total", styles: { halign: "center", fontStyle: "bold" } },
    { content: fmt(displayTotal), styles: { halign: "right", fontStyle: "bold" } },
  ]);

  autoTable(doc, {
    startY: y,
    // top/bottom margins make continuation pages clear the letterhead and footer
    margin: tableMargin(doc, layout),
    head: [
      [
        "S/N",
        "Description",
        "Qty",
        `Rate (${cur})`,
        `Amount (${cur})`,
      ],
    ],
    body,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 9,
      cellPadding: 1.5,
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      textColor: [0, 0, 0],
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 12, halign: "center" },
      1: { cellWidth: "auto" },
      2: { cellWidth: 16, halign: "center" },
      3: { cellWidth: 28, halign: "right" },
      4: { cellWidth: 30, halign: "right" },
    },
  });

  // @ts-expect-error
  y = doc.lastAutoTable.finalY + 10;

  if ((invoice as any).isProforma) {
    // pro forma: no bank details
    doc.setFontSize(9);
    doc.setFont("helvetica", "italic");
    doc.text("This is a pro forma invoice and is not a demand for payment.", marginX, y);
    y += 6;
  } else {
  // ── Bank Details (kept together on one page) ──
  let bankRows = 1 + 2 + 2; // title, bank + address, account name + number
  if (snapshot.swiftCode) bankRows++;
  if (snapshot.abaNumber) bankRows++;
  if (snapshot.correspondentBankName) {
    bankRows += 2; // "For Credit to" + "For Final Credit to"
    if (snapshot.correspondentBankAddress) bankRows++;
    if (snapshot.correspondentSwiftCode) bankRows++;
    if (snapshot.correspondentAccountNumber) bankRows++;
  }
  y = ensureSpace(doc, y, bankRows * 5 + 10, layout);

  doc.setFontSize(9);
  doc.setFont("times", "bold");
  doc.text(isNGN ? "Naira Account" : "Dollar Account", marginX, y);
  y += 5;

  const bankRow = (label: string, value: string, yy: number) => {
    doc.setFont("times", "bold");
    doc.text(label, marginX, yy);
    doc.setFont("times", "normal");
    doc.text(value, marginX + 35, yy);
  };

  bankRow("Bank:", snapshot.bankName || "", y); y += 5;
  bankRow("Bank Address:", snapshot.bankAddress || "", y); y += 5;
  if (snapshot.swiftCode) { bankRow("Swift Code:", snapshot.swiftCode, y); y += 5; }
  if (snapshot.abaNumber) { bankRow("ABA I.D:", snapshot.abaNumber, y); y += 5; }

  if (snapshot.correspondentBankName) {
    doc.setFont("times", "bold");
    doc.text("For Credit to:", marginX, y);
    doc.setFont("times", "normal");
    doc.text(snapshot.correspondentBankName, marginX + 35, y); y += 5;

    if (snapshot.correspondentBankAddress) { bankRow("Bank Address:", snapshot.correspondentBankAddress, y); y += 5; }
    if (snapshot.correspondentSwiftCode) { bankRow("Swift Code:", snapshot.correspondentSwiftCode, y); y += 5; }
    if (snapshot.correspondentAccountNumber) { bankRow("Account Number:", snapshot.correspondentAccountNumber, y); y += 5; }
  }

  doc.setFont("times", "bold");
  if (snapshot.correspondentBankName) {
    doc.text("For Final Credit to:", marginX, y); y += 5;
  }
  bankRow("Account Name:", snapshot.accountName || "", y); y += 5;
  bankRow("Account Number:", snapshot.accountNumber || "", y); y += 10;
  }

  // ── Signature (moves to a new page if it would hit the footer) ──
  y = ensureSpace(doc, y, 30, layout); // gap + "For: ..." + signature + name + position, about 30 mm
  y += 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("For: Uniterm Nigeria Limited", marginX, y);
  await drawPreparedBy(doc, invoice, marginX, y, {
    font: "helvetica",
    fontSize: 10,
    users,
    fallback: { name: "Ezugwu Lawrence", position: "Accountant (07066749339)" },
  });

  // Letterhead + footer on every page
  const logoDataUrl = await loadLogoDataUrl();
  decoratePages(doc, logoDataUrl, layout);

  return doc.output("arraybuffer");
}