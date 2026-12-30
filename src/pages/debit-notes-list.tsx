import { ExcelLink } from "@/components/excel-link";
import { useFlip } from "@/lib/motion";
import { memo, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Banknote, Pencil, SlidersHorizontal, Trash2 } from "lucide-react";

import { useListDebitNotes, useListClients, useDeleteDebitNote, type DebitNote } from "@/api-client";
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
import { currencySymbol, fmtMoney, toNum } from "@/lib/invoice-utils";

const DEFAULT_FILTERS = { status: "ALL", client: "ALL", currency: "ALL", from: "", to: "", min: "", max: "" };
const DEFAULT_SORT = { key: "date", dir: "desc" } as const;

interface Row {
  note: DebitNote;
  clientName: string;
  amount: number;
  ts: number;       // the note's own date (what people mean by "date")
  createdTs: number;
  day: string;
  hay: string;
}

const COMPARATORS: Record<string, (a: Row, b: Row) => number> = {
  number: (a, b) => compareText(a.note.debitNoteNumber, b.note.debitNoteNumber),
  client: (a, b) => compareText(a.clientName, b.clientName),
  description: (a, b) => compareText(a.note.description, b.note.description),
  amount: (a, b) => a.amount - b.amount,
  date: (a, b) => a.ts - b.ts,
  status: (a, b) => Number(a.note.paid) - Number(b.note.paid),
};
// same date? most recently created first
const TIE_BREAK = (a: Row, b: Row) => b.createdTs - a.createdTs || b.note.id - a.note.id;

const NoteRow = memo(function NoteRow({
  row, terms, onOpen, onDelete,
}: { row: Row; terms: string[]; onOpen: (id: number) => void; onDelete: (row: Row) => void }) {
  const { note } = row;
  return (
    <tr
      data-flip-key={row.note.id}
      tabIndex={0}
      onClick={() => onOpen(note.id)}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen(note.id); }}
      className="group cursor-pointer transition-colors hover:bg-muted/40 focus:bg-muted/60 focus:outline-none focus:ring-1 focus:ring-ring"
    >
      <td className="p-3 font-semibold"><Highlight text={note.debitNoteNumber} terms={terms} /></td>
      <td className="p-3"><Highlight text={row.clientName || "—"} terms={terms} /></td>
      <td className="max-w-[300px] truncate p-3 text-muted-foreground" title={note.description}><Highlight text={note.description} terms={terms} /></td>
      <td className="p-3 text-right font-mono">{currencySymbol(note.currency)}{fmtMoney(row.amount)}<span className="ml-1.5 text-[10px] text-muted-foreground">{note.currency}</span></td>
      <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDay(note.date)}</td>
      <td className="p-3 text-center">
        <Badge variant={note.paid ? "default" : "secondary"}>{note.paid ? "Paid" : "Unpaid"}</Badge>
        {note.paid && note.paidDate && <div className="mt-0.5 text-[10px] text-muted-foreground">{formatDay(note.paidDate)}</div>}
      </td>
      <td className="p-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-end gap-0.5 transition-opacity focus-within:opacity-100 xl:opacity-0 xl:group-hover:opacity-100">
          <Button aria-label="Edit" asChild variant="ghost" size="icon" className="h-8 w-8" title="Edit">
            <Link href={`/debit-notes/${note.id}/edit`}><Pencil className="h-4 w-4" /></Link>
          </Button>
          <Button aria-label="Delete" variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive" title="Delete" onClick={() => onDelete(row)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </td>
    </tr>
  );
});

const NoteCard = memo(function NoteCard({
  row, terms, onOpen, onDelete,
}: { row: Row; terms: string[]; onOpen: (id: number) => void; onDelete: (row: Row) => void }) {
  const { note } = row;
  return (
    <li className="rounded-xl border bg-card p-4 shadow-xs">
      <button type="button" onClick={() => onOpen(note.id)} className="block w-full text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-all font-semibold"><Highlight text={note.debitNoteNumber} terms={terms} /></p>
            <p className="truncate text-sm text-muted-foreground"><Highlight text={row.clientName || "—"} terms={terms} /></p>
          </div>
          <Badge variant={note.paid ? "default" : "secondary"}>{note.paid ? "Paid" : "Unpaid"}</Badge>
        </div>
        <p className="mt-2 line-clamp-2 text-sm text-muted-foreground"><Highlight text={note.description} terms={terms} /></p>
        <div className="mt-3 flex items-end justify-between gap-3">
          <p className="font-mono text-lg font-semibold">{currencySymbol(note.currency)}{fmtMoney(row.amount)}<span className="ml-1.5 text-[10px] font-normal text-muted-foreground">{note.currency}</span></p>
          <p className="text-xs text-muted-foreground">{formatDay(note.date)}</p>
        </div>
      </button>
      <div className="mt-3 flex justify-end gap-1 border-t pt-2">
        <Button asChild variant="ghost" size="sm" className="gap-1.5"><Link href={`/debit-notes/${note.id}/edit`}><Pencil className="h-3.5 w-3.5" />Edit</Link></Button>
        <Button variant="ghost" size="sm" className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(row)}><Trash2 className="h-3.5 w-3.5" />Delete</Button>
      </div>
    </li>
  );
});

export default function DebitNoteList() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: notesData, isLoading, refetch } = useListDebitNotes();
  const { data: clientsData } = useListClients();
  const deleteNote = useDeleteDebitNote();

  const clients = useMemo(() => (Array.isArray(clientsData) ? clientsData : []), [clientsData]);

  const rows: Row[] = useMemo(() => {
    const byId = new Map(clients.map((c) => [c.id, c.name]));
    const list: DebitNote[] = Array.isArray(notesData) ? notesData : [];
    return list.map((n) => {
      const name = n.clientName || byId.get(n.clientId) || "";
      return {
        note: n,
        clientName: name,
        amount: toNum(n.amount),
        ts: toTime(n.date) || toTime(n.createdAt),
        createdTs: toTime(n.createdAt),
        day: dayOf(n.date) || dayOf(n.createdAt),
        hay: makeHaystack(n.debitNoteNumber, name, n.clientCode, n.description, n.currency, n.preparedBy, n.paid ? "paid" : "unpaid"),
      };
    });
  }, [notesData, clients]);

  const currencies = useMemo(() => [...new Set(rows.map((r) => r.note.currency))].sort(), [rows]);

  const view = useListView({ defaultSort: DEFAULT_SORT, defaultFilters: DEFAULT_FILTERS });
  const { filters, terms } = view;

  const baseFiltered = useMemo(() => {
    const min = filters.min !== "" ? Number(filters.min) : null;
    const max = filters.max !== "" ? Number(filters.max) : null;
    return rows.filter((r) => {
      if (filters.client !== "ALL" && String(r.note.clientId) !== filters.client) return false;
      if (filters.currency !== "ALL" && r.note.currency !== filters.currency) return false;
      if (min !== null && !Number.isNaN(min) && r.amount < min) return false;
      if (max !== null && !Number.isNaN(max) && r.amount > max) return false;
      if (!inDayRange(r.day, filters.from, filters.to)) return false;
      return terms.length === 0 || matchesTerms(r.hay, terms);
    });
  }, [rows, filters.client, filters.currency, filters.min, filters.max, filters.from, filters.to, terms]);

  const statusCounts = useMemo(() => {
    const paid = baseFiltered.filter((r) => r.note.paid).length;
    return { ALL: baseFiltered.length, PAID: paid, UNPAID: baseFiltered.length - paid };
  }, [baseFiltered]);

  const filtered = useMemo(
    () => baseFiltered.filter((r) => filters.status === "ALL" || (filters.status === "PAID" ? r.note.paid : !r.note.paid)),
    [baseFiltered, filters.status],
  );
  const sorted = useMemo(() => sortRows(filtered, view.sort, COMPARATORS, TIE_BREAK), [filtered, view.sort]);
  const pageInfo = view.paginateRows(sorted);
  const flipBody = useRef<HTMLTableSectionElement | null>(null);
  useFlip(flipBody, [pageInfo.pageRows.map((r) => r.note.id).join(",")]); // rows glide to their new place when the sort changes

  // Outstanding / settled money in what you're looking at, per currency (never mixes currencies)
  const money = useMemo(() => {
    const m = new Map<string, { paid: number; unpaid: number }>();
    for (const r of filtered) {
      const cur = m.get(r.note.currency) ?? { paid: 0, unpaid: 0 };
      if (r.note.paid) cur.paid += r.amount; else cur.unpaid += r.amount;
      m.set(r.note.currency, cur);
    }
    return [...m.entries()];
  }, [filtered]);

  const [toDelete, setToDelete] = useState<Row | null>(null);
  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await deleteNote.mutateAsync({ id: toDelete.note.id });
      await refetch();
      toast({ title: `${toDelete.note.debitNoteNumber} deleted` });
    } catch {
      toast({ title: "Could not delete debit note", variant: "destructive" });
    } finally {
      setToDelete(null);
    }
  };

  const clientLabel = clients.find((c) => String(c.id) === filters.client)?.name;
  const chips: FilterChip[] = [
    filters.status !== "ALL" && { key: "status", label: filters.status === "PAID" ? "Paid" : "Unpaid", onRemove: () => view.setFilter("status", "ALL") },
    filters.client !== "ALL" && { key: "client", label: `Client: ${clientLabel ?? filters.client}`, onRemove: () => view.setFilter("client", "ALL") },
    filters.currency !== "ALL" && { key: "cur", label: `Currency: ${filters.currency}`, onRemove: () => view.setFilter("currency", "ALL") },
    (filters.min || filters.max) && { key: "amt", label: `Amount ${filters.min || "0"} – ${filters.max || "∞"}`, onRemove: () => { view.setFilter("min", ""); view.setFilter("max", ""); } },
    (filters.from || filters.to) && { key: "date", label: `Date ${filters.from || "…"} → ${filters.to || "…"}`, onRemove: () => { view.setFilter("from", ""); view.setFilter("to", ""); } },
  ].filter(Boolean) as FilterChip[];
  const popoverCount = [filters.min || filters.max, filters.from || filters.to, filters.currency !== "ALL" ? "x" : ""].filter(Boolean).length;

  const th = "p-3 font-semibold";
  const head = (label: string, key: string, opts: { firstDir?: "asc" | "desc"; align?: "left" | "right" | "center" } = {}) => (
    <th scope="col" className={`${th} ${opts.align === "right" ? "text-right" : opts.align === "center" ? "text-center" : ""}`} aria-sort={ariaSortFor(view.sort, key)}>
      <SortHeader label={label} sortKey={key} sort={view.sort} onSort={view.toggleSort} firstDir={opts.firstDir} align={opts.align} />
    </th>
  );

  return (
    <div className="flex flex-col gap-5 pb-24">
      <div className="flex flex-col justify-between gap-2 md:flex-row md:items-center md:gap-4">
        <div>
          <h1 className="text-heading font-semibold flex items-center gap-2">
            <Banknote className="h-6 w-6 text-primary" />
            Debit Notes
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Search, sort and track payment status across all debit notes.</p>
        </div>
        <ExcelLink path="/api/debit-notes" />
      </div>

      <CountTabs
        value={filters.status as "ALL" | "UNPAID" | "PAID"}
        onChange={(v) => view.setFilter("status", v)}
        tabs={[
          { value: "ALL", label: "All", count: statusCounts.ALL },
          { value: "UNPAID", label: "Unpaid", count: statusCounts.UNPAID },
          { value: "PAID", label: "Paid", count: statusCounts.PAID },
        ]}
      />

      <div className="grid grid-cols-4 gap-2 rounded-2xl border bg-card p-3 md:flex md:flex-row md:flex-wrap md:gap-3 xl:flex-nowrap">
        <SearchBox className="order-1 col-span-3 min-w-0 md:order-none md:min-w-[220px] md:flex-1" value={view.search} onChange={view.setSearch} placeholder="Search debit note #, client, description…" shortPlaceholder="Search debit notes" />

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
              <Label className="text-xs">Currency</Label>
              <Select value={filters.currency} onValueChange={(v) => view.setFilter("currency", v)}>
                <SelectTrigger className="h-9 rounded-lg"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Any</SelectItem>
                  {currencies.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Amount range</Label>
              <div className="flex items-center gap-2">
                <Input type="number" placeholder="Min" value={filters.min} onChange={(e) => view.setFilter("min", e.target.value)} className="h-9 rounded-lg" />
                <span className="text-xs text-muted-foreground">to</span>
                <Input type="number" placeholder="Max" value={filters.max} onChange={(e) => view.setFilter("max", e.target.value)} className="h-9 rounded-lg" />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Dated between</Label>
              <div className="flex items-center gap-2">
                <Input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => view.setFilter("from", e.target.value)} className="h-9 rounded-lg" />
                <span className="text-xs text-muted-foreground">to</span>
                <Input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => view.setFilter("to", e.target.value)} className="h-9 rounded-lg" />
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex flex-col gap-2">
        <ActiveFilters chips={chips} search={view.search} onClearSearch={() => view.setSearch("")} onClearAll={view.clearAll} />
        <ResultSummary shown={sorted.length} total={rows.length} noun="debit note" loading={isLoading} />
      </div>

      {/* Phones: cards */}
      <ul className="grid gap-3 md:grid-cols-2 lg:hidden">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <li key={i}><Skeleton className="h-36 w-full rounded-xl" /></li>)
        ) : pageInfo.pageRows.length === 0 ? (
          <li className="rounded-xl border bg-card">
            <EmptyState
              icon={<Banknote className="h-8 w-8" />}
              title={rows.length === 0 ? "No debit notes yet" : "No debit notes match your search"}
              hint={rows.length === 0 ? "Create one to get started." : "Try a different word, or clear the filters."}
              action={rows.length > 0 ? <Button variant="outline" size="sm" onClick={view.clearAll}>Clear search & filters</Button> : undefined}
            />
          </li>
        ) : (
          pageInfo.pageRows.map((r) => <NoteCard key={r.note.id} row={r} terms={terms} onOpen={(id) => setLocation(`/debit-notes/${id}`)} onDelete={setToDelete} />)
        )}
      </ul>

      {/* Tablet and up: table */}
      <div className="hidden overflow-hidden rounded-2xl border bg-card lg:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-[11px] text-muted-foreground">
              <tr>
                {head("Debit Note #", "number")}
                {head("Client", "client")}
                {head("Description", "description")}
                {head("Amount", "amount", { firstDir: "desc", align: "right" })}
                {head("Date", "date", { firstDir: "desc" })}
                {head("Status", "status", { align: "center" })}
                <th scope="col" className="w-24 p-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody ref={flipBody} className="divide-y">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={7} className="p-3"><Skeleton className="h-10 w-full" /></td></tr>)
              ) : pageInfo.pageRows.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={<Banknote className="h-8 w-8" />}
                      title={rows.length === 0 ? "No debit notes yet" : "No debit notes match your search"}
                      hint={rows.length === 0 ? "Create one to get started." : "Try a different word, or clear the filters."}
                      action={rows.length > 0 ? <Button variant="outline" size="sm" onClick={view.clearAll}>Clear search & filters</Button> : undefined}
                    />
                  </td>
                </tr>
              ) : (
                pageInfo.pageRows.map((r) => <NoteRow key={r.note.id} row={r} terms={terms} onOpen={(id) => setLocation(`/debit-notes/${id}`)} onDelete={setToDelete} />)
              )}
            </tbody>
          </table>
        </div>

        {!isLoading && money.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t bg-muted/30 px-4 py-3 text-xs">
            <span className="text-muted-foreground">Matching notes (all pages):</span>
            {money.map(([cur, v]) => (
              <span key={cur} className="font-mono">
                <b>{cur}</b> · unpaid <span className="font-semibold text-destructive">{currencySymbol(cur)}{fmtMoney(v.unpaid)}</span> · paid <span className="font-semibold">{currencySymbol(cur)}{fmtMoney(v.paid)}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      <ListPagination
        page={pageInfo.page} totalPages={pageInfo.totalPages} total={pageInfo.total} from={pageInfo.from} to={pageInfo.to}
        pageSize={view.pageSize} pageSizes={view.pageSizes} onPage={view.setPage} onPageSize={view.setPageSize}
      />

      <ConfirmDelete noun="debit note" label={toDelete?.note.debitNoteNumber ?? null} pending={deleteNote.isPending} onConfirm={confirmDelete} onCancel={() => setToDelete(null)} />
    </div>
  );
}