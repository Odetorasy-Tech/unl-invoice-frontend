// All invoices: normal and location invoices, pro formas and debit notes in one list.
// The API filters, sorts, counts and totals; only the page on screen is loaded (/api/documents).
import { useFlip } from "@/lib/motion";
import { ExcelLink } from "@/components/excel-link";
import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Copy as CopyIcon, FileText, MapPin, MoreHorizontal, Plus, ReceiptText, SlidersHorizontal, Trash2, Upload, XCircle } from "lucide-react";
import {
  customFetch,
  refreshAfterChange,
  useDeleteDebitNote,
  useDeleteInvoice,
  useDeleteLocationInvoice,
  useListClients,
} from "@/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { BulkInvoiceDialog } from "@/components/bulk-invoice-dialog";
import { ConfirmDelete } from "@/components/list/ConfirmDelete";
import { RejectDialog, type RejectKind, type RejectTarget, rejectActionLabel } from "@/components/reject-dialog";
import { ActiveFilters, EmptyState, Highlight, ListPagination, SearchBox, SortHeader, type FilterChip } from "@/components/list/ListParts";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useListView } from "@/hooks/use-list-view";
import { formatDay } from "@/lib/list-utils";
import { cn } from "@/lib/utils";
import { STAGE_STYLE } from "@/lib/stages";

type Kind = "INVOICE" | "LOCATION" | "PROFORMA" | "DEBIT_NOTE";
type DocRow = {
  kind: Kind;
  id: number;
  number: string;
  clientCode: string;
  clientName: string;
  sub: string;
  date: string;
  dueDate: string | null;
  rejectedDate: string | null;
  resubmittedDate: string | null;
  currency: string;
  total: number;
  paid: boolean;
  stage: keyof typeof STAGE_STYLE;
  href: string;
};
type Page = {
  rows: DocRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<Kind | "ALL", number>;
  totals: Record<string, { amount: number; count: number }>;
};

const KINDS: { value: "ALL" | Kind; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "INVOICE", label: "Invoices" },
  { value: "LOCATION", label: "Location" },
  { value: "PROFORMA", label: "Pro forma" },
  { value: "DEBIT_NOTE", label: "Debit notes" },
];
const KIND_LABEL: Record<Kind, string> = { INVOICE: "Invoice", LOCATION: "Location invoice", PROFORMA: "Pro forma", DEBIT_NOTE: "Debit note" };
const STATUSES = [
  { value: "ALL", label: "Any status" },
  { value: "UNPAID", label: "Unpaid" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "NOT_SENT", label: "Not sent yet" },
  { value: "SENT", label: "Sent" },
  { value: "REJECTED", label: "Rejected" },
  { value: "CHECK_SAP", label: "Check SAP" },
  { value: "PAID", label: "Paid" },
];
// module-level (stable identity): useListView depends on them
const DEFAULT_FILTERS = { kind: "ALL", client: "ALL", status: "ALL", from: "", to: "", min: "", max: "" };
const DEFAULT_SORT = { key: "date", dir: "desc" } as const;
const SYMBOL: Record<string, string> = { NGN: "₦", USD: "$" };
const money = (cur: string, n: number) =>
  `${SYMBOL[cur] ?? `${cur} `}${n.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

function KindIcon({ kind }: { kind: Kind }) {
  const Icon = kind === "LOCATION" ? MapPin : kind === "DEBIT_NOTE" ? ReceiptText : FileText;
  return <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />;
}

export default function Invoices() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const view = useListView({ defaultSort: DEFAULT_SORT, defaultFilters: DEFAULT_FILTERS, defaultPageSize: 25 });
  const { filters, terms } = view;
  const q = useDebounced(view.search);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [toDelete, setToDelete] = useState<DocRow | null>(null);
  const [toReject, setToReject] = useState<RejectTarget | null>(null);

  const { data: clientsResponse } = useListClients();
  const clients = useMemo(() => (Array.isArray(clientsResponse) ? clientsResponse : []), [clientsResponse]);

  const params = new URLSearchParams({
    kind: filters.kind,
    status: filters.status,
    page: String(view.page),
    pageSize: String(view.pageSize),
    sort: `${view.sort.dir === "desc" ? "-" : ""}${view.sort.key}`,
  });
  if (q.trim()) params.set("q", q.trim());
  if (filters.client !== "ALL") params.set("clientId", filters.client);
  for (const k of ["from", "to", "min", "max"] as const) if (filters[k]) params.set(k, filters[k]);
  const query = params.toString();
  // rows rise in again for a new search or filter; a new sort only moves them (animated sorting)
  const revealKey = (() => {
    const p = new URLSearchParams(params);
    p.delete("sort");
    return p.toString();
  })();

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["documents", query],
    queryFn: () => customFetch<Page>(`/api/documents?${query}`),
    placeholderData: keepPreviousData,
  });
  const flipBody = useRef<HTMLTableSectionElement | null>(null);
  useFlip(flipBody, [(data?.rows ?? []).map((r) => `${r.kind}-${r.id}`).join(",")]); // animated sorting

  const deleteInvoice = useDeleteInvoice();
  const deleteLocation = useDeleteLocationInvoice();
  const deleteDebitNote = useDeleteDebitNote();
  const deleting = deleteInvoice.isPending || deleteLocation.isPending || deleteDebitNote.isPending;
  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      if (toDelete.kind === "LOCATION") await deleteLocation.mutateAsync({ id: toDelete.id });
      else if (toDelete.kind === "DEBIT_NOTE") await deleteDebitNote.mutateAsync({ id: toDelete.id });
      else await deleteInvoice.mutateAsync({ id: toDelete.id });
      toast({ title: `${toDelete.number} deleted` });
      await refreshAfterChange(qc);
    } catch (err) {
      toast({ title: "Could not delete", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setToDelete(null);
    }
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const from = data && data.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const to = data ? Math.min(data.total, data.page * data.pageSize) : 0;
  const clientName = (id: string) => clients.find((c) => String(c.id) === id)?.code ?? id;

  const chips: FilterChip[] = [
    filters.client !== "ALL" && { key: "client", label: `Client: ${clientName(filters.client)}`, onRemove: () => view.setFilter("client", "ALL") },
    filters.status !== "ALL" && { key: "status", label: STATUSES.find((s) => s.value === filters.status)?.label ?? filters.status, onRemove: () => view.setFilter("status", "ALL") },
    (filters.from || filters.to) && { key: "date", label: `Dated ${filters.from || "…"} to ${filters.to || "…"}`, onRemove: () => { view.setFilter("from", ""); view.setFilter("to", ""); } },
    (filters.min || filters.max) && { key: "amount", label: `Total ${filters.min || "0"} to ${filters.max || "any"}`, onRemove: () => { view.setFilter("min", ""); view.setFilter("max", ""); } },
  ].filter(Boolean) as FilterChip[];
  const moreCount = [filters.from || filters.to, filters.min || filters.max].filter(Boolean).length;

  return (
    <div className="flex flex-col gap-5">
      <BulkInvoiceDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-heading font-semibold">
            All <span className="font-accent text-primary">invoices</span>
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Invoices, location invoices, pro formas and debit notes in one list.</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <ExcelLink className="h-11 gap-2" path={`/api/documents?${(() => { const x = new URLSearchParams(params); x.set("page", "1"); x.set("pageSize", "50000"); return x.toString(); })()}`} />
          <Button variant="outline" className="h-11" onClick={() => setBulkOpen(true)}>
            <Upload className="h-4 w-4" /> Upload sheet
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[1.25rem] border border-card-border bg-card p-2.5">
        <div role="tablist" aria-label="Document kind" className="flex flex-wrap gap-1 rounded-full bg-muted p-1">
          {KINDS.map((k) => {
            const on = filters.kind === k.value;
            return (
              <button key={k.value} type="button" role="tab" aria-selected={on} onClick={() => view.setFilter("kind", k.value)}
                className={cn("press h-9 rounded-full px-3.5 text-label font-medium", on ? "bg-brand font-semibold text-brand-foreground" : "text-muted-foreground hover:text-foreground")}>
                {k.label} <span className="tabular-nums opacity-80">{data?.counts?.[k.value] ?? ""}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full min-w-[220px] sm:w-64">
            <SearchBox value={view.search} onChange={view.setSearch} placeholder="Number, client, PO, SE" />
          </div>
          <Select value={filters.client} onValueChange={(v) => view.setFilter("client", v)}>
            <SelectTrigger className="h-10 w-[150px] rounded-full" aria-label="Client"><SelectValue placeholder="Client" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Any client</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.code} · {c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filters.status} onValueChange={(v) => view.setFilter("status", v)}>
            <SelectTrigger className="h-10 w-[150px] rounded-full" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent>{STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
          </Select>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="h-10">
                <SlidersHorizontal className="h-4 w-4" /> More{moreCount ? ` (${moreCount})` : ""}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-3 rounded-2xl">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1"><Label htmlFor="f-from">Dated from</Label><Input id="f-from" type="date" value={filters.from} onChange={(e) => view.setFilter("from", e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="f-to">to</Label><Input id="f-to" type="date" value={filters.to} onChange={(e) => view.setFilter("to", e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="f-min">Total from</Label><Input id="f-min" inputMode="decimal" value={filters.min} onChange={(e) => view.setFilter("min", e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="f-max">to</Label><Input id="f-max" inputMode="decimal" value={filters.max} onChange={(e) => view.setFilter("max", e.target.value)} /></div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <ActiveFilters chips={chips} search={view.search} onClearSearch={() => view.setSearch("")} onClearAll={view.clearAll} />

      {data && data.total > 0 && (
        <p className="px-1 text-sm text-muted-foreground">
          Matching:{" "}
          {Object.entries(data.totals).map(([cur, t], i) => (
            <span key={cur}>{i > 0 && " · "}<b className="font-semibold text-foreground">{money(cur, t.amount)}</b> in {t.count}</span>
          ))}
        </p>
      )}

      {isError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          The list could not load.
          <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
        </div>
      )}

      <section aria-label="Documents" aria-busy={isFetching} className="overflow-hidden rounded-[1.25rem] border border-card-border bg-card">
        {/* phones: one card per document (the table needs 860px) */}
        <ul key={`m-${query}`} className="stagger-fast divide-y divide-border md:hidden" aria-label="Documents">
          {isLoading &&
            Array.from({ length: 5 }).map((_, i) => (
              <li key={i} className="p-4"><Skeleton className="h-16 rounded-xl" /></li>
            ))}
          {data?.rows.map((r) => {
            const overdue = !r.paid && r.dueDate && r.dueDate < new Date().toISOString().slice(0, 10);
            return (
              <li key={`${r.kind}-${r.id}`} className="flex items-stretch">
                <Link href={r.href} className="press flex min-w-0 flex-1 flex-col gap-1.5 p-4 active:bg-muted/60">
                  <span className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <KindIcon kind={r.kind} />
                      <span className="truncate font-medium"><Highlight text={r.number} terms={terms} /></span>
                    </span>
                    <span className="tabular shrink-0 font-semibold">{money(r.currency, r.total)}</span>
                  </span>
                  <span className="flex items-center justify-between gap-3 text-label">
                    <span className="min-w-0 truncate text-muted-foreground">
                      <Highlight text={r.clientCode || r.clientName || "–"} terms={terms} />
                      {r.sub ? ` · ${r.sub}` : ""}
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-caption font-medium", STAGE_STYLE[r.stage]?.className)}>
                      {r.kind === "PROFORMA" ? "Pro forma" : STAGE_STYLE[r.stage]?.label}
                    </span>
                  </span>
                  <span className={cn("text-caption", overdue ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                    {formatDay(r.date)}{r.dueDate ? ` · due ${formatDay(r.dueDate)}${overdue ? " · overdue" : ""}` : ""}
                  </span>
                </Link>
                <div className="flex items-center pr-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Actions for ${r.number}`}><MoreHorizontal className="h-5 w-5" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setLocation(r.href)}>Open</DropdownMenuItem>
                      {(r.kind === "INVOICE" || r.kind === "PROFORMA") && (
                        <DropdownMenuItem onSelect={() => setLocation(`/invoices/${r.id}/copy`)}><CopyIcon className="mr-2 h-4 w-4" />Copy</DropdownMenuItem>
                      )}
                      {r.kind !== "PROFORMA" && (
                        <DropdownMenuItem onSelect={() => setToReject({ kind: r.kind as RejectKind, id: r.id, number: r.number, rejectedDate: r.rejectedDate, resubmittedDate: r.resubmittedDate })}>
                          <XCircle className="mr-2 h-4 w-4" />{rejectActionLabel(r)}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setToDelete(r)}>
                        <Trash2 className="mr-2 h-4 w-4" />Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted/50">
              <tr className="text-left text-xs text-muted-foreground">
                <th className="px-4 py-3 font-medium"><SortHeader label="Number" sortKey="number" sort={view.sort} onSort={view.toggleSort} /></th>
                <th className="px-2 py-3 font-medium"><SortHeader label="Client" sortKey="client" sort={view.sort} onSort={view.toggleSort} /></th>
                <th className="px-2 py-3 font-medium"><SortHeader label="Date" sortKey="date" sort={view.sort} onSort={view.toggleSort} firstDir="desc" /></th>
                <th className="px-2 py-3 font-medium uppercase tracking-wider">Due</th>
                <th className="px-2 py-3 font-medium uppercase tracking-wider">Stage</th>
                <th className="px-2 py-3 text-right font-medium"><SortHeader label="Total" sortKey="total" sort={view.sort} onSort={view.toggleSort} firstDir="desc" align="right" /></th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            {/* rows rise in quickly when a new page or filter arrives (key = the query) */}
            <tbody ref={flipBody} key={revealKey} className="stagger-fast">
              {isLoading &&
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-t border-border"><td colSpan={7} className="px-4 py-3"><Skeleton className="h-9 rounded-lg" /></td></tr>
                ))}
              {data?.rows.map((r) => {
                const overdue = !r.paid && r.dueDate && r.dueDate < new Date().toISOString().slice(0, 10);
                return (
                  <tr key={`${r.kind}-${r.id}`} data-flip-key={`${r.kind}-${r.id}`} className="cursor-pointer border-t border-border transition-colors hover:bg-muted/40" onClick={() => setLocation(r.href)}>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <KindIcon kind={r.kind} />
                        <Link href={r.href} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">
                          <Highlight text={r.number} terms={terms} />
                        </Link>
                      </div>
                      <p className="mt-0.5 pl-6 text-xs text-muted-foreground">{KIND_LABEL[r.kind]}{r.sub ? ` · ${r.sub}` : ""}</p>
                    </td>
                    <td className="px-2 py-3.5" title={r.clientName}><Highlight text={r.clientCode || r.clientName || "–"} terms={terms} /></td>
                    <td className="px-2 py-3.5 text-muted-foreground">{formatDay(r.date)}</td>
                    <td className={cn("px-2 py-3.5", overdue ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                      {r.dueDate ? `${formatDay(r.dueDate)}${overdue ? " · overdue" : ""}` : "–"}
                    </td>
                    <td className="px-2 py-3.5">
                      <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", STAGE_STYLE[r.stage]?.className)}>
                        {r.kind === "PROFORMA" ? "Pro forma" : STAGE_STYLE[r.stage]?.label}
                      </span>
                    </td>
                    <td className="px-2 py-3.5 text-right font-medium tabular-nums">{money(r.currency, r.total)}</td>
                    <td className="px-4 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="icon" aria-label={`Actions for ${r.number}`}><MoreHorizontal className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setLocation(r.href)}>Open</DropdownMenuItem>
                          {(r.kind === "INVOICE" || r.kind === "PROFORMA") && (
                            <DropdownMenuItem onSelect={() => setLocation(`/invoices/${r.id}/copy`)}><CopyIcon className="mr-2 h-4 w-4" />Copy</DropdownMenuItem>
                          )}
                          {r.kind !== "PROFORMA" && (
                            <DropdownMenuItem
                              onSelect={() =>
                                setToReject({ kind: r.kind as RejectKind, id: r.id, number: r.number, rejectedDate: r.rejectedDate, resubmittedDate: r.resubmittedDate })
                              }
                            >
                              <XCircle className="mr-2 h-4 w-4" />
                              {rejectActionLabel(r)}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setToDelete(r)}>
                            <Trash2 className="mr-2 h-4 w-4" />Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data && data.total === 0 && (
          <div className="p-6">
            <EmptyState icon={<FileText className="h-6 w-6" />} title={view.hasActive ? "Nothing matches these filters" : "No invoices yet"}
              hint={view.hasActive ? "Clear a filter or search for something else." : "Create one with the Create button."} />
          </div>
        )}
        {data && data.total > 0 && (
          <div className="border-t border-border px-4 py-3">
            <ListPagination page={data.page} totalPages={totalPages} total={data.total} from={from} to={to}
              pageSize={view.pageSize} pageSizes={view.pageSizes} onPage={view.setPage} onPageSize={view.setPageSize} />
          </div>
        )}
      </section>

      <RejectDialog target={toReject} open={!!toReject} onOpenChange={(o) => !o && setToReject(null)} />
      <ConfirmDelete noun="document" label={toDelete?.number ?? null} pending={deleting} onConfirm={confirmDelete} onCancel={() => setToDelete(null)} />
    </div>
  );
}
