import { assetUrl } from "@/lib/asset-url";
import jsPDF from "jspdf";
import { embedFonts } from "@/lib/pdf-fonts";
import autoTable from "jspdf-autotable";
import type { Client } from "@/api-client";

async function imageUrlToDataUrl(url: string): Promise<string> {
  const response = await fetch(assetUrl(url), { credentials: "include" });
  if (!response.ok) {
    throw new Error("Failed to load signature image.");
  }
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to convert signature image."));
      }
    };
    reader.onerror = () => {
      reject(new Error("Failed to read signature image."));
    };
    reader.readAsDataURL(blob);
  });
}

export async function generateWccPdfBlob(
  wccData: any,
  client: Client,
  signatureUrl?: string | null,
  options?: { useEffectiveQuantityOnly?: boolean }
): Promise<Blob> {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "letter",
  });
  await embedFonts(doc);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageCenterX = pageWidth / 2;
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;

  let y = 10;

  // --------------------------------------------------------------------------
  // LOAD CURRENT USER SIGNATURE
  // --------------------------------------------------------------------------
  let signatureDataUrl: string | null = null;
  if (signatureUrl) {
    try {
      signatureDataUrl = await imageUrlToDataUrl(signatureUrl);
    } catch (error) {
      console.error("Could not load vendor signature:", error);
    }
  }

  const clientName = (client.name || "").toUpperCase();
  const clientAbbrev = client.code || wccData.clientName || "";

  // --------------------------------------------------------------------------
  // TITLE BANNER
  // --------------------------------------------------------------------------
  const bannerHeight = 11;
  doc.setFillColor(255, 192, 0);
  doc.setDrawColor(0, 0, 0);
  doc.rect(marginX, y, contentWidth, bannerHeight, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(clientName, pageCenterX, y + 4.8, { align: "center" });

  doc.setFontSize(9);
  doc.text("WORK COMPLETION CERTIFICATE (WCC)", pageCenterX, y + 9, { align: "center" });
  y += bannerHeight;

  // --------------------------------------------------------------------------
  // HEADER INFO TABLE
  // --------------------------------------------------------------------------
  const networkLabel = `Network / Act. / Act. El. (${clientAbbrev})`;
  const headerBody = [
    ["Vendor Number:", wccData.vendorNumber || "", "Remarks", wccData.remarks || ""],
    ["Vendor Name:", wccData.vendorName || "", "PR No:", wccData.prNo || ""],
    ["Uniterm agreement no:", wccData.agreementNo || "", "Po Number:", wccData.poNumber || ""],
    ["Well name:", wccData.wellName || "", "Number of items:", String(wccData.lineItems?.length || 0)],
    [networkLabel, wccData.networkAct || "", "JOB Description:", wccData.jobDescription || ""],
    ["", "", "Service Entry #:", wccData.serviceEntryNumber || ""],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    body: headerBody,
    theme: "grid",
    styles: {
      fontSize: 7.5,
      cellPadding: 1,
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
      textColor: [0, 0, 0],
      valign: "middle",
      minCellHeight: 0,
    },
    columnStyles: {
      0: { cellWidth: 62, fontStyle: "bold", fillColor: [245, 245, 245] },
      1: { cellWidth: 86 },
      2: { cellWidth: 54, fontStyle: "bold", fillColor: [245, 245, 245] },
      3: { cellWidth: contentWidth - 62 - 86 - 54 },
    },
  });

  // @ts-expect-error
  y = doc.lastAutoTable.finalY;

  // --------------------------------------------------------------------------
  // JOB DESCRIPTION
  // --------------------------------------------------------------------------
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    body: [[wccData.jobDescription || ""]],
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0], minCellHeight: 0 },
  });

  // @ts-expect-error
  y = doc.lastAutoTable.finalY;

  // --------------------------------------------------------------------------
  // LINE ITEMS CONFIG & RENDERING
  // --------------------------------------------------------------------------
  const isRigRate = wccData.wccType === "RIG_RATE";
  const useEffectiveOnly = options?.useEffectiveQuantityOnly ?? wccData.useEffectiveQuantityOnly ?? false;

  let headConfig: any;
  if (isRigRate && !useEffectiveOnly) {
    headConfig = [
      [
        { content: "Number", rowSpan: 2, styles: { valign: "middle" } },
        { content: "Agreement Service\nItem Number", rowSpan: 2, styles: { valign: "middle" } },
        { content: "DESCRIPTION", rowSpan: 2, styles: { valign: "middle" } },
        { content: "Actual QTY", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
        { content: "UOM", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
        { content: "Split(%)", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
        { content: "Effective\nQTY", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
        { content: "RATE", colSpan: 2, styles: { halign: "center" } },
        { content: "TOTAL", colSpan: 2, styles: { halign: "center" } },
      ],
      ["US$", "NGN", "US$", "NGN"],
    ];
  } else {
    // Standard or Rig Rate with useEffectiveOnly = true
    headConfig = [
      [
        { content: "Number", rowSpan: 2, styles: { valign: "middle" } },
        { content: "Agreement Service\nItem Number", rowSpan: 2, styles: { valign: "middle" } },
        { content: "DESCRIPTION", rowSpan: 2, styles: { valign: "middle" } },
        { content: "QTY", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
        { content: "RATE", colSpan: 2, styles: { halign: "center" } },
        { content: "US$", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
        { content: "NGN", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
      ],
      ["US$", "NGN"],
    ];
  }

  const bodyRows = wccData.lineItems.map((item: any, idx: number) => {
    if (isRigRate && !useEffectiveOnly) {
      return [
        idx + 1,
        item.agreementServiceItemNumber || "",
        item.description,
        item.actualQty ? Number(item.actualQty).toFixed(2) : "",
        item.uom || "",
        item.splitPercent || "",
        item.effectiveQty ? Number(item.effectiveQty).toFixed(3) : "",
        item.rateUsd ? Number(item.rateUsd).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
        item.rateNgn ? Number(item.rateNgn).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
        item.amountUsd ? Number(item.amountUsd).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
        item.amountNgn ? Number(item.amountNgn).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
      ];
    }

    const qtyVal = isRigRate ? item.effectiveQuantity ?? item.effectiveQty ?? item.actualQty : item.quantity ?? item.actualQty;
    return [
      idx + 1,
      item.agreementServiceItemNumber || "",
      item.description,
      qtyVal ? Number(qtyVal).toFixed(4).replace(/\.?0+$/, "") : "",
      item.rateUsd ? Number(item.rateUsd).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
      item.rateNgn ? Number(item.rateNgn).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
      item.amountUsd ? Number(item.amountUsd).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
      item.amountNgn ? Number(item.amountNgn).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
    ];
  });

  // TOTAL Row
  if (isRigRate && !useEffectiveOnly) {
    bodyRows.push([
      "TOTAL", "", "", "", "", "", "", "", "",
      Number(wccData.totalUsd) > 0 ? Number(wccData.totalUsd).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
      Number(wccData.totalNgn) > 0 ? Number(wccData.totalNgn).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
    ]);
  } else {
    bodyRows.push([
      "TOTAL", "", "", "", "", "",
      wccData.totalUsd ? Number(wccData.totalUsd).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
      wccData.totalNgn ? Number(wccData.totalNgn).toLocaleString(undefined, { minimumFractionDigits: 2 }) : "",
    ]);
  }

  const rigRateColumnStyles = {
    0: { cellWidth: 10, halign: "center" },
    1: { cellWidth: 20, halign: "center" },
    2: { cellWidth: "auto" },
    3: { cellWidth: 12, halign: "center" },
    4: { cellWidth: 10, halign: "center" },
    5: { cellWidth: 10, halign: "center" },
    6: { cellWidth: 15, halign: "center" },
    7: { cellWidth: 20, halign: "right" },
    8: { cellWidth: 20, halign: "right" },
    9: { cellWidth: 20, halign: "right" },
    10: { cellWidth: 20, halign: "right" },
  } as const;

  const standardColumnStyles = {
    0: { cellWidth: 15, halign: "center" },
    1: { cellWidth: 25, halign: "center" },
    2: { cellWidth: "auto" },
    3: { cellWidth: 15, halign: "right" },
    4: { cellWidth: 22, halign: "right" },
    5: { cellWidth: 22, halign: "right" },
    6: { cellWidth: 22, halign: "right" },
    7: { cellWidth: 22, halign: "right" },
  } as const;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: headConfig,
    body: bodyRows,
    theme: "grid",
    styles: { fontSize: 7, cellPadding: 1.2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0], minCellHeight: 0 },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: "bold", cellPadding: 1.2 },
    columnStyles: isRigRate && !useEffectiveOnly ? rigRateColumnStyles : standardColumnStyles,
  });

  // @ts-expect-error
  y = doc.lastAutoTable.finalY + 4;

  // --------------------------------------------------------------------------
  // SIGNATURES TABLE
  // --------------------------------------------------------------------------
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["Action", "Name", "REF INDICATOR", "Date", "Sign"]],
    body: [
      [
        "Signed For and on behalf of Vendor",
        wccData.preparedByName || "",
        wccData.preparedByTitle || "",
        new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }).replace(/ /g, "/"),
        "",
      ],
      [`For and on behalf of ${client.name.split(" ")[0] || ""}`, "", "", "", ""],
      ["", "", "", "", ""],
    ],
    theme: "grid",
    styles: { fontSize: 7.5, cellPadding: 1.8, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0], minCellHeight: 0, valign: "middle" },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: "bold", cellPadding: 1.8 },
    didDrawCell: (data: any) => {
      if (signatureDataUrl && data.section === "body" && data.row.index === 0 && data.column.index === 4) {
        try {
          const padding = 1.5;
          const maxWidth = data.cell.width - padding * 2;
          const maxHeight = data.cell.height - padding * 2;
          const signatureWidth = Math.min(maxWidth, 35);
          const signatureHeight = Math.min(maxHeight, 12);

          doc.addImage(
            signatureDataUrl,
            data.cell.x + (data.cell.width - signatureWidth) / 2,
            data.cell.y + (data.cell.height - signatureHeight) / 2,
            signatureWidth,
            signatureHeight
          );
        } catch (error) {
          console.error("Failed to draw vendor signature:", error);
        }
      }
    },
  });

  return doc.output("blob");
}