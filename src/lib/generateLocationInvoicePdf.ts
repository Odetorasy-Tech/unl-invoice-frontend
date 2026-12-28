import { clientProfile, loadCompanyProfile, vatLabel } from "@/lib/business";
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
import type { LocationInvoiceDetail, Client, UserListItem } from "@/api-client";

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

function fmt(n: number | undefined | null) {
  if (n === undefined || n === null) return "0.00";
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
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

export async function generateLocationInvoicePdfBytes(
  invoice: LocationInvoiceDetail,
  clients: Client[],
  users: UserListItem[] = [],
): Promise<ArrayBuffer> {
  const layout = DEFAULT_LAYOUT;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  await embedFonts(doc);
  const pageWidth = PAGE_WIDTH;
  const marginX = MARGIN_X;
  let y = 15;

  const snapshot = (invoice.bankAccountSnapshot ?? {}) as Record<string, any>;
  const isNGN = snapshot.currency === "NGN";
  const currLabel = isNGN ? "NGN" : "USD";
  const currSpell = isNGN ? "Naira" : "Dollars";
  const currCentSpell = isNGN ? "Kobo" : "Cents";

  const client = clients.find(c => c.id === invoice.clientId);
  if (!client) throw new Error("Client not found");

  // layout rules come from Settings (company letterhead, VAT; the client's invoice layout)
  const company = await loadCompanyProfile();
  const profile = clientProfile(client);
  // location invoices name the location; a client's own label (e.g. "Vessel:") wins
  const placeLabel = profile.rigLabel === "Rig/Well Name:" ? "Location Name:" : profile.rigLabel;

  // Retrieve optional PO and SE fields
  const poNumber = (invoice as any).poNumber;
  const seNumber = (invoice as any).seNumber;
  const isPO = !!poNumber;

  // Letterhead + footer are stamped on every page at the end (decoratePages)
  y = Math.max(y + 30, 45);

  // Invoice Title
  doc.setFont("times", "bold");
  doc.setFontSize(14);
  doc.text("INVOICE", pageWidth / 2, y, { align: "center" });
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

  y += (nameLines.length - 1) * 5;
  doc.setFont("helvetica", "normal");

  // Retrieve dynamic address lines
  const addressLines = client.addressLines ? [...client.addressLines] : [];
  const attentionLine = company.attentionLine;

  if (!addressLines.some(line => line.includes("Attention:"))) {
    addressLines.push(attentionLine);
  }

  addressLines.forEach((line, i) => {
    doc.text(line, marginX + 16, y + (i + 1) * 5);
  });

  y += (addressLines.length + 1) * 5;

  doc.setFont("helvetica", "bold");
  doc.text("TIN Number:", marginX, y + 3);
  doc.setFont("helvetica", "normal");
  doc.text(profile.tinNumber || company.tinNumber, marginX + 28, y + 3);

  doc.setFont("helvetica", "bold");
  doc.text("Contract No:", marginX, y + 8);
  doc.setFont("helvetica", "normal");
  doc.text((invoice as any).contractNo || "", marginX + 28, y + 8);

  if (profile.wellNameInBillTo) {
    doc.setFont("helvetica", "bold");
    doc.text("Well Name:", marginX, y + 13);
    doc.setFont("helvetica", "normal");
    doc.text(invoice.locationName || "", marginX + 28, y + 13);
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

  // Insert PO Number / SE Number logic here
  if (isPO || !isPO) {
    if (invoice.seNumber) {
      doc.setFont("helvetica", "bold");
      doc.text("Service Entry", rightColX, ry);
      doc.setFont("helvetica", "normal");
      doc.text(String(seNumber || ""), rightColX + 30, ry);
      ry += 5;
    }
    doc.setFont("helvetica", "bold");
    doc.text(
      isPO ? profile.poLabel : "NON PO REF NO:",
      rightColX,
      ry,
    );
    doc.setFont("helvetica", "normal");
    doc.text(
      String(
        isPO
          ? poNumber
          : (invoice as any).nonPoRefNo ?? "NON PO",
      ),
      rightColX + 30,
      ry,
    );
  }
  ry += 5;

  if (seNumber || invoice.locationName) {
    if (profile.showSeBesidePo && isPO) {
      doc.setFont("helvetica", "bold");
      doc.text("SE:", rightColX, ry);
      doc.setFont("helvetica", "normal");
      doc.text(String(seNumber || ""), rightColX + 30, ry);
    } else if (!profile.showSeBesidePo && !profile.wellNameInBillTo && placeLabel) {
      doc.setFont("helvetica", "bold");
      doc.text(placeLabel, rightColX, ry);
      doc.setFont("helvetica", "normal");
      doc.text(String(invoice.locationName || ""), rightColX + 30, ry);
    }
  }

  y = Math.max(y + (profile.wellNameInBillTo ? 15 : 10), ry + 8);

  // Period
  if (profile.showPeriod) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(`PERIOD: ${invoice.period || ""}`, pageWidth - marginX, y, {
      align: "right",
    });
    y += 6;
  }

  // Table Data Preparation
  const body: any[][] = [];
  if (invoice.kind === "RIG_RATE") {
    body.push([
      "",
      { content: `${invoice.locationName} RIG RATE FOR ${invoice.period}`.toUpperCase(), colSpan: 4, styles: { fontStyle: "bold" } },
    ]);
    (invoice.rateLines ?? []).forEach((l, i) => {
      // Dynamic description based on hours worked
      const desc = (!l.hoursWorked || Number(l.hoursWorked) === 0)
        ? l.rateName.toUpperCase()
        : `Uniterm ${l.companySharePercent}% Day Rate (${l.days}) ${l.rateName}`;

      body.push([
        String(i + 1),
        desc,
        fmt(l.billableDays),
        { content: fmt(l.dailyRate), styles: { halign: "right" } },
        { content: fmt(l.amount), styles: { halign: "right" } },
      ]);
    });
  } else {
    const CATERING_LABELS: Record<string, string> = {
      EXTRA_BREAKFAST: "Extra breakfast",
      EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
      FULL_ACCOMMODATION: "Full accommodation",
      ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
    };
    body.push([
      "",
      { content: `PROVISION OF CATERING SERVCIES FOR ${invoice.locationName} ${invoice.period}`.toUpperCase(), colSpan: 4, styles: { fontStyle: "bold" } },
    ]);
    (invoice.cateringLines ?? []).forEach((l, i) => {
      body.push([
        String(i + 1),
        CATERING_LABELS[l.category] || l.category,
        String(l.quantity),
        { content: fmt(l.unitPrice), styles: { halign: "right" } },
        { content: fmt(l.amount), styles: { halign: "right" } },
      ]);
    });
  }

  // Totals
  body.push([
    "",
    { content: "Sub-Total", styles: { fontStyle: "bold" } },
    "",
    "",
    { content: fmt(invoice.subTotal), styles: { fontStyle: "bold", halign: "right" } },
  ]);

  if (invoice.splitPercent && invoice.splitPercent !== 100) {
    body.push([
      "",
      { content: `${invoice.splitPercent}% Split (${currLabel})`, styles: { fontStyle: "bold" } },
      "",
      "",
      { content: fmt(invoice.splitAmount), styles: { fontStyle: "bold", halign: "right" } },
    ]);
  }

  body.push([
    "",
    { content: vatLabel(company, (invoice as any).vatRate), styles: { fontStyle: "bold" } },
    "",
    "",
    { content: fmt(invoice.vat), styles: { fontStyle: "bold", halign: "right" } },
  ]);

  body.push([
    {
      content: `${spellCurrency(invoice.total, currSpell, currCentSpell)}`,
      colSpan: 3,
      styles: { fontStyle: "bold", valign: "middle" },
    },
    { content: "Total", styles: { halign: "center", fontStyle: "bold" } },
    { content: fmt(invoice.total), styles: { halign: "right", fontStyle: "bold" } },
  ]);

  autoTable(doc, {
    startY: y,
    // top/bottom margins make continuation pages clear the letterhead and footer
    margin: tableMargin(doc, layout),
    head: [["S/N", "Description", "Qty", `Rate (${currLabel})`, `Amount (${currLabel})`]],
    body,
    theme: "grid",
    styles: { font: "times", fontSize: 9, cellPadding: 1.5, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
    headStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: "bold", halign: "center" },
    columnStyles: { 0: { cellWidth: 12, halign: "center" }, 1: { cellWidth: "auto" }, 2: { cellWidth: 16, halign: "center" }, 3: { cellWidth: 32, halign: "right" }, 4: { cellWidth: 35, halign: "right" } },
  });

  // @ts-expect-error
  y = doc.lastAutoTable.finalY + 10;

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

  // Signature Block (moves to a new page if it would hit the footer)
  y = ensureSpace(doc, y, 40, layout);
  doc.setFont("times", "bold");
  doc.text("For: Uniterm Nigeria Limited", marginX, y);
  await drawPreparedBy(doc, invoice, marginX, y, {
    font: "times",
    users,
    fallback: { name: "Ezugwu Lawrence", position: "Accountant (07066749339)" },
  });

  // Letterhead + footer on every page
  const logoDataUrl = await loadLogoDataUrl();
  decoratePages(doc, logoDataUrl, layout, company);

  return doc.output("arraybuffer");
}