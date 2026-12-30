import { ExcelLink } from "@/components/excel-link";
import { useFlip } from "@/lib/motion";
import { memo, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ClipboardCheck, Pencil, SlidersHorizontal, Trash2 } from "lucide-react";

import { wccLabel } from "@/lib/wcc-label";
import { useListWccs, useListClients, useDeleteWcc, type Wcc } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

import { useListView } from "@/hooks/use-list-view";
import { ActiveFilters, CountTabs, EmptyState, Highlight, ListPagination, ResultSummary, SearchBox, SortHeader, ariaSortFor, type FilterChip } from "@/components/list/ListParts";
import { ConfirmDelete } from "@/components/list/ConfirmDelete";
import { compareText, dayOf, formatDay, inDayRange, makeHaystack, matchesTerms, sortRows, toTime } from "@/lib/list-utils";
import { fmtMoney, toNum } from "@/lib/invoice-utils";

const TYPES = {
  NORMAL: { label: "Normal", variant: "secondary" },
  RIG_RATE: { label: "Rig rate", variant: "default" },
  CATERING: { label: "Catering", variant: "outline" },
} as const;
type TypeKey = keyof typeof TYPES;

// MUST be module-level (stable identity) — useListView depends on them.
const DEFAULT_FILTERS = { type: "ALL", client: "ALL", from: "", to: "", invoicing: "ALL", seStatus: "ALL" };

// reconciliation status from the server (invoiced SE value against the WCC value)
const SE_STATUS: Record<string, { label: string; className: string }> = {
  RAISED_SENT: { label: "Raised and sent", className: "border-border text-muted-foreground" },
  PARTIAL_SE: { label: "Partial SE", className: "border-amber-300 text-amber-700" },
  FULLY_COVERED: { label: "Fully covered", className: "border-green-300 text-green-700" },
  EXCESS: { label: "Excess", className: "border-violet-300 text-violet-700" },
  COVERED_BY_EXCESS: { label: "Covered by excess", className: "border-teal-300 text-teal-700" },
};
const DEFAULT_SORT = { key: "created", dir: "desc" } as const;

interface Row {
  wcc: Wcc;
  clientName: string;
  typeLabel: string;
  ts: number;
  day: string;
  usd: number;
  ngn: number;
  /** null when the list endpoint didn't include line items */
  lines: { total: number; invoiced: number } | null;
  hay: string;
}

const COMPARATORS: Record<string, (a: Row, b: Row) => number> = {
  wcc: (a, b) => (a.wcc.id ?? 0) - (b.wcc.id ?? 0),
  client: (a, b) => compareText(a.clientName, b.clientName),
  type: (a, b) => compareText(a.typeLabel, b.typeLabel),
  well: (a, b) => compareText(a.wcc.wellName, b.wcc.wellName),
  usd: (a, b) => a.usd - b.usd,
  ngn: (a, b) => a.ngn - b.ngn,
  created: (a, b) => a.ts - b.ts,
};
// newest first whenever two rows tie on the chosen column
const TIE_BREAK = (a: Row, b: Row) => b.ts - a.ts || b.wcc.id - a.wcc.id;

const WccRow = memo(function WccRow({
  row, terms, onOpen, onDelete,
}: { row: Row; terms: string[]; onOpen: (id: number) => void; onDelete: (row: Row) => void }) {
  const { wcc } = row;
  const t = TYPES[wcc.wccType as TypeKey] ?? TYPES.NORMAL;
  return (
    <tr
      data-flip-key={row.wcc.id}
      tabIndex={0}
      onClick={() => onOpen(wcc.id)}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen(wcc.id); }}
      className="group cursor-pointer transition-colors hover:bg-muted/40 focus:bg-muted/60 focus:outline-none focus:ring-1 focus:ring-ring"
    >
      <td className="p-3 font-semibold"><Highlight text={wccLabel(wcc)} terms={terms} /></td>
      <td className="p-3"><Highlight text={row.clientName || "—"} terms={terms} /></td>
      <td className="p-3"><Badge variant={t.variant}>{t.label}</Badge></td>
      <td className="min-w-[180px] p-3">
        <div className="text-foreground/90"><Highlight text={wcc.wellName || "—"} terms={terms} /></div>
        {wcc.jobDescription && (
          <div className="max-w-[240px] truncate text-xs text-muted-foreground" title={wcc.jobDescription}>
            <Highlight text={wcc.jobDescription} terms={terms} />
          </div>
        )}
      </td>
      <td className="p-3 text-right font-mono">${fmtMoney(row.usd)}</td>
      <td className="p-3 text-right font-mono">₦{fmtMoney(row.ngn)}</td>
      <td className="p-3">
        {(() => {
          const st = SE_STATUS[(wcc as any).seStatus ?? ""];
          return st ? <Badge variant="outline" className={`whitespace-nowrap text-[11px] ${st.className}`}>{st.label}</Badge> : <span className="text-muted-foreground">—</span>;
        })()}
      </td>
      <td className="p-3">
        {row.lines ? (
          <Badge variant={row.lines.total > 0 && row.lines.invoiced === row.lines.total ? "default" : "outline"} className="font-mono text-[11px]">
            {row.lines.invoiced}/{row.lines.total} invoiced
          </Badge>
        ) : <span className="text-muted-foreground">—</span>}
      </td>
      <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDay(wcc.createdAt)}</td>
      <td className="p-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-end gap-0.5 transition-opacity focus-within:opacity-100 xl:opacity-0 xl:group-hover:opacity-100">
          <Button aria-label="Edit" asChild variant="ghost" size="icon" className="h-8 w-8" title="Edit">
            <Link href={`/wcc/${wcc.id}/edit`}><Pencil className="h-4 w-4" /></Link>
          </Button>
          <Button aria-label="Delete" variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive" title="Delete" onClick={() => onDelete(row)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </td>
    </tr>
  );
});

const WccCard = memo(function WccCard({
  row, terms, onOpen, onDelete,
}: { row: Row; terms: string[]; onOpen: (id: number) => void; onDelete: (row: Row) => void }) {
  const { wcc } = row;
  const t = TYPES[wcc.wccType as TypeKey] ?? TYPES.NORMAL;
  return (
    <li className="rounded-xl border bg-card p-4 shadow-xs">
      <button type="button" onClick={() => onOpen(wcc.id)} className="block w-full text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-all font-semibold"><Highlight text={wccLabel(wcc)} terms={terms} /></p>
            <p className="truncate text-sm text-muted-foreground"><Highlight text={row.clientName || "—"} terms={terms} /></p>
          </div>
          <Badge variant={t.variant}>{t.label}</Badge>
        </div>
        <p className="mt-2 text-sm"><Highlight text={wcc.wellName || "—"} terms={terms} /></p>
        {wcc.jobDescription && <p className="line-clamp-2 text-xs text-muted-foreground"><Highlight text={wcc.jobDescription} terms={terms} /></p>}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <p className="font-mono text-sm font-semibold">${fmtMoney(row.usd)} <span className="text-muted-foreground">·</span> ₦{fmtMoney(row.ngn)}</p>
          <p className="text-xs text-muted-foreground">{formatDay(wcc.createdAt)}</p>
        </div>
        {row.lines && (
          <Badge variant={row.lines.total > 0 && row.lines.invoiced === row.lines.total ? "default" : "outline"} className="mt-2 font-mono text-[11px]">
            {row.lines.invoiced}/{row.lines.total} invoiced
          </Badge>
        )}
      </button>
      <div className="mt-3 flex justify-end gap-1 border-t pt-2">
        <Button asChild variant="ghost" size="sm" className="gap-1.5"><Link href={`/wcc/${wcc.id}/edit`}><Pencil className="h-3.5 w-3.5" />Edit</Link></Button>
        <Button variant="ghost" size="sm" className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(row)}><Trash2 className="h-3.5 w-3.5" />Delete</Button>
      </div>
    </li>
  );
});

export default function WccList() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: wccsData, isLoading, refetch } = useListWccs();
  const { data: clientsData } = useListClients();
  const deleteWcc = useDeleteWcc();

  const clients = useMemo(() => (Array.isArray(clientsData) ? clientsData : []), [clientsData]);

  const rows: Row[] = useMemo(() => {
    const clientName = new Map(clients.map((c) => [c.id, c.name]));
    const list: Wcc[] = Array.isArray(wccsData) ? wccsData : [];
    return list.map((w) => {
      const name = clientName.get(w.clientId) ?? "";
      const lines = Array.isArray(w.lineItems)
        ? { total: w.lineItems.length, invoiced: w.lineItems.filter((l) => l.convertedToPo).length }
        : null;
      return {
        wcc: w,
        clientName: name,
        typeLabel: (TYPES[w.wccType as TypeKey] ?? TYPES.NORMAL).label,
        ts: toTime(w.createdAt),
        day: dayOf(w.createdAt),
        usd: toNum(w.totalUsd),
        ngn: toNum(w.totalNgn),
        lines,
        hay: makeHaystack(wccLabel(w), w.wccNumber, name, w.wellName, w.jobDescription, w.poNumber, w.serviceEntryNumber, w.vendorName, w.vendorNumber, w.agreementNo, w.networkAct, w.wccType, (TYPES[w.wccType as TypeKey] ?? TYPES.NORMAL).label),
      };
    });
  }, [wccsData, clients]);

  const hasLineData = rows.some((r) => r.lines !== null);

  const view = useListView({ defaultSort: DEFAULT_SORT, defaultFilters: DEFAULT_FILTERS });
  const { filters, terms } = view;

  // everything except the type tab, so tab counts reflect the other filters
  const baseFiltered = useMemo(
    () =>
      rows.filter((r) => {
        if (filters.client !== "ALL" && String(r.wcc.clientId) !== filters.client) return false;
        if (filters.seStatus !== "ALL" && (r.wcc as any).seStatus !== filters.seStatus) return false;
        if (!inDayRange(r.day, filters.from, filters.to)) return false;
        if (filters.invoicing !== "ALL" && r.lines) {
          const done = r.lines.total > 0 && r.lines.invoiced === r.lines.total;
          if (filters.invoicing === "DONE" && !done) return false;
          if (filters.invoicing === "OPEN" && done) return false;
        }
        return terms.length === 0 || matchesTerms(r.hay, terms);
      }),
    [rows, filters.client, filters.from, filters.to, filters.invoicing, filters.seStatus, terms],
  );

  const typeCounts = useMemo(() => {
    const c: Record<string, number> = { ALL: baseFiltered.length, NORMAL: 0, RIG_RATE: 0, CATERING: 0 };
    for (const r of baseFiltered) c[r.wcc.wccType] = (c[r.wcc.wccType] ?? 0) + 1;
    return c;
  }, [baseFiltered]);

  const filtered = useMemo(
    () => (filters.type === "ALL" ? baseFiltered : baseFiltered.filter((r) => r.wcc.wccType === filters.type)),
    [baseFiltered, filters.type],
  );
  const sorted = useMemo(() => sortRows(filtered, view.sort, COMPARATORS, TIE_BREAK), [filtered, view.sort]);
  const pageInfo = view.paginateRows(sorted);
  const flipBody = useRef<HTMLTableSectionElement | null>(null);
  useFlip(flipBody, [pageInfo.pageRows.map((r) => r.wcc.id).join(",")]); // rows glide to their new place when the sort changes

  const totals = useMemo(() => filtered.reduce((acc, r) => ({ usd: acc.usd + r.usd, ngn: acc.ngn + r.ngn }), { usd: 0, ngn: 0 }), [filtered]);

  // ── delete ──
  const [toDelete, setToDelete] = useState<Row | null>(null);
  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await deleteWcc.mutateAsync({ id: toDelete.wcc.id });
      await refetch();
      toast({ title: `${wccLabel(toDelete.wcc)} deleted` });
    } catch {
      toast({ title: "Could not delete WCC", description: "It may have invoices linked to it.", variant: "destructive" });
    } finally {
      setToDelete(null);
    }
  };

  // ── filter chips ──
  const clientLabel = clients.find((c) => String(c.id) === filters.client)?.name;
  const chips: FilterChip[] = [
    filters.type !== "ALL" && { key: "type", label: `Type: ${TYPES[filters.type as TypeKey]?.label ?? filters.type}`, onRemove: () => view.setFilter("type", "ALL") },
    filters.client !== "ALL" && { key: "client", label: `Client: ${clientLabel ?? filters.client}`, onRemove: () => view.setFilter("client", "ALL") },
    filters.seStatus !== "ALL" && { key: "se", label: `SE: ${SE_STATUS[filters.seStatus]?.label ?? filters.seStatus}`, onRemove: () => view.setFilter("seStatus", "ALL") },
    filters.invoicing !== "ALL" && { key: "inv", label: filters.invoicing === "DONE" ? "Fully invoiced" : "Not fully invoiced", onRemove: () => view.setFilter("invoicing", "ALL") },
    filters.from && { key: "from", label: `From ${filters.from}`, onRemove: () => view.setFilter("from", "") },
    filters.to && { key: "to", label: `To ${filters.to}`, onRemove: () => view.setFilter("to", "") },
  ].filter(Boolean) as FilterChip[];
  const popoverCount = [filters.from, filters.to, filters.invoicing !== "ALL" ? "x" : "", filters.seStatus !== "ALL" ? "x" : ""].filter(Boolean).length;

  const th = "p-3 font-semibold";
  const head = (label: string, key: string, opts: { firstDir?: "asc" | "desc"; align?: "left" | "right" } = {}) => (
    <th scope="col" className={`${th} ${opts.align === "right" ? "text-right" : ""}`} aria-sort={ariaSortFor(view.sort, key)}>
      <SortHeader label={label} sortKey={key} sort={view.sort} onSort={view.toggleSort} firstDir={opts.firstDir} align={opts.align} />
    </th>
  );

  return (
    <div className="flex flex-col gap-5 pb-24">
      <div className="flex flex-col justify-between gap-2 md:flex-row md:items-center md:gap-4">
        <div>
          <h1 className="text-heading font-semibold flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 text-primary" />
            Work Completion Certificates
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Search, sort and track WCCs, and turn their lines into invoices.</p>
        </div>
        <ExcelLink path="/api/wccs" />
      </div>

      <CountTabs
        value={filters.type as "ALL" | TypeKey}
        onChange={(v) => view.setFilter("type", v)}
        tabs={[
          { value: "ALL", label: "All", count: typeCounts.ALL },
          { value: "NORMAL", label: "Normal", count: typeCounts.NORMAL },
          { value: "RIG_RATE", label: "Rig rate", count: typeCounts.RIG_RATE },
          { value: "CATERING", label: "Catering", count: typeCounts.CATERING },
        ]}
      />

      <div className="grid grid-cols-4 gap-2 rounded-2xl border bg-card p-3 md:flex md:flex-row md:flex-wrap md:gap-3 xl:flex-nowrap">
        <SearchBox className="order-1 col-span-3 min-w-0 md:order-none md:min-w-[220px] md:flex-1" value={view.search} onChange={view.setSearch} placeholder="Search WCC #, client, well, job, PO, vendor…" shortPlaceholder="Search WCCs" />

        <Select value={filters.client} onValueChange={(v) => view.setFilter("client", v)}>
          <SelectTrigger className="order-3 col-span-4 h-10 w-full rounded-xl md:w-[210px] md:order-none"><SelectValue placeholder="All clients" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All clients</SelectItem>
            {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name} ({c.code})</SelectItem>)}
          </SelectContent>
        </Select>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="order-2 col-span-1 h-10 gap-2 rounded-xl px-0 sm:px-4 md:order-none">
              <SlidersHorizontal className="h-4 w-4" /><span className="sr-only sm:not-sr-only">Filters</span>
              {popoverCount > 0 && <Badge className="h-5 min-w-5 rounded-full px-1 text-[10px]">{popoverCount}</Badge>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[min(310px,calc(100vw-2rem))] space-y-4">
            <div className="space-y-2">
              <Label className="text-xs">Created between</Label>
              <div className="flex items-center gap-2">
                <Input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => view.setFilter("from", e.target.value)} className="h-9 rounded-lg" />
                <span className="text-xs text-muted-foreground">to</span>
                <Input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => view.setFilter("to", e.target.value)} className="h-9 rounded-lg" />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">SE status</Label>
              <Select value={filters.seStatus} onValueChange={(v) => view.setFilter("seStatus", v)}>
                <SelectTrigger className="h-9 rounded-lg"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Any</SelectItem>
                  {Object.entries(SE_STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {hasLineData && (
              <div className="space-y-2">
                <Label className="text-xs">Invoicing</Label>
                <Select value={filters.invoicing} onValueChange={(v) => view.setFilter("invoicing", v)}>
                  <SelectTrigger className="h-9 rounded-lg"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Any</SelectItem>
                    <SelectItem value="OPEN">Not fully invoiced</SelectItem>
                    <SelectItem value="DONE">Fully invoiced</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex flex-col gap-2">
        <ActiveFilters chips={chips} search={view.search} onClearSearch={() => view.setSearch("")} onClearAll={view.clearAll} />
        <ResultSummary shown={sorted.length} total={rows.length} noun="WCC" loading={isLoading} />
      </div>

      <ul className="grid gap-3 md:grid-cols-2 lg:hidden">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <li key={i}><Skeleton className="h-40 w-full rounded-xl" /></li>)
        ) : pageInfo.pageRows.length === 0 ? (
          <li className="rounded-xl border bg-card">
            <EmptyState
              icon={<ClipboardCheck className="h-8 w-8" />}
              title={rows.length === 0 ? "No WCCs yet" : "No WCCs match your search"}
              hint={rows.length === 0 ? "Create one to get started." : "Try a different word, or clear the filters."}
              action={rows.length > 0 ? <Button variant="outline" size="sm" onClick={view.clearAll}>Clear search & filters</Button> : undefined}
            />
          </li>
        ) : (
          pageInfo.pageRows.map((r) => <WccCard key={r.wcc.id} row={r} terms={terms} onOpen={(id) => setLocation(`/wcc/${id}`)} onDelete={setToDelete} />)
        )}
        {!isLoading && filtered.length > 0 && (
          <li className="rounded-xl border bg-muted/30 p-3 text-xs">
            <span className="text-muted-foreground">{filtered.length.toLocaleString()} matching (all pages): </span>
            <span className="font-mono font-semibold">${fmtMoney(totals.usd)} · ₦{fmtMoney(totals.ngn)}</span>
          </li>
        )}
      </ul>

      <div className="hidden overflow-hidden rounded-2xl border bg-card lg:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-[11px] text-muted-foreground">
              <tr>
                {head("WCC #", "wcc")}
                {head("Client", "client")}
                {head("Type", "type")}
                {head("Well / Job", "well")}
                {head("USD", "usd", { firstDir: "desc", align: "right" })}
                {head("NGN", "ngn", { firstDir: "desc", align: "right" })}
                <th scope="col" className={th}>SE status</th>
                <th scope="col" className={th}>Invoicing</th>
                {head("Created", "created", { firstDir: "desc" })}
                <th scope="col" className="w-20 p-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody ref={flipBody} className="divide-y">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}><td colSpan={10} className="p-3"><Skeleton className="h-10 w-full" /></td></tr>
                ))
              ) : pageInfo.pageRows.length === 0 ? (
                <tr>
                  <td colSpan={10}>
                    <EmptyState
                      icon={<ClipboardCheck className="h-8 w-8" />}
                      title={rows.length === 0 ? "No WCCs yet" : "No WCCs match your search"}
                      hint={rows.length === 0 ? "Create one to get started." : "Try a different word, or clear the filters."}
                      action={rows.length > 0 ? <Button variant="outline" size="sm" onClick={view.clearAll}>Clear search & filters</Button> : undefined}
                    />
                  </td>
                </tr>
              ) : (
                pageInfo.pageRows.map((r) => <WccRow key={r.wcc.id} row={r} terms={terms} onOpen={(id) => setLocation(`/wcc/${id}`)} onDelete={setToDelete} />)
              )}
            </tbody>
            {!isLoading && filtered.length > 0 && (
              <tfoot className="border-t bg-muted/30 text-xs">
                <tr>
                  <td colSpan={4} className="p-3 text-muted-foreground">Total of {filtered.length.toLocaleString()} matching WCC{filtered.length === 1 ? "" : "s"} (all pages)</td>
                  <td className="p-3 text-right font-mono font-semibold">${fmtMoney(totals.usd)}</td>
                  <td className="p-3 text-right font-mono font-semibold">₦{fmtMoney(totals.ngn)}</td>
                  <td colSpan={4} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <ListPagination
        page={pageInfo.page} totalPages={pageInfo.totalPages} total={pageInfo.total} from={pageInfo.from} to={pageInfo.to}
        pageSize={view.pageSize} pageSizes={view.pageSizes} onPage={view.setPage} onPageSize={view.setPageSize}
      />

      <ConfirmDelete noun="WCC" label={toDelete ? wccLabel(toDelete.wcc) : null} pending={deleteWcc.isPending} onConfirm={confirmDelete} onCancel={() => setToDelete(null)} />
    </div>
  );
}