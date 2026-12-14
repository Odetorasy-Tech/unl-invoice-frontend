import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// Shared with the WCC form/edit screens so catering line-item descriptions
// stay in sync with the location_catering_prices categories.
export const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: "Extra breakfast",
  EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
  FULL_ACCOMMODATION: "Full accommodation",
  ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
};

// ── Types ────────────────────────────────────────────────────────────────────

export const CATERING_ANALYSIS_CATEGORIES = [
  "REAC 3RD PARTY",
  "REAC COMM",
  "REAC PERSONNEL",
] as const;

export type CateringAnalysisCategory =
  (typeof CATERING_ANALYSIS_CATEGORIES)[number];

export interface CateringAnalysisCategoryInput {
  breakfast: number;
  lunch: number;
  dinner: number;

  // "Personnel in full accommodation" headcount for this category.
  accomm: number;
}

export interface CateringAnalysisInput {
  month: string; // e.g. "July"
  year: number; // e.g. 2026
  locationLabel?: string; // e.g. "HL19" — shown in the title if provided

  data: Record<
    CateringAnalysisCategory,
    CateringAnalysisCategoryInput
  >;

  // Contractual free-feed quota for REAC COMM's breakfast & lunch
  // (the "21" in the sample).
  commFreeQuota: number;

  // Contracted manday allowance deducted from total accommodation headcount
  // (the "450" in the sample).
  contractManday: number;
}

export interface CateringAnalysisResult {
  totals: {
    breakfast: number;
    lunch: number;
    dinner: number;
    accomm: number;
  };

  extraBreakfastByCategory: Record<
    CateringAnalysisCategory,
    number
  >;

  extraBreakfastTotal: number;

  extraLunchByCategory: Record<
    CateringAnalysisCategory,
    number
  >;

  extraLunchSubtotal: number;

  extraDinner: number;

  extraLunchDinnerTotal: number;

  mandayDiff: number; // totals.accomm - contractManday (can be negative)

  personnelFullAccommQty: number;
  // max(0, mandayDiff) — what gets billed
}

// ── Calculation ─────────────────────────────────────────────────────────────

function quotaFor(
  category: CateringAnalysisCategory,
  input: CateringAnalysisCategoryInput,
  commFreeQuota: number
) {
  return category === "REAC COMM"
    ? commFreeQuota
    : input.accomm;
}

export function computeCateringAnalysis(
  input: CateringAnalysisInput
): CateringAnalysisResult {
  const {
    data,
    commFreeQuota,
    contractManday,
  } = input;

  const totals =
    CATERING_ANALYSIS_CATEGORIES.reduce(
      (acc, cat) => {
        acc.breakfast +=
          Number(data[cat]?.breakfast) || 0;

        acc.lunch +=
          Number(data[cat]?.lunch) || 0;

        acc.dinner +=
          Number(data[cat]?.dinner) || 0;

        acc.accomm +=
          Number(data[cat]?.accomm) || 0;

        return acc;
      },
      {
        breakfast: 0,
        lunch: 0,
        dinner: 0,
        accomm: 0,
      }
    );

  const extraBreakfastByCategory =
    {} as Record<
      CateringAnalysisCategory,
      number
    >;

  const extraLunchByCategory =
    {} as Record<
      CateringAnalysisCategory,
      number
    >;

  for (const cat of CATERING_ANALYSIS_CATEGORIES) {
    const catInput =
      data[cat] || {
        breakfast: 0,
        lunch: 0,
        dinner: 0,
        accomm: 0,
      };

    const quota = quotaFor(
      cat,
      catInput,
      commFreeQuota
    );

    extraBreakfastByCategory[cat] =
      Math.max(
        0,
        (Number(catInput.breakfast) || 0) -
          quota
      );

    extraLunchByCategory[cat] =
      Math.max(
        0,
        (Number(catInput.lunch) || 0) -
          quota
      );
  }

  const extraBreakfastTotal =
    CATERING_ANALYSIS_CATEGORIES.reduce(
      (sum, cat) =>
        sum +
        extraBreakfastByCategory[cat],
      0
    );

  const extraLunchSubtotal =
    CATERING_ANALYSIS_CATEGORIES.reduce(
      (sum, cat) =>
        sum +
        extraLunchByCategory[cat],
      0
    );

  // Dinner is only ever compared in aggregate
  // against total accommodation.
  const extraDinner = Math.max(
    0,
    totals.dinner - totals.accomm
  );

  const extraLunchDinnerTotal =
    extraLunchSubtotal + extraDinner;

  const mandayDiff =
    totals.accomm -
    (Number(contractManday) || 0);

  const personnelFullAccommQty =
    Math.max(0, mandayDiff);

  return {
    totals,
    extraBreakfastByCategory,
    extraBreakfastTotal,
    extraLunchByCategory,
    extraLunchSubtotal,
    extraDinner,
    extraLunchDinnerTotal,
    mandayDiff,
    personnelFullAccommQty,
  };
}

// ── PDF rendering ────────────────────────────────────────────────────────────

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 55;

// Available printable width:
//
// 595.28 - 55 - 55 = 485.28
//
// Keep all table widths at or below this value.
const CONTENT_WIDTH =
  PAGE_W - MARGIN * 2;

interface Col {
  width: number;
  align?: "left" | "right" | "center";
}

/**
 * Find the largest font size that allows text to fit
 * inside the available cell width.
 *
 * This prevents long headers such as:
 *
 * "PERSONNEL IN FULL ACCOM"
 *
 * from overflowing their cells.
 */
function getFittingFontSize(
  font: any,
  text: string,
  requestedSize: number,
  availableWidth: number,
  minSize = 6
) {
  if (!text) return requestedSize;

  let size = requestedSize;

  while (
    size > minSize &&
    font.widthOfTextAtSize(text, size) >
      availableWidth
  ) {
    size -= 0.25;
  }

  return Math.max(size, minSize);
}

function drawTable(
  page: any,
  fonts: { regular: any; bold: any },
  opts: {
    x: number;
    y: number;
    rowHeight: number;
    fontSize: number;
    cols: Col[];
    rows: {
      cells: string[];
      bold?: boolean;
      highlightCol?: number;
      header?: boolean;
      mergeCenter?: boolean; // <-- Added flag for merged headers
    }[];
  }
) {
  const { x, y, rowHeight, fontSize, cols, rows } = opts;
  const tableWidth = cols.reduce((s, c) => s + c.width, 0);
  let curY = y;

  rows.forEach((row) => {
    let curX = x;

    // ── Highlight cell background ──────────────────────────────────────────
    if (row.highlightCol !== undefined && cols[row.highlightCol]) {
      let hx = x;
      for (let i = 0; i < row.highlightCol; i++) {
        hx += cols[i].width;
      }
      page.drawRectangle({
        x: hx,
        y: curY - rowHeight,
        width: cols[row.highlightCol].width,
        height: rowHeight,
        color: rgb(0.7, 0.85, 0.9),
      });
    }

    // ── Cells ──────────────────────────────────────────────────────────────
    if (row.mergeCenter) {
      // Draw a single centered text block across the entire table width
      const font = row.bold ? fonts.bold : fonts.regular;
      const text = row.cells[0] || "";
      const availableTextWidth = Math.max(1, tableWidth - 12);
      const actualFontSize = getFittingFontSize(font, text, fontSize, availableTextWidth);
      const textWidth = font.widthOfTextAtSize(text, actualFontSize);
      
      const tx = x + (tableWidth - textWidth) / 2;
      
      page.drawText(text, {
        x: tx,
        y: curY - rowHeight + (rowHeight - actualFontSize) / 2 + 1,
        size: actualFontSize,
        font,
        color: rgb(0, 0, 0),
      });
    } else {
      // Standard individual cell drawing
      row.cells.forEach((text, i) => {
        const col = cols[i];
        if (!col) return;

        const font = row.bold ? fonts.bold : fonts.regular;
        const safeText = text === undefined || text === null ? "" : String(text);
        const availableTextWidth = Math.max(1, col.width - 12);
        const actualFontSize = getFittingFontSize(font, safeText, fontSize, availableTextWidth);
        const textWidth = font.widthOfTextAtSize(safeText, actualFontSize);

        let tx: number;
        if (col.align === "right") {
          tx = curX + col.width - 6 - textWidth;
        } else if (col.align === "center") {
          tx = curX + (col.width - textWidth) / 2;
        } else {
          tx = curX + 6;
        }

        page.drawText(safeText, {
          x: tx,
          y: curY - rowHeight + (rowHeight - actualFontSize) / 2 + 1,
          size: actualFontSize,
          font,
          color: rgb(0, 0, 0),
        });

        curX += col.width;
      });
    }

    curY -= rowHeight;
  });

  // ── Grid lines ───────────────────────────────────────────────────────────
  let lineY = y;
  
  // Vertical lines per-row (allows skipping inner lines for merged rows)
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    let lineX = x;

    for (let c = 0; c <= cols.length; c++) {
      // Draw vertical lines. Skip inner lines if the row is merged.
      if (!row.mergeCenter || c === 0 || c === cols.length) {
        page.drawLine({
          start: { x: lineX, y: lineY },
          end: { x: lineX, y: lineY - rowHeight },
          thickness: 0.75,
          color: rgb(0, 0, 0),
        });
      }
      if (c < cols.length) lineX += cols[c].width;
    }
    lineY -= rowHeight;
  }

  // Horizontal lines
  for (let r = 0; r <= rows.length; r++) {
    const ly = y - r * rowHeight;
    page.drawLine({
      start: { x, y: ly },
      end: { x: x + tableWidth, y: ly },
      thickness: 0.75,
      color: rgb(0, 0, 0),
    });
  }

  return curY;
}
// ── PDF generation ──────────────────────────────────────────────────────────

export async function generateCateringAnalysisPdfBlob(
  input: CateringAnalysisInput
): Promise<{
  blob: Blob;
  result: CateringAnalysisResult;
  filename: string;
}> {
  const result =
    computeCateringAnalysis(input);

  const doc =
    await PDFDocument.create();

  const page = doc.addPage([
    PAGE_W,
    PAGE_H,
  ]);

  const regular =
    await doc.embedFont(
      StandardFonts.Helvetica
    );

  const bold =
    await doc.embedFont(
      StandardFonts.HelveticaBold
    );

  // ── Title ─────────────────────────────────────────────────────────────────

  const title = `ANALYSIS FOR ${input.month.toUpperCase()} ${input.year} MEAL WCC`;

  const titleSize = 12;

  const titleWidth =
    bold.widthOfTextAtSize(
      title,
      titleSize
    );

  page.drawText(title, {
    x:
      (PAGE_W - titleWidth) / 2,
    y: PAGE_H - 70,
    size: titleSize,
    font: bold,
  });

  const fmt = (n: number) =>
    Math.round(n).toLocaleString(
      "en-US"
    );

  // ── Main table ────────────────────────────────────────────────────────────
  //
  // IMPORTANT:
  //
  // Available width = 485.28
  //
  // 125 + 70 + 70 + 70 + 150 = 485
  //
  // This keeps the entire table inside the
  // printable page width while giving the
  // longest header the most space.

  const mainCols: Col[] = [
    {
      width: 125,
      align: "left",
    },
    {
      width: 70,
      align: "center",
    },
    {
      width: 70,
      align: "center",
    },
    {
      width: 70,
      align: "center",
    },
    {
      width: 150,
      align: "center",
    },
  ];

  const mainRows = [
    {
      cells: [
        "",
        "BREAK FAST",
        "LUNCH",
        "DINNER",
        "PERSONNEL IN FULL ACCOM",
      ],
      bold: true,
      header: true,
    },

    ...CATERING_ANALYSIS_CATEGORIES.map(
      (cat) => ({
        cells: [
          cat,
          fmt(
            input.data[cat]
              ?.breakfast || 0
          ),
          fmt(
            input.data[cat]
              ?.lunch || 0
          ),
          fmt(
            input.data[cat]
              ?.dinner || 0
          ),
          fmt(
            input.data[cat]
              ?.accomm || 0
          ),
        ],
      })
    ),

    {
      cells: [
        "",
        fmt(
          result.totals.breakfast
        ),
        fmt(
          result.totals.lunch
        ),
        fmt(
          result.totals.dinner
        ),
        fmt(
          result.totals.accomm
        ),
      ],
      bold: true,
    },
  ];

  let y = PAGE_H - 100;

  y = drawTable(
    page,
    {
      regular,
      bold,
    },
    {
      x: MARGIN,
      y,
      rowHeight: 18,
      fontSize: 9,
      cols: mainCols,
      rows: mainRows,
    }
  );

  // ── MANDAY table ──────────────────────────────────────────────────────────

  y -= 40;

  const mandayCols: Col[] = [
    {
      width: 130,
      align: "left",
    },
    {
      width: 90,
      align: "right",
    },
    {
      width: 90,
      align: "right",
    },
    {
      width: 90,
      align: "right",
    },
  ];

  y = drawTable(
    page,
    {
      regular,
      bold,
    },
    {
      x: MARGIN,
      y,
      rowHeight: 18,
      fontSize: 9,
      cols: mandayCols,
      rows: [
        {
          cells: [
            "MANDAY",
            fmt(
              result.totals.accomm
            ),
            fmt(
              input.contractManday
            ),
            fmt(
              result.mandayDiff
            ),
          ],
          bold: true,
          highlightCol: 2,
        },
      ],
    }
  );

  // ── EXTRA B.F table ──────────────────────────────────────────────────────

  y -= 40;

  const extraCols: Col[] = [
    {
      width: 140,
      align: "left",
    },
    {
      width: 80,
      align: "right",
    },
    {
      width: 80,
      align: "right",
    },
    {
      width: 80,
      align: "right",
    },
  ];

  y = drawTable(
    page,
    {
      regular,
      bold,
    },
    {
      x: MARGIN,
      y,
      rowHeight: 16,
      fontSize: 9,
      cols: extraCols,
      rows: [
        {
          cells: [
            "EXTRA B.F",
            "",
            "",
            "",
          ],
          mergeCenter: true,
          bold: true,
        },

        ...CATERING_ANALYSIS_CATEGORIES.map(
          (cat) => ({
            cells: [
              cat,

              fmt(
                input.data[cat]
                  ?.breakfast || 0
              ),

              fmt(
                cat === "REAC COMM"
                  ? input.commFreeQuota
                  : input.data[cat]
                      ?.accomm || 0
              ),

              fmt(
                result
                  .extraBreakfastByCategory[
                  cat
                ]
              ),
            ],
          })
        ),

        {
          cells: [
            "",
            "",
            "",
            fmt(
              result.extraBreakfastTotal
            ),
          ],
          bold: true,
        },
      ],
    }
  );

  // ── EXTRA LUNCH table ─────────────────────────────────────────────────────

  y -= 40;

  y = drawTable(
    page,
    {
      regular,
      bold,
    },
    {
      x: MARGIN,
      y,
      rowHeight: 16,
      fontSize: 9,
      cols: extraCols,
      rows: [
        {
          cells: [
            "EXTRA LUNCH",
            "",
            "",
            "",
          ],
          mergeCenter: true,
          bold: true,
        },

        ...CATERING_ANALYSIS_CATEGORIES.map(
          (cat) => ({
            cells: [
              cat,

              fmt(
                input.data[cat]
                  ?.lunch || 0
              ),

              fmt(
                cat === "REAC COMM"
                  ? input.commFreeQuota
                  : input.data[cat]
                      ?.accomm || 0
              ),

              fmt(
                result
                  .extraLunchByCategory[
                  cat
                ]
              ),
            ],
          })
        ),

        {
          cells: [
            "",
            "",
            "",
            fmt(
              result.extraLunchSubtotal
            ),
          ],
          bold: true,
        },

        {
          cells: [
            "DINNER",
            fmt(
              result.totals.dinner
            ),
            fmt(
              result.totals.accomm
            ),
            fmt(
              result.extraDinner
            ),
          ],
          bold :true,
        },

        {
          cells: [
            "",
            "",
            "",
            fmt(
              result.extraLunchDinnerTotal
            ),
          ],
          bold: true,
        },
      ],
    }
  );

  // ── Save ──────────────────────────────────────────────────────────────────

  const bytes =
    await doc.save();

  const filename =
    `Catering Analysis - ${input.month} ${input.year}${
      input.locationLabel
        ? ` ${input.locationLabel}`
        : ""
    }.pdf`;

  return {
    blob: new Blob(
      [
        bytes.buffer as ArrayBuffer,
      ],
      {
        type: "application/pdf",
      }
    ),
    result,
    filename,
  };
}