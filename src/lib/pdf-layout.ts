import jsPDF from "jspdf";

export const PAGE_WIDTH = 210;
export const MARGIN_X = 15;

export interface PageLayout {
  /** Y where content starts on continuation pages (below letterhead) */
  topY: number;
  /** Lowest Y content may reach (above footer) */
  bottomY: number;
  footerLineY: number;
  directorsY: number;
  revisionY: number;
}

export const DEFAULT_LAYOUT: PageLayout = {
  topY: 42,
  bottomY: 272,
  footerLineY: 279,
  directorsY: 284,
  revisionY: 284,
};

// Debit note keeps its original, higher footer position
export const DEBIT_NOTE_LAYOUT: PageLayout = {
  topY: 42,
  bottomY: 264,
  footerLineY: 270,
  directorsY: 273,
  revisionY: 283,
};

export async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch("/unl-logo.png");
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Margins for autoTable so continuation pages clear the letterhead and footer. */
export function tableMargin(doc: jsPDF, layout: PageLayout, rightExtra = 0) {
  return {
    left: MARGIN_X,
    right: MARGIN_X + rightExtra,
    top: layout.topY,
    bottom: doc.internal.pageSize.getHeight() - layout.bottomY,
  };
}

/**
 * If `needed` mm do not fit below `y`, add a page and return the top Y of it.
 * Letterhead + footer are drawn later by decoratePages().
 */
export function ensureSpace(doc: jsPDF, y: number, needed: number, layout: PageLayout): number {
  if (y + needed <= layout.bottomY) return y;
  doc.addPage();
  return layout.topY;
}

function drawLetterhead(doc: jsPDF, logoDataUrl: string | null) {
  const y = 15;
  doc.setFont("times", "italic");
  doc.setFontSize(9);
  doc.setTextColor(0, 0, 0);

  const leftLines = [
    "Plot 7C Elf Road, Off Mother Cat,",
    "Trans Amadi Ind. Layout",
    "Port Harcourt, Rivers State. Nigeria",
    "Tel: +234(0)8152778561",
  ];
  leftLines.forEach((line, i) => doc.text(line, MARGIN_X, y + i * 4));

  doc.text("Email: ", MARGIN_X, y + 16);
  doc.setTextColor(0, 0, 255);
  doc.textWithLink("info@unitermintl.com", MARGIN_X + 9, y + 16, { url: "mailto:info@unitermintl.com" });
  doc.setTextColor(0, 0, 0);

  const rightColumnX = PAGE_WIDTH - MARGIN_X - 40;
  const rightLines = [
    "No. 13A Anifowoshe Street",
    "Off Adeola Odeku Street,",
    "Victoria Island (V/I), Lagos",
    "+234(0)8152778561",
  ];
  rightLines.forEach((line, i) => doc.text(line, rightColumnX, y + i * 4));
  doc.setFont("times", "bold");
  doc.text("RC: 504498", rightColumnX, y + 4 * 4);

  if (logoDataUrl) {
    const logoW = 24;
    doc.addImage(logoDataUrl, "PNG", PAGE_WIDTH / 2 - logoW / 2, y - 2, logoW, logoW * 0.5, undefined, "FAST");
  }

  doc.setDrawColor(255, 153, 0);
  doc.setLineWidth(0.4);
  doc.line(MARGIN_X, y + 20, PAGE_WIDTH - MARGIN_X, y + 20);
}

function drawFooter(doc: jsPDF, layout: PageLayout) {
  doc.setDrawColor(255, 153, 0);
  doc.setLineWidth(0.4);
  doc.line(MARGIN_X, layout.footerLineY, PAGE_WIDTH - MARGIN_X, layout.footerLineY);

  doc.setFont("times", "bold");
  doc.setFontSize(6);
  doc.setTextColor(0, 0, 0);
  doc.text("Directors: Dr. Obioha Okoroafor, Engr. Austin Omobhude", MARGIN_X, layout.directorsY);
  doc.text("UNL-ADMIN-FM-01 Rev.: 4 16-07-2026", PAGE_WIDTH - MARGIN_X, layout.revisionY, { align: "right" });
}

/** Call once, after all content is drawn. Stamps letterhead + footer on every page. */
export function decoratePages(doc: jsPDF, logoDataUrl: string | null, layout: PageLayout) {
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    drawLetterhead(doc, logoDataUrl);
    drawFooter(doc, layout);
  }
}