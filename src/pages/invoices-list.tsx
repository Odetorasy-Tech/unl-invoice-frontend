import { memo, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowUpRight, CircleDollarSign, Copy as CopyIcon, FileText, MapPin, Plus, ReceiptText, SlidersHorizontal, Trash2, Upload } from "lucide-react";

import {
  useListInvoices, useListLocationInvoices, useListDebitNotes, useGetInvoiceSummary, useListClients,
  useDeleteInvoice, useDeleteLocationInvoice, useDeleteDebitNote,
  type Invoice, type DebitNote,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { BulkInvoiceDialog } from "@/components/bulk-invoice-dialog";
import { useHasRole } from "@/api-client";

import { useListView } from "@/hooks/use-list-view";
import { ActiveFilters, CountTabs, EmptyState, Highlight, ListPagination, ResultSummary, SearchBox, SortHeader, ariaSortFor, type FilterChip } from "@/components/list/ListParts";
import { ConfirmDelete } from "@/components/list/ConfirmDelete";
import { compareText, dayOf, formatDay, inDayRange, makeHaystack, matchesTerms, sortRows, sumByCurrency, toTime } from "@/lib/list-utils";
import { currencySymbol, fmtMoney, toNum } from "@/lib/invoice-utils";

type DocumentKind = "NORMAL" | "LOCATION" | "REIMBURSABLE" | "DEBIT_NOTE";

interface InvoiceDocument {
  id: number;
  kind: DocumentKind;
  number: string;
  clientId?: number;
  clientName?: string;
  clientCode?: string;
  period?: string;
  currency: string;
  total: number;
  /** The document's OWN date (invoice date / debit-note date) — this is what the list sorts & filters by. */
  date: string;
  createdAt: string;
  paid: boolean;
  sentDate?: string | null;
  rejectedDate?: string | null;
  resubmittedDate?: string | null;
  status?: string;
  href: string;
}

interface Row {
  doc: InvoiceDocument;
  ts: number;
  createdTs: number;
  day: string;
  trackingTs: number;
  hay: string;
}

const KIND_LABEL: Record<DocumentKind, string> = {
  NORMAL: "Normal", LOCATION: "Location", REIMBURSABLE: "Reimbursable", DEBIT_NOTE: "Debit note",
};

const STATUS_OPTIONS = [
  { value: "ALL", label: "Any status" },
  { value: "UNPAID", label: "Unpaid" },
  { value: "PAID", label: "Paid" },
  { value: "NOT_SENT", label: "Not sent yet" },
  { value: "SENT", label: "Sent" },
  { value: "REJECTED", label: "Rejected" },
] as const;

// MUST be module-level (stable identity) — useListView depends on them.
const DEFAULT_FILTERS = { kind: "ALL", client: "ALL", status: "ALL", from: "", to: "", min: "", max: "" };
const DEFAULT_SORT = { key: "date", dir: "desc" } as const;

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function isReimbursableInvoice(invoice: Invoice) {
  const c = invoice as Invoice & Record<string, unknown>;
  return c.isReimbursable === true || c.reimbursable === true || c.kind === "REIMBURSABLE" || c.type === "REIMBURSABLE";
}

function matchesStatus(d: InvoiceDocument, status: string) {
  switch (status) {
    case "PAID": return d.paid;
    case "UNPAID": return !d.paid;
    case "NOT_SENT": return !d.paid && !d.sentDate;
    case "SENT": return !!d.sentDate;
    case "REJECTED": return !!d.rejectedDate;
    default: return true;
  }
}

const COMPARATORS: Record<string, (a: Row, b: Row) => number> = {
  document: (a, b) => compareText(a.doc.number, b.doc.number),
  client: (a, b) => compareText(a.doc.clientName || a.doc.clientCode, b.doc.clientName || b.doc.clientCode),
  type: (a, b) => compareText(KIND_LABEL[a.doc.kind], KIND_LABEL[b.doc.kind]),
  date: (a, b) => a.ts - b.ts,
  tracking: (a, b) => a.trackingTs - b.trackingTs,
  amount: (a, b) => a.doc.total - b.doc.total,
};
// same date? the one created last comes first
const TIE_BREAK = (a: Row, b: Row) => b.createdTs - a.createdTs || b.doc.id - a.doc.id;

const GRID = "lg:grid-cols-[minmax(250px,1.7fr)_1fr_.8fr_.8fr_.9fr] 2xl:grid-cols-[minmax(250px,1.5fr)_1.1fr_.8fr_.8fr_1.1fr_.9fr]";

const DocRow = memo(function DocRow({
  row, terms, onOpen, onCopy, onDelete,
}: { row: Row; terms: string[]; onOpen: (href: string) => void; onCopy: (id: number) => void; onDelete: (d: InvoiceDocument) => void }) {
  const d = row.doc;
  const canCopy = d.kind === "NORMAL" || d.kind === "REIMBURSABLE";
  return (
    <div
      tabIndex={0}
      onClick={() => onOpen(d.href)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return; // ignore keys pressed on inner buttons
        if (e.key === "Enter") onOpen(d.href);
        else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onDelete(d); }
      }}
      className={`group grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-4 transition-colors hover:bg-muted/40 focus:bg-muted/60 focus:outline-none focus:ring-1 focus:ring-ring lg:gap-4 lg:px-5 ${GRID}`}
    >
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <div className="flex items-center gap-2">
          {d.kind === "LOCATION" ? <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
            : d.kind === "DEBIT_NOTE" ? <ReceiptText className="h-4 w-4 shrink-0 text-muted-foreground" />
            : <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <span className="truncate font-semibold"><Highlight text={d.number} terms={terms} /></span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-opacity lg:hidden [@media(hover:hover)]:xl:opacity-0 [@media(hover:hover)]:xl:group-hover:opacity-100" />
          <div className="ml-auto flex items-center transition-opacity focus-within:opacity-100 [@media(hover:hover)]:xl:opacity-0 [@media(hover:hover)]:xl:group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
            {canCopy && (
              <button type="button" title="Copy this invoice" aria-label={`Copy invoice ${d.number}`} onClick={() => onCopy(d.id)}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                <CopyIcon className="h-3.5 w-3.5" />
              </button>
            )}
            <button type="button" title="Delete" aria-label={`Delete ${d.number}`} onClick={() => onDelete(d)}
              className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="mt-1 pl-6 text-xs text-muted-foreground lg:hidden">
          {d.clientName || d.clientCode || "No client"}{d.period ? ` · ${d.period}` : ""} · {formatDay(d.date)}
        </div>
      </div>

      <div className="hidden min-w-0 lg:block">
        <p className="truncate text-sm"><Highlight text={d.clientName || d.clientCode || "—"} terms={terms} /></p>
        {d.period && <p className="truncate text-xs text-muted-foreground"><Highlight text={d.period} terms={terms} /></p>}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Badge variant="secondary" className="font-medium">{KIND_LABEL[d.kind]}</Badge>
        <Badge variant={d.paid ? "default" : "outline"} className={d.paid ? "" : "text-destructive"}>{d.paid ? "Paid" : "Unpaid"}</Badge>
      </div>

      <div className="hidden text-sm text-muted-foreground lg:block">{formatDay(d.date)}</div>

      <div className="hidden flex-col gap-0.5 text-[11px] 2xl:flex">
        {d.sentDate && <div className="flex items-center gap-1.5 text-blue-600/80 dark:text-blue-400"><span className="w-[42px] font-medium">Sent:</span><span>{formatDay(d.sentDate)}</span></div>}
        {d.rejectedDate && <div className="flex items-center gap-1.5 text-destructive"><span className="w-[42px] font-medium">Rej:</span><span>{formatDay(d.rejectedDate)}</span></div>}
        {d.resubmittedDate && <div className="flex items-center gap-1.5 text-amber-600/80 dark:text-amber-500"><span className="w-[42px] font-medium">Resub:</span><span>{formatDay(d.resubmittedDate)}</span></div>}
        {!d.sentDate && !d.rejectedDate && !d.resubmittedDate && <span className="text-muted-foreground">—</span>}
      </div>

      <div className="text-right">
        <p className="whitespace-nowrap font-semibold">{currencySymbol(d.currency)}{fmtMoney(d.total)}</p>
        <p className="text-[10px] uppercase text-muted-foreground">{d.currency}</p>
      </div>
    </div>
  );
});

export default function Invoices() {
  const [bulkOpen, setBulkOpen] = useState(false);
  const canPrepare = useHasRole("PREPARER");
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const { data: invoicesResponse, isLoading: loadingInvoices, refetch: refetchInvoices } = useListInvoices();
  const { data: locationResponse, isLoading: loadingLocations, refetch: refetchLocations } = useListLocationInvoices();
  const { data: debitNotesResponse, isLoading: loadingDebitNotes, refetch: refetchDebitNotes } = useListDebitNotes();
  const { data: summary } = useGetInvoiceSummary();
  const { data: clientsResponse } = useListClients();

  const deleteInvoice = useDeleteInvoice();
  const deleteLocationInvoice = useDeleteLocationInvoice();
  const deleteDebitNote = useDeleteDebitNote();

  const clients = useMemo(() => (Array.isArray(clientsResponse) ? clientsResponse : []), [clientsResponse]);

  const rows: Row[] = useMemo(() => {
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const invoices = Array.isArray(invoicesResponse) ? invoicesResponse : [];
    const locations = Array.isArray(locationResponse) ? locationResponse : [];
    const notes = Array.isArray(debitNotesResponse) ? debitNotesResponse : [];

    const docs: InvoiceDocument[] = [
      ...invoices.map((invoice): InvoiceDocument => {
        const x = invoice as any;
        return {
          id: invoice.id,
          kind: isReimbursableInvoice(invoice) ? "REIMBURSABLE" : "NORMAL",
          number: invoice.invoiceNumber,
          clientId: invoice.clientId,
          clientCode: clientById.get(invoice.clientId)?.code,
          clientName: clientById.get(invoice.clientId)?.name,
          period: invoice.period,
          currency: invoice.currency,
          total: toNum(invoice.total),
          date: x.invoiceDate || invoice.createdAt,
          createdAt: invoice.createdAt,
          paid: x.paid === true,
          sentDate: x.sentDate, rejectedDate: x.rejectedDate, resubmittedDate: x.resubmittedDate,
          status: x.status as string | undefined,
          href: `/invoices/${invoice.id}`,
        };
      }),
      ...locations.map((invoice): InvoiceDocument => {
        const x = invoice as any;
        return {
          id: invoice.id,
          kind: "LOCATION",
          number: invoice.invoiceNumber,
          clientId: invoice.clientId,
          clientName: invoice.clientName,
          clientCode: clientById.get(invoice.clientId)?.code,
          period: invoice.period,
          currency: invoice.currency,
          total: toNum(invoice.total),
          date: x.invoiceDate || invoice.createdAt,
          createdAt: invoice.createdAt,
          paid: x.paid === true,
          sentDate: x.sentDate, rejectedDate: x.rejectedDate, resubmittedDate: x.resubmittedDate,
          status: x.status as string | undefined,
          href: `/location-invoices/${invoice.id}`,
        };
      }),
      ...notes.map((note): InvoiceDocument => {
        const x = note as DebitNote & Record<string, unknown>;
        const client = clientById.get(x.clientId as number);
        return {
          id: note.id,
          kind: "DEBIT_NOTE",
          number: text(x.debitNoteNumber) || text(x.noteNumber) || text(x.number) || `DN-${note.id}`,
          clientId: x.clientId as number | undefined,
          clientName: text(x.clientName) || client?.name,
          clientCode: text(x.clientCode) || client?.code,
          period: text(x.period) || undefined,
          currency: text(x.currency) || "NGN",
          total: toNum(x.total ?? x.amount ?? x.totalAmount),
          date: text(x.date) || text(x.createdAt),
          createdAt: text(x.createdAt) || text(x.date),
          paid: x.paid === true,
          sentDate: x.sentDate as string | undefined,
          rejectedDate: x.rejectedDate as string | undefined,
          resubmittedDate: x.resubmittedDate as string | undefined,
          status: text(x.status) || undefined,
          // App.tsx registers /debit-notes/:id (the old "/debit-note/:id" link 404'd)
          href: `/debit-notes/${note.id}`,
        };
      }),
    ];

    return docs.map((doc) => ({
      doc,
      ts: toTime(doc.date) || toTime(doc.createdAt),
      createdTs: toTime(doc.createdAt),
      day: dayOf(doc.date) || dayOf(doc.createdAt),
      trackingTs: Math.max(toTime(doc.sentDate), toTime(doc.rejectedDate), toTime(doc.resubmittedDate)),
      hay: makeHaystack(doc.number, doc.clientName, doc.clientCode, doc.period, doc.status, doc.currency, KIND_LABEL[doc.kind], doc.paid ? "paid" : "unpaid"),
    }));
  }, [invoicesResponse, locationResponse, debitNotesResponse, clients]);

  const loading = loadingInvoices || loadingLocations || loadingDebitNotes;

  const view = useListView({ defaultSort: DEFAULT_SORT, defaultFilters: DEFAULT_FILTERS, defaultPageSize: 25 });
  const { filters, terms } = view;

  // everything except the kind tab, so the tab counts respond to search/other filters
  const baseFiltered = useMemo(() => {
    const min = filters.min !== "" ? Number(filters.min) : null;
    const max = filters.max !== "" ? Number(filters.max) : null;
    return rows.filter((r) => {
      const d = r.doc;
      if (filters.client !== "ALL" && d.clientId !== undefined && String(d.clientId) !== filters.client) return false;
      if (!matchesStatus(d, filters.status)) return false;
      if (min !== null && !Number.isNaN(min) && d.total < min) return false;
      if (max !== null && !Number.isNaN(max) && d.total > max) return false;
      if (!inDayRange(r.day, filters.from, filters.to)) return false;
      return terms.length === 0 || matchesTerms(r.hay, terms);
    });
  }, [rows, filters.client, filters.status, filters.min, filters.max, filters.from, filters.to, terms]);

  const kindCounts = useMemo(() => {
    const c: Record<string, number> = { ALL: baseFiltered.length, NORMAL: 0, LOCATION: 0, REIMBURSABLE: 0, DEBIT_NOTE: 0 };
    for (const r of baseFiltered) c[r.doc.kind]++;
    return c;
  }, [baseFiltered]);

  const filtered = useMemo(
    () => (filters.kind === "ALL" ? baseFiltered : baseFiltered.filter((r) => r.doc.kind === filters.kind)),
    [baseFiltered, filters.kind],
  );
  const sorted = useMemo(() => sortRows(filtered, view.sort, COMPARATORS, TIE_BREAK), [filtered, view.sort]);
  const pageInfo = view.paginateRows(sorted);

  const totalsByCurrency = useMemo(() => sumByCurrency(filtered, (r) => r.doc.currency, (r) => r.doc.total), [filtered]);

  const overallCounts = useMemo(() => ({
    all: rows.length,
    normal: rows.filter((r) => r.doc.kind === "NORMAL").length,
    location: rows.filter((r) => r.doc.kind === "LOCATION").length,
  }), [rows]);

  // ── delete ──
  const [toDelete, setToDelete] = useState<InvoiceDocument | null>(null);
  const deleting = deleteInvoice.isPending || deleteLocationInvoice.isPending || deleteDebitNote.isPending;
  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      if (toDelete.kind === "NORMAL" || toDelete.kind === "REIMBURSABLE") { await deleteInvoice.mutateAsync({ id: toDelete.id }); await refetchInvoices(); }
      else if (toDelete.kind === "LOCATION") { await deleteLocationInvoice.mutateAsync({ id: toDelete.id }); await refetchLocations(); }
      else { await deleteDebitNote.mutateAsync({ id: toDelete.id }); await refetchDebitNotes(); }
      toast({ title: `${toDelete.number} deleted` });
    } catch (error) {
      console.error("Failed to delete document", error);
      toast({ title: "Could not delete document", variant: "destructive" });
    } finally {
      setToDelete(null);
    }
  };

  // ── chips ──
  const clientLabel = clients.find((c) => String(c.id) === filters.client)?.name;
  const statusLabel = STATUS_OPTIONS.find((s) => s.value === filters.status)?.label;
  const chips: FilterChip[] = [
    filters.kind !== "ALL" && { key: "kind", label: `Type: ${KIND_LABEL[filters.kind as DocumentKind] ?? filters.kind}`, onRemove: () => view.setFilter("kind", "ALL") },
    filters.client !== "ALL" && { key: "client", label: `Client: ${clientLabel ?? filters.client}`, onRemove: () => view.setFilter("client", "ALL") },
    filters.status !== "ALL" && { key: "status", label: `Status: ${statusLabel}`, onRemove: () => view.setFilter("status", "ALL") },
    (filters.min || filters.max) && { key: "amt", label: `Amount ${filters.min || "0"} – ${filters.max || "∞"}`, onRemove: () => { view.setFilter("min", ""); view.setFilter("max", ""); } },
    (filters.from || filters.to) && { key: "date", label: `Dated ${filters.from || "…"} → ${filters.to || "…"}`, onRemove: () => { view.setFilter("from", ""); view.setFilter("to", ""); } },
  ].filter(Boolean) as FilterChip[];
  const popoverCount = [filters.min || filters.max, filters.from || filters.to].filter(Boolean).length;

  const headCls = "text-[11px] font-semibold text-muted-foreground";

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-col gap-2 md:gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><FileText className="h-4 w-4" />Financial documents</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Invoices</h1>
          <p className="mt-1 hidden text-sm text-muted-foreground sm:block">Invoices, location invoices, reimbursables and debit notes in one register — newest first.</p>
        </div>
        <div className="hidden gap-2 md:flex">
          {canPrepare && (
            <Button variant="outline" className="gap-2 rounded-xl" onClick={() => setBulkOpen(true)}><Upload className="h-4 w-4" />Bulk create</Button>
          )}
          <Button asChild className="gap-2 rounded-xl"><Link href="/invoices/new"><Plus className="h-4 w-4" />Create invoice</Link></Button>
        </div>
        <BulkInvoiceDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="min-w-0 rounded-2xl border bg-card p-3 sm:p-4">
          <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted-foreground">Documents</span><FileText className="h-4 w-4 text-muted-foreground" /></div>
          <p className="mt-2 text-xl font-bold sm:text-2xl">{overallCounts.all}</p>
          <p className="text-xs text-muted-foreground">{overallCounts.normal} normal · {overallCounts.location} location</p>
        </div>
        <div className="min-w-0 rounded-2xl border bg-card p-3 sm:p-4">
          <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted-foreground">Total value</span><CircleDollarSign className="h-4 w-4 text-muted-foreground" /></div>
          <p className="mt-2 break-words text-base font-bold tabular-nums sm:text-xl 2xl:text-2xl">{currencySymbol("NGN")}{fmtMoney(summary?.totalAmountNGN)}</p>
          <p className="text-xs text-muted-foreground">Invoice summary · NGN</p>
        </div>
        <div className="min-w-0 rounded-2xl border bg-card p-3 sm:p-4">
          <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted-foreground">Paid</span><Badge variant="secondary">{summary?.totalPaid ?? 0}</Badge></div>
          <p className="mt-2 text-xl font-bold sm:text-2xl">{summary?.totalPaid ?? 0}</p>
          <p className="text-xs text-muted-foreground">Across invoice records</p>
        </div>
        <div className="min-w-0 rounded-2xl border bg-card p-3 sm:p-4">
          <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted-foreground">Unpaid</span><Badge variant="destructive">{summary?.totalUnpaid ?? 0}</Badge></div>
          <p className="mt-2 text-xl font-bold sm:text-2xl">{summary?.totalUnpaid ?? 0}</p>
          <p className="text-xs text-muted-foreground">Needs attention</p>
        </div>
      </div>

      <CountTabs
        value={filters.kind as "ALL" | DocumentKind}
        onChange={(v) => view.setFilter("kind", v)}
        tabs={[
          { value: "ALL", label: "All", count: kindCounts.ALL },
          { value: "NORMAL", label: "Normal", count: kindCounts.NORMAL },
          { value: "LOCATION", label: "Location", count: kindCounts.LOCATION },
          { value: "REIMBURSABLE", label: "Reimbursable", count: kindCounts.REIMBURSABLE },
          { value: "DEBIT_NOTE", label: "Debit notes", count: kindCounts.DEBIT_NOTE },
        ]}
      />

      {/* Search + filters */}
      <div className="grid grid-cols-4 gap-2 rounded-2xl border bg-card p-3 md:flex md:flex-row md:flex-wrap md:gap-3 xl:flex-nowrap">
        <SearchBox className="order-1 col-span-3 min-w-0 md:order-none md:min-w-[220px] md:flex-1" value={view.search} onChange={view.setSearch} placeholder="Search number, client, period, status…" shortPlaceholder="Search documents" />

        <Select value={filters.client} onValueChange={(v) => view.setFilter("client", v)}>
          <SelectTrigger className="order-3 col-span-2 h-10 w-full rounded-xl md:w-[210px] md:order-none"><SelectValue placeholder="All clients" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All clients</SelectItem>
            {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name} ({c.code})</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={filters.status} onValueChange={(v) => view.setFilter("status", v)}>
          <SelectTrigger className="order-4 col-span-2 h-10 w-full rounded-xl md:w-[150px] md:order-none"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS_OPTIONS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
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
              <Label className="text-xs">Value range</Label>
              <div className="flex items-center gap-2">
                <Input type="number" placeholder="Min" value={filters.min} onChange={(e) => view.setFilter("min", e.target.value)} className="h-9 rounded-lg" />
                <span className="text-xs text-muted-foreground">to</span>
                <Input type="number" placeholder="Max" value={filters.max} onChange={(e) => view.setFilter("max", e.target.value)} className="h-9 rounded-lg" />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Document date between</Label>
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
        <ResultSummary shown={sorted.length} total={rows.length} noun="document" loading={loading && rows.length === 0} />
      </div>

      {/* Register */}
      <div className="overflow-hidden rounded-2xl border bg-card">
        <div className={`hidden gap-4 border-b bg-muted/30 px-5 py-3 lg:grid ${GRID}`}>
          <span className={headCls} aria-sort={ariaSortFor(view.sort, "document")}><SortHeader label="Document" sortKey="document" sort={view.sort} onSort={view.toggleSort} /></span>
          <span className={headCls} aria-sort={ariaSortFor(view.sort, "client")}><SortHeader label="Client" sortKey="client" sort={view.sort} onSort={view.toggleSort} /></span>
          <span className={headCls} aria-sort={ariaSortFor(view.sort, "type")}><SortHeader label="Type" sortKey="type" sort={view.sort} onSort={view.toggleSort} /></span>
          <span className={headCls} aria-sort={ariaSortFor(view.sort, "date")}><SortHeader label="Date" sortKey="date" sort={view.sort} onSort={view.toggleSort} firstDir="desc" /></span>
          <span className={`${headCls} hidden 2xl:block`} aria-sort={ariaSortFor(view.sort, "tracking")}><SortHeader label="Tracking" sortKey="tracking" sort={view.sort} onSort={view.toggleSort} firstDir="desc" /></span>
          <span className={`${headCls} text-right`} aria-sort={ariaSortFor(view.sort, "amount")}><SortHeader label="Amount" sortKey="amount" sort={view.sort} onSort={view.toggleSort} firstDir="desc" align="right" /></span>
        </div>

        {loading && rows.length === 0 ? (
          <div className="divide-y">{[1, 2, 3, 4, 5].map((n) => <div key={n} className="h-20 animate-pulse bg-muted/20" />)}</div>
        ) : pageInfo.pageRows.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-8 w-8" />}
            title={rows.length === 0 ? "No documents yet" : "No documents found"}
            hint={rows.length === 0 ? "Create your first invoice to get started." : "Try a different word, or clear the filters."}
            action={rows.length > 0 ? <Button variant="outline" size="sm" onClick={view.clearAll}>Clear search & filters</Button> : undefined}
          />
        ) : (
          <div className="divide-y">
            {pageInfo.pageRows.map((r) => (
              <DocRow key={`${r.doc.kind}-${r.doc.id}`} row={r} terms={terms} onOpen={setLocation} onCopy={(id) => setLocation(`/invoices/${id}/copy`)} onDelete={setToDelete} />
            ))}
          </div>
        )}

        {totalsByCurrency.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t bg-muted/30 px-5 py-3 text-xs">
            <span className="text-muted-foreground">Matching documents (all pages):</span>
            {totalsByCurrency.map(([cur, sum]) => (
              <span key={cur} className="font-mono font-semibold">{currencySymbol(cur)}{fmtMoney(sum)} <span className="font-normal text-muted-foreground">{cur}</span></span>
            ))}
          </div>
        )}
      </div>

      <ListPagination
        page={pageInfo.page} totalPages={pageInfo.totalPages} total={pageInfo.total} from={pageInfo.from} to={pageInfo.to}
        pageSize={view.pageSize} pageSizes={view.pageSizes} onPage={view.setPage} onPageSize={view.setPageSize}
      />

      <ConfirmDelete noun="document" label={toDelete?.number ?? null} pending={deleting} onConfirm={confirmDelete} onCancel={() => setToDelete(null)} />
    </div>
  );
}