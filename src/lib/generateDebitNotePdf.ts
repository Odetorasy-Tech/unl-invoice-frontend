import { loadCompanyProfile } from "@/lib/business";
import jsPDF from "jspdf";
import { embedFonts } from "@/lib/pdf-fonts";
import autoTable from "jspdf-autotable";
import { spellCurrency } from "@/lib/words"; // Assuming this exists in your project
import { drawPreparedBy } from "@/lib/prepared-by";
import {
  DEBIT_NOTE_LAYOUT,
  MARGIN_X,
  PAGE_WIDTH,
  decoratePages,
  ensureSpace,
  loadLogoDataUrl,
  tableMargin,
} from "@/lib/pdf-layout";
import type { UserListItem } from "@/api-client";

export interface DebitNotePayload {
  debitNoteNumber: string;
  description: string;
  amount: number;
  currency: "USD" | "NGN";
  clientName: string;
  date: string;
  /** Person signing off the debit note, e.g. "Osayanhu Imoisili" */
  preparedBy?: string | null;
  preparedByPosition?: string | null;
  preparedBySignature?: string | null;
}

function fmt(n: number | undefined | null) {
  if (n === undefined || n === null) return "0.00";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export async function generateDebitNotePdfBlob(
  payload: DebitNotePayload,
  users: UserListItem[] = [],
): Promise<Blob> {
  const company = await loadCompanyProfile(); // letterhead and attention line from Settings
  const layout = DEBIT_NOTE_LAYOUT;
  const cur = payload.currency;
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

  // ══════════════════════════════════════════════════════════
  // Body — matches the attached Debit Note PDFs
  // ══════════════════════════════════════════════════════════

  // ── Date and Addressee ──
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(payload.date, marginX, y);
  y += 8;
  doc.setFont("helvetica", "bold");
  doc.text(payload.clientName, marginX, y);
  y += 5;
  doc.text(company.attentionLine.replace(/ Department$/, ""), marginX, y);
  y += 10;

  // ── Title ──
  doc.setFontSize(13);
  doc.text(`DEBIT NOTE: ${payload.debitNoteNumber}`, pageWidth / 2, y, {
    align: "center",
  });
  y += 3;
  // Underline the title
  const titleText = `DEBIT NOTE: ${payload.debitNoteNumber}`;
  const titleWidth = doc.getTextWidth(titleText);
  doc.setLineWidth(0.3);
  doc.setDrawColor(0, 0, 0);
  doc.line(
    pageWidth / 2 - titleWidth / 2,
    y + 1,
    pageWidth / 2 + titleWidth / 2,
    y + 1
  );
  y += 8;

  // ── Line Items Table ──
  autoTable(doc, {
    startY: y,
    // top/bottom margins make continuation pages clear the letterhead and footer
    margin: tableMargin(doc, layout),
    head: [["Item", "Description", `Amount\n(${cur})`]],
    body: [
      ["1", payload.description, fmt(payload.amount)],
      ["", "Total", fmt(payload.amount)],
    ],
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 10,
      cellPadding: 3,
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
      0: { cellWidth: 15, halign: "center" },
      1: { cellWidth: "auto" },
      2: { cellWidth: 35, halign: "right", fontStyle: "bold" },
    },
    didParseCell: (data) => {
      // Bold the "Total" row
      if (data.row.index === 1) {
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

  // @ts-expect-error
  y = doc.lastAutoTable.finalY + 8;

  // ── Amount in Words ──
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  const amountWords = spellCurrency(
    payload.amount,
    cur === "NGN" ? "Naira" : "Dollars",
    cur === "NGN" ? "Kobo" : "Cents"
  );
  const amountWordsLabel = `${cur === "NGN" ? "Amount in Word: " : ""}${amountWords} Only.`;
  const wrappedWords = doc.splitTextToSize(
    amountWordsLabel,
    pageWidth - marginX * 2
  );
  y = ensureSpace(doc, y, wrappedWords.length * 5 + 8, layout);
  doc.text(wrappedWords, pageWidth / 2, y, { align: "center" });
  y += wrappedWords.length * 5 + 8;

  // ── Bank Details (bordered box, matching sample PDFs) ──
  const bankTitle = `Uniterm ${cur === "USD" ? "Dollar" : "Naira"} Account Details`;
  const bankRows: [string, string][] =
    cur === "USD"
      ? [
          ["Beneficiary Bank:", "CITI Bank Plc"],
          ["Bank Address:", "111, Wall Street, New York"],
          ["Branch:", "CITIUS33"],
          ["ABA CODE:", "021-000-089"],
          ["Account Name:", "GTBAN PLC"],
          ["Swift Code:", "GTBINGLA"],
          ["ACCOUNT NUMBER:", "36112-9295"],
          ["For Final Credit:", "UNITERM NIG LTD"],
          ["Account Number:", "0165203675"],
        ]
      : [
          ["Beneficiary Bank:", "Guaranty Trust Bank Plc"],
          ["Account Name:", "Uniterm Nigeria Limited"],
          ["Account Number:", "0165203651"],
          ["Sort Code:", "05815052"],
        ];

  // keep "Please pay to:" and the whole bank box together on one page
  y = ensureSpace(doc, y, 4 + 8 + bankRows.length * 6.5, layout);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Please pay to:", marginX, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: tableMargin(doc, layout, 60),
    head: [[{ content: bankTitle, colSpan: 2, styles: { halign: "center" } }]],
    body: bankRows.map(([label, value]) => [label, value]),
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 9.5,
      cellPadding: 1.8,
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      textColor: [0, 0, 0],
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: "bold",
    },
    columnStyles: {
      0: { cellWidth: 42, fontStyle: "bold" },
      1: { cellWidth: "auto" },
    },
  });

  // @ts-expect-error
  y = doc.lastAutoTable.finalY + 10;

  // ── Immediate payment note + sign-off (kept together) ──
  y = ensureSpace(doc, y, 60, layout);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("All debit notes are for immediate payment.", pageWidth / 2, y, {
    align: "center",
  });
  y += 12;

  doc.setFont("helvetica", "normal");
  doc.text("Yours truly,", marginX, y);
  y += 5;
  doc.setFont("helvetica", "bold");
  doc.text("For Uniterm Nigeria Limited:", marginX, y);
  await drawPreparedBy(doc, payload, marginX, y, {
    font: "helvetica",
    fontSize: 10,
    gap: 15,
    users,
    fallback: { name: "Osayanhu Imoisili" },
  });

  // Letterhead + footer on every page
  const logoDataUrl = await loadLogoDataUrl();
  decoratePages(doc, logoDataUrl, layout, company);

  return doc.output("blob");
}