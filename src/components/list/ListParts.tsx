import { useEffect, useRef, type ReactNode } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { SortState } from "@/lib/list-utils";

// ───────────────────────── Search box ─────────────────────────
export function SearchBox({
  value, onChange, placeholder, shortPlaceholder, className = "",
}: { value: string; onChange: (v: string) => void; placeholder: string; shortPlaceholder?: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const isMobile = useIsMobile();

  // "/" focuses search from anywhere (unless you're already typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape" && value) { e.preventDefault(); onChange(""); } }}
        placeholder={isMobile && shortPlaceholder ? shortPlaceholder : placeholder}
        aria-label={placeholder}
        type="search"
        enterKeyHint="search"
        autoCapitalize="none"
        autoCorrect="off"
        className="h-10 rounded-xl pl-9 pr-16"
      />
      {value ? (
        <button
          type="button"
          onClick={() => { onChange(""); ref.current?.focus(); }}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border bg-muted px-1.5 text-[10px] font-medium text-muted-foreground md:block">/</kbd>
      )}
    </div>
  );
}

// ───────────────────────── Sorting ─────────────────────────
export const ariaSortFor = (sort: SortState, key: string): "ascending" | "descending" | "none" =>
  sort.key !== key ? "none" : sort.dir === "asc" ? "ascending" : "descending";

export function SortHeader({
  label, sortKey, sort, onSort, firstDir = "asc", align = "left",
}: {
  label: string; sortKey: string; sort: SortState;
  onSort: (key: string, firstDir?: "asc" | "desc") => void;
  /** Direction the first click sorts by (dates & amounts feel right as "desc"). */
  firstDir?: "asc" | "desc"; align?: "left" | "right" | "center";
}) {
  const active = sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey, firstDir)}
      title={`Sort by ${label}`}
      className={[
        "group inline-flex items-center gap-1 uppercase tracking-wider transition-colors hover:text-foreground",
        align === "right" ? "justify-end" : align === "center" ? "justify-center" : "",
        active ? "text-foreground" : "",
      ].join(" ")}
    >
      {label}
      <Icon className={`h-3 w-3 shrink-0 ${active ? "opacity-100" : "opacity-40 group-hover:opacity-80"}`} />
    </button>
  );
}

// ───────────────────────── Highlight matches ─────────────────────────
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function Highlight({ text, terms }: { text?: string | null; terms: string[] }) {
  if (!text) return <>{text ?? ""}</>;
  if (terms.length === 0) return <>{text}</>;
  const re = new RegExp(`(${terms.map(escapeRe).join("|")})`, "ig");
  const parts = text.split(re);
  const lower = new Set(terms);
  return (
    <>
      {parts.map((part, i) =>
        lower.has(part.toLowerCase()) ? (
          <mark key={i} className="rounded bg-yellow-200/80 px-0.5 text-inherit dark:bg-yellow-500/30">{part}</mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

// ───────────────────────── Active filter chips ─────────────────────────
export interface FilterChip { key: string; label: string; onRemove: () => void }

export function ActiveFilters({ chips, search, onClearSearch, onClearAll }: {
  chips: FilterChip[]; search: string; onClearSearch: () => void; onClearAll: () => void;
}) {
  const hasSearch = search.trim() !== "";
  if (chips.length === 0 && !hasSearch) return null;
  const chip = "inline-flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2.5 pr-1 text-xs";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {hasSearch && (
        <span className={chip}>
          Search: <b className="font-medium">{search.trim()}</b>
          <button type="button" aria-label="Remove search" onClick={onClearSearch} className="rounded-full p-0.5 hover:bg-background"><X className="h-3 w-3" /></button>
        </span>
      )}
      {chips.map((c) => (
        <span key={c.key} className={chip}>
          {c.label}
          <button type="button" aria-label={`Remove filter ${c.label}`} onClick={c.onRemove} className="rounded-full p-0.5 hover:bg-background"><X className="h-3 w-3" /></button>
        </span>
      ))}
      <Button variant="ghost" size="sm" className="h-6 px-2 text-xs text-muted-foreground" onClick={onClearAll}>Clear all</Button>
    </div>
  );
}

// ───────────────────────── Result count ─────────────────────────
export function ResultSummary({ shown, total, noun, loading }: { shown: number; total: number; noun: string; loading?: boolean }) {
  if (loading) return <p className="text-xs text-muted-foreground">Loading…</p>;
  const plural = (n: number) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;
  return (
    <p className="text-xs text-muted-foreground" aria-live="polite">
      {shown === total ? plural(total) : <><b className="text-foreground">{shown.toLocaleString()}</b> of {plural(total)} match</>}
    </p>
  );
}

// ───────────────────────── Empty state ─────────────────────────
export function EmptyState({ icon, title, hint, action }: { icon: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="px-6 py-16 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center text-muted-foreground/50">{icon}</div>
      <p className="mt-3 font-medium">{title}</p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ───────────────────────── Pagination ─────────────────────────
function pageWindow(page: number, totalPages: number): Array<number | "…"> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const set = new Set([1, totalPages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= totalPages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: Array<number | "…"> = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push("…");
    out.push(n);
  });
  return out;
}

export function ListPagination({
  page, totalPages, total, from, to, pageSize, pageSizes, onPage, onPageSize,
}: {
  page: number; totalPages: number; total: number; from: number; to: number;
  pageSize: number; pageSizes: number[]; onPage: (p: number) => void; onPageSize: (n: number) => void;
}) {
  if (total === 0) return null;
  return (
    <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>
          Showing <b className="text-foreground">{from.toLocaleString()}–{to.toLocaleString()}</b> of <b className="text-foreground">{total.toLocaleString()}</b>
        </span>
        <div className="flex items-center gap-1.5">
          <span>Rows</span>
          <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))}>
            <SelectTrigger className="h-8 w-[72px] rounded-lg text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{pageSizes.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>

      {totalPages > 1 && (
        <nav className="flex items-center gap-1" aria-label="Pagination">
          <Button variant="outline" size="icon" className="h-8 w-8 rounded-lg" disabled={page === 1} onClick={() => onPage(1)} aria-label="First page"><ChevronsLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" className="h-8 w-8 rounded-lg" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
          {pageWindow(page, totalPages).map((n, i) =>
            n === "…" ? (
              <span key={`gap-${i}`} className="px-1 text-xs text-muted-foreground">…</span>
            ) : (
              <Button key={n} variant={n === page ? "default" : "outline"} size="icon" className="h-8 w-8 rounded-lg text-xs" onClick={() => onPage(n)} aria-current={n === page ? "page" : undefined}>{n}</Button>
            ),
          )}
          <Button variant="outline" size="icon" className="h-8 w-8 rounded-lg" disabled={page === totalPages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" className="h-8 w-8 rounded-lg" disabled={page === totalPages} onClick={() => onPage(totalPages)} aria-label="Last page"><ChevronsRight className="h-4 w-4" /></Button>
        </nav>
      )}
    </div>
  );
}

// ───────────────────────── Tabs with counts ─────────────────────────
export function CountTabs<V extends string>({ value, onChange, tabs }: {
  value: V; onChange: (v: V) => void; tabs: Array<{ value: V; label: string; count: number }>;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card p-2" role="tablist">
      <div className="flex min-w-max gap-1">
        {tabs.map((t) => (
          <button
            key={t.value} type="button" role="tab" aria-selected={value === t.value}
            onClick={() => onChange(t.value)}
            className={["rounded-xl px-4 py-2 text-sm font-medium transition-colors",
              value === t.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"].join(" ")}
          >
            {t.label}
            <span className={["ml-2 rounded-full px-1.5 py-0.5 text-[10px]", value === t.value ? "bg-primary-foreground/15" : "bg-muted"].join(" ")}>{t.count}</span>
          </button>
        ))}
      </div>
    </div>
  );
}