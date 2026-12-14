export type SortDir = "asc" | "desc";
export interface SortState {
  key: string;
  dir: SortDir;
}

/** Epoch ms for an ISO date/datetime; 0 when missing/invalid so those rows sort last on "desc". */
export function toTime(value?: string | null): number {
  if (!value) return 0;
  const t = Date.parse(value);
  return Number.isNaN(t) ? 0 : t;
}

/** "2026-03-14T08:00:00Z" -> "2026-03-14". yyyy-MM-dd strings compare correctly as plain strings. */
export const dayOf = (value?: string | null): string => (value ? value.slice(0, 10) : "");

export function inDayRange(day: string, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!day) return false;
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

export function compareText(a?: string | null, b?: string | null): number {
  return (a ?? "").localeCompare(b ?? "", undefined, { numeric: true, sensitivity: "base" });
}

/** Lower-cased searchable blob for a row. */
export function makeHaystack(...parts: unknown[]): string {
  return parts
    .filter((p) => p !== null && p !== undefined && p !== "")
    .join(" ")
    .toLowerCase();
}

/** "pe 2026  usan" -> ["pe","2026","usan"]; a row must contain EVERY term (any order). */
export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export const matchesTerms = (haystack: string, terms: string[]) => terms.every((t) => haystack.includes(t));

export function sortRows<T>(
  rows: T[],
  sort: SortState,
  comparators: Record<string, (a: T, b: T) => number>,
  tieBreak?: (a: T, b: T) => number,
): T[] {
  const cmp = comparators[sort.key];
  if (!cmp) return rows;
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => sign * cmp(a, b) || (tieBreak ? tieBreak(a, b) : 0));
}

export function paginate<T>(rows: T[], page: number, pageSize: number) {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);
  return {
    pageRows,
    total,
    totalPages,
    page: safePage,
    from: total === 0 ? 0 : start + 1,
    to: start + pageRows.length,
  };
}

/** Group + sum a numeric value by currency, for the "totals of what you're looking at" bars. */
export function sumByCurrency<T>(rows: T[], currencyOf: (r: T) => string, valueOf: (r: T) => number) {
  const map = new Map<string, number>();
  for (const r of rows) map.set(currencyOf(r), (map.get(currencyOf(r)) ?? 0) + valueOf(r));
  return Array.from(map.entries());
}

const FMT_LOCAL = new Intl.DateTimeFormat(undefined, { month: "short", day: "2-digit", year: "numeric" });
const FMT_UTC = new Intl.DateTimeFormat(undefined, { month: "short", day: "2-digit", year: "numeric", timeZone: "UTC" });
const PLAIN_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "Mar 14, 2026". A bare yyyy-MM-dd is formatted in UTC so the day never shifts with the viewer's timezone. */
export function formatDay(iso?: string | null): string {
  if (!iso) return "—";
  const plain = PLAIN_DAY.test(iso);
  const d = new Date(plain ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return "—";
  return (plain ? FMT_UTC : FMT_LOCAL).format(d);
}