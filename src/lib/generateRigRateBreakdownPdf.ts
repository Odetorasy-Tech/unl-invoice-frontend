import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage } from "pdf-lib";

export interface RigRateDayEntry {
  date: string; // ISO yyyy-mm-dd
  hours: number;
}

export interface RigRateCurrencySplit {
  percent: number;
  exchangeRate: number;
}

export interface RigRateBreakdownRateInput {
  rateId: number;
  rateName: string;
  usddailyRate: number;
  ngndailyRate: number;
  entries: RigRateDayEntry[];
  currencySplit?: RigRateCurrencySplit | null;
}

export interface RigRateBreakdownResult {
  rateId: number;
  rateName: string;
  totalHours: number;
  totalDays: number;
  effectiveQty: number;
  amountUsd: number;
  amountNgn: number;
}

export interface GenerateRigRateBreakdownPdfParams {
  locationLabel: string;
  companySharePercent: number;
  wellName?: string;
  rates: RigRateBreakdownRateInput[];
  periodLabel?: string;
}

export interface GenerateRigRateBreakdownPdfOutput {
  pdfFile: File;
  results: RigRateBreakdownResult[];
}

function round(n: number, dp: number) {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
}

// Fixed decimal places, thousands separators - used for money (e.g. "88,433.67")
function formatFixed(n: number, dp = 2) {
  return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

// Trims trailing zeros instead of padding - used for hours/day figures so
// "369.5" doesn't render as "369.50" and "127" doesn't render as "127.00",
// matching how the source spreadsheet displays these numbers.
function formatTrim(n: number, maxDp = 3) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: maxDp });
}

// Formats "2024-07-07" to "07-Jul" to match the reference layout
function formatShortDate(iso: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const parts = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).split(" ");
  return `${parts[0]}-${parts[1]}`;
}

// Prevent pdf-lib WinAnsi encoding crashes from database inputs
const sanitizePdfText = (text: string | undefined | null) => {
  if (text == null) return "";
  return String(text)
    .replace(/₦/g, "NGN ")           // Replace Naira symbol
    .replace(/[\u2018\u2019]/g, "'") // Replace smart single quotes
    .replace(/[\u201C\u201D]/g, '"') // Replace smart double quotes
    .replace(/[\u2013\u2014]/g, "-") // Replace en/em dashes
    .replace(/[^\x00-\xFF]/g, "");   // Strip any other non-WinAnsi characters
};

function computeResult(rate: RigRateBreakdownRateInput, companySharePercent: number): RigRateBreakdownResult {
  const totalHours = round(rate.entries.reduce((sum, e) => sum + (Number(e.hours) || 0), 0), 2);
  const totalDays = round(totalHours / 24, 3);
  const effectiveQty = round(totalDays * (companySharePercent / 100), 3);

  const hasUsd = Number(rate.usddailyRate) > 0;
  const hasNgn = Number(rate.ngndailyRate) > 0;
  const split = rate.currencySplit;

  let amountUsd: number;
  let amountNgn: number;

  if (split && hasUsd && !hasNgn) {
    const nativeAmount = round(effectiveQty * rate.usddailyRate, 2);
    amountUsd = round(nativeAmount * (split.percent / 100), 2);
    amountNgn = round((nativeAmount - amountUsd) * split.exchangeRate, 2);
  } else if (split && hasNgn && !hasUsd) {
    const nativeAmount = round(effectiveQty * rate.ngndailyRate, 2);
    amountNgn = round(nativeAmount * (split.percent / 100), 2);
    amountUsd = round((nativeAmount - amountNgn) / split.exchangeRate, 2);
  } else {
    amountUsd = round(effectiveQty * (rate.usddailyRate || 0), 2);
    amountNgn = round(effectiveQty * (rate.ngndailyRate || 0), 2);
  }

  return { rateId: rate.rateId, rateName: rate.rateName, totalHours, totalDays, effectiveQty, amountUsd, amountNgn };
}

// Letter, landscape - the reference PDF is a "print to PDF" of a spreadsheet
// laid out wider than it is tall.
const PAGE_WIDTH = 792;
const PAGE_HEIGHT = 612;
const MARGIN = 40;
const ROW_HEIGHT = 15;
const BORDER_COLOR = rgb(0, 0, 0);
const BORDER_THICKNESS = 0.75;

export async function generateRigRateBreakdownPdf(
  params: GenerateRigRateBreakdownPdfParams
): Promise<GenerateRigRateBreakdownPdfOutput> {
  const { locationLabel, companySharePercent, wellName, rates, periodLabel } = params;
  const results = rates.map((rate) => computeResult(rate, companySharePercent));

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  // ── Header: a single bold label, e.g. "WHCE-04 (HI-006) - July 2026" ──
  const cleanWellName = wellName && !locationLabel.includes(wellName) ? ` (${wellName})` : "";
  const headerLabel = sanitizePdfText(`${locationLabel}${cleanWellName}${periodLabel ? ` - ${periodLabel}` : ""}`);
  page.drawText(headerLabel, { x: MARGIN, y, size: 11, font: bold, color: rgb(0, 0, 0) });
  y -= 20;

  // ── Column layout ──
  const rateAmount = (rate: RigRateBreakdownRateInput) =>
    Number(rate.usddailyRate) > 0 ? Number(rate.usddailyRate) : Number(rate.ngndailyRate) || 0;
  const maxRateAmount = Math.max(0, ...rates.map(rateAmount));
  const percentLabelFor = (rate: RigRateBreakdownRateInput) =>
    maxRateAmount > 0 ? `${Math.round((rateAmount(rate) / maxRateAmount) * 100)}%` : "";

  const rateLegendWidth = 160;
  const legendGap = 16;
  
  // WIDENED COLUMNS: Ensure long labels and large numbers don't escape their cells
  // WIDENED COLUMNS: Ensure long labels and large numbers don't escape their cells
  const dateColWidth = 125; 
  const totalColWidth = 90; 

  const tableRight = PAGE_WIDTH - MARGIN - rateLegendWidth - legendGap;
  const availableWidth = tableRight - MARGIN - dateColWidth - totalColWidth;
  const colRateWidth = availableWidth / Math.max(1, rates.length);

  const colLeftX = (index: number) => {
    if (index === -1) return MARGIN; // Date column
    if (index === rates.length) return tableRight - totalColWidth; // GUARANTEE EXACT MATCH for Total column
    return MARGIN + dateColWidth + index * colRateWidth; // Rate columns
  };
  const colRightX = (index: number) => {
    if (index === -1) return MARGIN + dateColWidth;
    if (index === rates.length) return tableRight; // GUARANTEE IT MATCHES THE GRID RIGHT EDGE
    return MARGIN + dateColWidth + (index + 1) * colRateWidth;
  };
  
  // FIXED RIGHT BORDER: Explicitly maps out every boundary perfectly
  const colBoundaries = [
    MARGIN,
    colRightX(-1),
    ...rates.map((_, i) => colRightX(i)),
    colRightX(rates.length)
  ];

  const drawLeft = (p: PDFPage, text: string, colIndex: number, rowY: number, size: number, useFont: PDFFont) => {
    const safeText = sanitizePdfText(text);
    let actualSize = size;
    let textWidth = useFont.widthOfTextAtSize(safeText, actualSize);
    const maxCellWidth = colRightX(colIndex) - colLeftX(colIndex) - 8; // 4px padding on each side
    
    // Auto-scale font down if the text is escaping its boundaries
    while (textWidth > maxCellWidth && actualSize > 4) {
      actualSize -= 0.5;
      textWidth = useFont.widthOfTextAtSize(safeText, actualSize);
    }
    
    p.drawText(safeText, { x: colLeftX(colIndex) + 4, y: rowY, size: actualSize, font: useFont, color: rgb(0, 0, 0) });
  };

  const drawRight = (p: PDFPage, text: string, colIndex: number, rowY: number, size: number, useFont: PDFFont) => {
    const safeText = sanitizePdfText(text);
    let actualSize = size;
    let textWidth = useFont.widthOfTextAtSize(safeText, actualSize);
    const maxCellWidth = colRightX(colIndex) - colLeftX(colIndex) - 8;
    
    // Auto-scale font down if the text is escaping its boundaries
    while (textWidth > maxCellWidth && actualSize > 4) {
      actualSize -= 0.5;
      textWidth = useFont.widthOfTextAtSize(safeText, actualSize);
    }
    
    p.drawText(safeText, { x: colRightX(colIndex) - 4 - textWidth, y: rowY, size: actualSize, font: useFont, color: rgb(0, 0, 0) });
  };

  // ── Table drawing state ──
  let tableTop = y;
  const rowBottoms: number[] = [];

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN) {
      drawGrid();
      page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN;
      tableTop = y;
      rowBottoms.length = 0;
    }
  };

  const drawGrid = () => {
    if (rowBottoms.length === 0) return;
    const tableBottom = rowBottoms[rowBottoms.length - 1];
    [tableTop, ...rowBottoms].forEach((lineY) => {
      page.drawLine({ start: { x: MARGIN, y: lineY }, end: { x: tableRight, y: lineY }, thickness: BORDER_THICKNESS, color: BORDER_COLOR });
    });
    colBoundaries.forEach((x) => {
      page.drawLine({ start: { x, y: tableTop }, end: { x, y: tableBottom }, thickness: BORDER_THICKNESS, color: BORDER_COLOR });
    });
  };

  const drawRow = (cells: { colIndex: number; text: string; align?: "left" | "right"; bold?: boolean; size?: number }[]) => {
    ensureSpace(ROW_HEIGHT);
    for (const cell of cells) {
      const useFont = cell.bold ? bold : font;
      const size = cell.size ?? 9;
      if (cell.align === "right") drawRight(page, cell.text, cell.colIndex, y - 11, size, useFont);
      else drawLeft(page, cell.text, cell.colIndex, y - 11, size, useFont);
    }
    y -= ROW_HEIGHT;
    rowBottoms.push(y);
  };

  // ── Header row ──
  drawRow([
    { colIndex: -1, text: "Date", bold: true },
    ...rates.map((rate, i) => ({ colIndex: i, text: percentLabelFor(rate), bold: true, align: "right" as const })),
    { colIndex: rates.length, text: "Total", bold: true, align: "right" as const }, // ALIGNED RIGHT
  ]);

  const allDates = new Set<string>();
// ── Collect all dates used by the rates ──

  rates.forEach((rate) => {
    rate.entries.forEach((entry) => {
      if (entry.date && entry.hours > 0) {
        allDates.add(entry.date);
      }
    });
  });

  const sortedDates = Array.from(allDates).sort();

  // ── Draw rows for each date ──
  for (const date of sortedDates) {
    const cells = [
      {
        colIndex: -1,
        text: formatShortDate(date),
      },
    ];

    rates.forEach((rate, i) => {
      const entry = rate.entries.find((e) => e.date === date);

      if (entry && entry.hours > 0) {
        cells.push({
          colIndex: i,
          text: formatTrim(entry.hours, 2),
          align: "right" as any,
        } as any);
      }
    });

    drawRow(cells as any);
  }

  // ── Separator row ──
  drawRow([]);

  // ── Totals ──
  const summaryRow = (
    label: string,
    getValue: (res: RigRateBreakdownResult) => string,
    opts: { bold?: boolean; totalValue?: string } = {}
  ) => {
    const cells: { colIndex: number; text: string; align?: "left" | "right"; bold?: boolean }[] = [
      { colIndex: -1, text: label, bold: opts.bold },
    ];
    results.forEach((res, i) => {
      cells.push({ colIndex: i, text: getValue(res), align: "right", bold: opts.bold });
    });
    if (opts.totalValue) {
      cells.push({ colIndex: rates.length, text: opts.totalValue, align: "right", bold: true });
    }
    drawRow(cells);
  };

  summaryRow("Total", (res) => formatTrim(res.totalHours, 2));
  summaryRow("Total (days)", (res) => formatTrim(res.totalDays, 3), { bold: true });
  summaryRow(`${companySharePercent}% Split (days)`, (res) => formatTrim(res.effectiveQty, 4), { bold: true });

  const totalAmountUsd = results.reduce((sum, res) => sum + res.amountUsd, 0);
  const totalAmountNgn = results.reduce((sum, res) => sum + res.amountNgn, 0);

  summaryRow("Amount USD", (res) => formatFixed(res.amountUsd, 2), { totalValue: formatFixed(totalAmountUsd, 2) });
  summaryRow("Amount NGN", (res) => formatFixed(res.amountNgn, 2), { totalValue: formatFixed(totalAmountNgn, 2) });

  const usdRowY = rowBottoms[rowBottoms.length - 2] + 4;
  const ngnRowY = rowBottoms[rowBottoms.length - 1] + 4;
  page.drawText("USD", { x: tableRight + 4, y: usdRowY, size: 9, font: bold, color: rgb(0, 0, 0) });
  page.drawText("NGN", { x: tableRight + 4, y: ngnRowY, size: 9, font: bold, color: rgb(0, 0, 0) });

  drawGrid();

  // ── Rate legend (top-right of the table) ──
  const legendX = tableRight + legendGap;
  const legendAmountRight = legendX + 78;
  const legendLabelX = legendAmountRight + 8;
  let legendY = tableTop - 12;

  rates.forEach((rate, i) => {
    const hasUsd = Number(rate.usddailyRate) > 0;
    const hasNgn = Number(rate.ngndailyRate) > 0;
    
    if (hasUsd) {
      page.drawText("$", { x: legendX, y: legendY, size: 8.5, font, color: rgb(0, 0, 0) });
      const text = formatFixed(Number(rate.usddailyRate), 2);
      const w = bold.widthOfTextAtSize(text, 8.5);
      page.drawText(text, { x: legendAmountRight - w, y: legendY, size: 8.5, font: bold, color: rgb(0, 0, 0) });
      page.drawText(sanitizePdfText(rate.rateName), { x: legendLabelX, y: legendY, size: 8.5, font, color: rgb(0, 0, 0) });
      legendY -= 13;
    }
    if (hasNgn) {
      page.drawText("NGN", { x: legendX, y: legendY, size: 8.5, font, color: rgb(0, 0, 0) }); 
      const text = formatFixed(Number(rate.ngndailyRate), 2);
      const w = bold.widthOfTextAtSize(text, 8.5);
      page.drawText(text, { x: legendAmountRight - w, y: legendY, size: 8.5, font: bold, color: rgb(0, 0, 0) });
      page.drawText(sanitizePdfText(rate.rateName), { x: legendLabelX, y: legendY, size: 8.5, font, color: rgb(0, 0, 0) });
      legendY -= 13;
    }
  });

  const exchangeRates = Array.from(
    new Set(
      rates
        .map((rate) => rate.currencySplit?.exchangeRate)
        .filter((value): value is number => Number(value) > 0)
        .map(Number)
    )
  );

  exchangeRates.forEach((exRate) => {
    const text = formatFixed(exRate, 4);
    const w = font.widthOfTextAtSize(text, 8.5);
    page.drawText(text, { x: legendAmountRight - w, y: legendY, size: 8.5, font, color: rgb(0, 0, 0) });
    page.drawText("Exchange rate", { x: legendLabelX, y: legendY, size: 8.5, font, color: rgb(0, 0, 0) });
    legendY -= 13;
  });

  const bytes = await pdfDoc.save();
  const safeLabel = locationLabel.replace(/[^a-z0-9]+/gi, "_").toLowerCase();
  const fileBytes = new Uint8Array(bytes.byteLength);
  fileBytes.set(bytes);
  const pdfFile = new File([fileBytes.buffer], `rig-rate-breakdown-${safeLabel}.pdf`, { type: "application/pdf" });

  return { pdfFile, results };
}