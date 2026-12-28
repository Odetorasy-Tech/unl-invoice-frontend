import { COMPANY_DEFAULTS, type CompanyProfile, type Office } from "@/lib/business";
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

function drawOffice(doc: jsPDF, office: Office | undefined, x: number, y: number) {
  if (!office) return;
  doc.setFont("times", "italic");
  doc.setTextColor(0, 0, 0);
  (office.lines || []).slice(0, 4).forEach((line, i) => doc.text(line, x, y + i * 4));
  if (office.email) {
    doc.text("Email: ", x, y + 16);
    doc.setTextColor(0, 0, 255);
    doc.textWithLink(office.email, x + 9, y + 16, { url: `mailto:${office.email}` });
    doc.setTextColor(0, 0, 0);
  } else if (office.extra) {
    doc.setFont("times", "bold");
    doc.text(office.extra, x, y + 16);
  }
}

function drawLetterhead(doc: jsPDF, logoDataUrl: string | null, company: CompanyProfile) {
  const y = 15;
  doc.setFontSize(9);
  drawOffice(doc, company.offices[0], MARGIN_X, y);
  drawOffice(doc, company.offices[1], PAGE_WIDTH - MARGIN_X - 40, y);

  if (logoDataUrl) {
    const logoW = 24;
    doc.addImage(logoDataUrl, "PNG", PAGE_WIDTH / 2 - logoW / 2, y - 2, logoW, logoW * 0.5, undefined, "FAST");
  }

  doc.setDrawColor(255, 153, 0);
  doc.setLineWidth(0.4);
  doc.line(MARGIN_X, y + 20, PAGE_WIDTH - MARGIN_X, y + 20);
}

function drawFooter(doc: jsPDF, layout: PageLayout, company: CompanyProfile) {
  doc.setDrawColor(255, 153, 0);
  doc.setLineWidth(0.4);
  doc.line(MARGIN_X, layout.footerLineY, PAGE_WIDTH - MARGIN_X, layout.footerLineY);

  doc.setFont("times", "bold");
  doc.setFontSize(6);
  doc.setTextColor(0, 0, 0);
  doc.text(company.directorsLine || "", MARGIN_X, layout.directorsY);
  doc.text(company.formRevision || "", PAGE_WIDTH - MARGIN_X, layout.revisionY, { align: "right" });
}

/**
 * Call once, after all content is drawn. Stamps letterhead + footer on every page.
 * `company`: the settings from loadCompanyProfile() (letterhead lines, directors, form revision).
 */
export function decoratePages(doc: jsPDF, logoDataUrl: string | null, layout: PageLayout, company: CompanyProfile = COMPANY_DEFAULTS) {
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    drawLetterhead(doc, logoDataUrl, company);
    drawFooter(doc, layout, company);
  }
}
