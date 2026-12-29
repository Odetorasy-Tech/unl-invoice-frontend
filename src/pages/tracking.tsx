import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListPagination } from "@/components/list/ListParts";
import { AlertCircle, Check, CheckCircle2, Clock, CreditCard, FileText, LayoutGrid, Search, Send, XCircle } from "lucide-react";
import { useUpdateInvoiceTracking, useUpdateDebitNoteTracking, customFetch, refreshAfterChange } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { type Payment, type PaymentForm, type TrackingDocument, type TrackingTab, emptyPaymentForm, safeNumber, updateTrackingFn } from "@/components/tracking/model";
import { BulkActionModal } from "@/components/tracking/BulkActionModal";
import { TrackingModal } from "@/components/tracking/TrackingModal";
import { StatCard, TabButton, TrackingCard, TrackingRow } from "@/components/tracking/parts";

/* ============================================================
   PAGE DATA (GET /api/documents with full=1)
============================================================ */

type DocKind = "INVOICE" | "LOCATION" | "DEBIT_NOTE";
type TrackingPage = {
  rows: { kind: DocKind; id: number; clientCode: string; clientName: string; record?: any }[];
  total: number;
  counts: Record<DocKind | "ALL", number>;
  stats: { total: number; posted: number; paid: number; rejected: number; awaitingSap: number; overdue: number };
};
const TAB_KIND: Record<TrackingTab, string> = { all: "ALL", invoice: "INVOICE", location_invoice: "LOCATION", debit_note: "DEBIT_NOTE" };

function toTrackingDocument(row: TrackingPage["rows"][number]): TrackingDocument {
  const r = row.record;
  const common = {
    id: r.id,
    clientId: r.clientId,
    clientName: r.clientName || row.clientName || "Unknown Client",
    clientCode: r.clientCode || row.clientCode || undefined,
    currency: r.currency,
    sentDate: r.sentDate,
    dueDate: r.dueDate,
    rejectedDate: r.rejectedDate,
    resubmittedDate: r.resubmittedDate,
    paid: Boolean(r.paid),
    original: r,
  };
  if (row.kind === "LOCATION") {
    return {
      ...common, type: "location_invoice", number: r.invoiceNumber, date: r.invoiceDate,
      total: safeNumber(r.total), posted: Boolean(r.posted), paymentAdviceNumber: r.paymentAdviceNumber,
      locationName: r.locationName, locationKind: r.kind, description: `${r.kind} location invoice`,
    };
  }
  if (row.kind === "DEBIT_NOTE") {
    return {
      ...common, type: "debit_note", number: r.debitNoteNumber, date: r.date,
      total: safeNumber(r.amount), posted: false, paymentAdviceNumber: undefined, description: r.description,
    };
  }
  return {
    ...common, type: "invoice", number: r.invoiceNumber, date: r.invoiceDate,
    total: safeNumber(r.total), posted: Boolean(r.posted), paymentAdviceNumber: r.paymentAdviceNumber,
    sapSalesOrderNumber: r.sapSalesOrderNumber, sapInvoiceNumber: r.sapInvoiceNumber,
    locationName: undefined, locationKind: undefined, description: r.description ?? undefined,
  };
}

/* ============================================================
   MAIN COMPONENT
============================================================ */

export default function Tracking() {
  const [tab, setTab] =
    useState<TrackingTab>("all");

  const [search, setSearch] =
    useState("");

  const [selectedIds, setSelectedIds] =
    useState<string[]>([]);

  const [selectedDocument, setSelectedDocument] =
    useState<TrackingDocument | null>(null);

  const [showPaymentForm, setShowPaymentForm] =
    useState(false);

  const [paymentForm, setPaymentForm] =
    useState<PaymentForm>(emptyPaymentForm);

  const [savingTracking, setSavingTracking] =
    useState(false);

  // Bulk Action State
  type BulkAction = "sent" | "rejected" | "payment" | null;
  const [bulkAction, setBulkAction] = useState<BulkAction>(null);

  /* ==========================================================
     API: one page at a time from /api/documents (audit H4).
     The API filters by tab and search, counts each tab and works out the stats;
     each row carries the full record the detail panel needs.
  ========================================================== */

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [tab, q, pageSize]);

  const query = new URLSearchParams({
    kinds: "INVOICE,LOCATION,DEBIT_NOTE",
    kind: TAB_KIND[tab],
    page: String(page),
    pageSize: String(pageSize),
    full: "1",
    stats: "1",
    ...(q ? { q } : {}),
  }).toString();
  const listQuery = useQuery({
    queryKey: ["documents", "tracking", query],
    queryFn: () => customFetch<TrackingPage>(`/api/documents?${query}`),
    placeholderData: keepPreviousData,
  });
  const qc = useQueryClient();
  const reload = () => refreshAfterChange(qc);

  const documents = useMemo<TrackingDocument[]>(
    () => (listQuery.data?.rows ?? []).filter((r) => r.record).map(toTrackingDocument),
    [listQuery.data],
  );
  const filteredDocuments = documents;
  const counts = listQuery.data?.counts;
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const stats = listQuery.data?.stats ?? { total: 0, posted: 0, paid: 0, rejected: 0, awaitingSap: 0, overdue: 0 };

  /* ==========================================================
     SELECTION
  ========================================================== */

  function documentKey(
    document: TrackingDocument,
  ) {
    return `${document.type}:${document.id}`;
  }

  // picked documents are kept, so a selection can span pages
  const [picked, setPicked] = useState<Record<string, TrackingDocument>>({});
  function getSelectedDocs() {
    return selectedIds.map((key) => picked[key]).filter(Boolean);
  }

  function toggleSelection(
    document: TrackingDocument,
  ) {
    const key =
      documentKey(document);

    setPicked((all) => ({ ...all, [key]: document }));
    setSelectedIds((current) =>
      current.includes(key)
        ? current.filter(
            (id) => id !== key,
          )
        : [...current, key],
    );
  }

  function toggleAll() {
    // ticks or unticks every row on this page
    const keys = filteredDocuments.map(documentKey);
    const allOn = keys.length > 0 && keys.every((k) => selectedIds.includes(k));
    if (allOn) {
      setSelectedIds((current) => current.filter((k) => !keys.includes(k)));
      return;
    }
    setPicked((all) => ({ ...all, ...Object.fromEntries(filteredDocuments.map((doc) => [documentKey(doc), doc])) }));
    setSelectedIds((current) => Array.from(new Set([...current, ...keys])));
  }

  /* ==========================================================
     TRACKING MUTATION
  ========================================================== */

  const updateInvoiceTracking =
    useUpdateInvoiceTracking();

  const updateDebitNoteTracking =
    useUpdateDebitNoteTracking();

  async function saveTracking(
    data: {
      sentDate?: string | null;
      rejectedDate?: string | null;
      resubmittedDate?: string | null;
      posted?: boolean | null;
      paid?: boolean | null;
      paymentAdviceNumber?: string | null;
      sapSalesOrderNumber?: string | null;
      sapInvoiceNumber?: string | null;
      paidDate?: string | null;
    },
  ) {
    if (!selectedDocument) return;
    try {
      setSavingTracking(true);
      await updateTrackingFn(selectedDocument, data);
      toast.success("Tracking updated.");
      await reload();
    } catch (error) {
      console.error(error);
      toast.error("Failed to update tracking.");
    } finally {
      setSavingTracking(false);
    }
  }

  /* ==========================================================
     REFRESH SELECTED DOCUMENT
  ========================================================== */

  const selectedDocumentFromList =
    selectedDocument
      ? documents.find(
          (document) =>
            document.type ===
              selectedDocument.type &&
            document.id ===
              selectedDocument.id,
        )
      : null;

  const activeDocument =
    selectedDocumentFromList ??
    selectedDocument;

  /* ==========================================================
     RENDER
  ========================================================== */

  return (
    <div>
      {/* ======================================================
          HEADER
      ====================================================== */}

      <div className="mb-6 flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-primary p-2.5 text-primary-foreground">
              <LayoutGrid className="h-5 w-5" />
            </div>

            <div>
              <h1 className="text-heading font-semibold">
                Tracking <span className="font-accent text-primary">centre</span>
              </h1>

              <p className="mt-1 text-sm text-muted-foreground">
                Track invoices, location invoices,
                debit notes and payments.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================
          STATS
      ====================================================== */}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Total"
          value={stats.total}
          icon={
            <FileText className="h-4 w-4" />
          }
        />

        <StatCard
          label="Awaiting SAP"
          value={stats.awaitingSap}
          icon={
            <Clock className="h-4 w-4" />
          }
        />

        <StatCard
          label="Posted"
          value={stats.posted}
          icon={
            <CheckCircle2 className="h-4 w-4" />
          }
        />

        <StatCard
          label="Awaiting Payment"
          value={
            Math.max(
              0,
              stats.posted -
                stats.paid,
            )
          }
          icon={
            <CreditCard className="h-4 w-4" />
          }
        />

        <StatCard
          label="Overdue"
          value={stats.overdue}
          icon={
            <AlertCircle className="h-4 w-4" />
          }
        />

        <StatCard
          label="Rejected"
          value={stats.rejected}
          icon={
            <XCircle className="h-4 w-4" />
          }
        />
      </div>

      {/* ======================================================
          FILTER BAR
      ====================================================== */}

      <div className="mb-4 rounded-xl border border-border bg-card p-3 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-1 overflow-x-auto">
            <TabButton
              active={tab === "all"}
              onClick={() =>
                setTab("all")
              }
              label="All"
              count={counts?.ALL ?? 0}
            />

            <TabButton
              active={
                tab === "invoice"
              }
              onClick={() =>
                setTab("invoice")
              }
              label="Invoices"
              count={counts?.INVOICE ?? 0}
            />

            <TabButton
              active={
                tab ===
                "location_invoice"
              }
              onClick={() =>
                setTab(
                  "location_invoice",
                )
              }
              label="Location Invoices"
              count={counts?.LOCATION ?? 0}
            />

            <TabButton
              active={
                tab ===
                "debit_note"
              }
              onClick={() =>
                setTab(
                  "debit_note",
                )
              }
              label="Debit Notes"
              count={counts?.DEBIT_NOTE ?? 0}
            />
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />

            <Input
              value={search}
              onChange={(event) =>
                setSearch(
                  event.target.value,
                )
              }
              placeholder="Search document, client, location..."
              className="pl-9"
            />
          </div>
        </div>
      </div>

      {/* ======================================================
          BULK TOOLBAR
      ====================================================== */}

      {selectedIds.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-sm">
          <span className="mr-2 text-sm font-medium text-foreground">
            {selectedIds.length} selected
          </span>

          <Button
            size="sm"
            variant="outline"
            onClick={() => setBulkAction("sent")}
          >
            <Send className="mr-2 h-4 w-4" />
            Mark Sent
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              const docs = getSelectedDocs();
              for (const doc of docs) {
                await updateTrackingFn(doc, { posted: true });
              }
              toast.success("Selected documents marked as SAP posted.");
              setSelectedIds([]);
              await reload();
            }}
          >
            <Check className="mr-2 h-4 w-4" />
            Mark SAP Posted
          </Button>

<Button size="sm" variant="outline" asChild className="border-primary/50 text-primary hover:text-primary hover:bg-primary/10">
            <Link href="/receive-payment">
              <CreditCard className="mr-2 h-4 w-4" />
              Knock off payments
            </Link>
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={() =>
              setSelectedIds([])
            }
          >
            Clear Selection
          </Button>
        </div>
      )}

      {/* ======================================================
          TABLE
      ====================================================== */}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {/* phones: cards; tap the box to select, the card to open */}
        <ul className="stagger-fast divide-y divide-border md:hidden" aria-label="Documents">
          {filteredDocuments.map((document) => (
            <TrackingCard
              key={documentKey(document)}
              document={document}
              selected={selectedIds.includes(documentKey(document))}
              onSelect={() => toggleSelection(document)}
              onOpen={() => setSelectedDocument(document)}
            />
          ))}
          {filteredDocuments.length === 0 && !listQuery.isLoading && (
            <li className="p-10 text-center text-sm text-muted-foreground">No documents found. Try changing your search or tab.</li>
          )}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1050px] text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <th className="w-12 px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select every document on this page"
                    checked={
                      filteredDocuments.length > 0 &&
                      filteredDocuments.every((doc) => selectedIds.includes(documentKey(doc)))
                    }
                    onChange={toggleAll}
                    className="h-4 w-4 rounded border-border"
                  />
                </th>

                <th className="px-4 py-3">
                  Document
                </th>

                <th className="px-4 py-3">
                  Client
                </th>

                <th className="px-4 py-3">
                  Status
                </th>

                <th className="px-4 py-3">
                  Total
                </th>

                <th className="px-4 py-3">
                  Sent
                </th>

                <th className="px-4 py-3">
                  Due
                </th>

                <th className="px-4 py-3">
                  SAP
                </th>

                <th className="px-4 py-3">
                  Payment
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border/50">
              {filteredDocuments.map(
                (document) => (
                  <TrackingRow
                    key={documentKey(
                      document,
                    )}
                    document={
                      document
                    }
                    selected={selectedIds.includes(
                      documentKey(
                        document,
                      ),
                    )}
                    onSelect={() =>
                      toggleSelection(
                        document,
                      )
                    }
                    onOpen={() =>
                      setSelectedDocument(
                        document,
                      )
                    }
                  />
                ),
              )}

              {filteredDocuments.length ===
                0 && !listQuery.isLoading && (
                <tr>
                  <td
                    colSpan={9}
                    className="py-16 text-center"
                  >
                    <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />

                    <p className="font-medium text-foreground">
                      No documents found
                    </p>

                    <p className="mt-1 text-sm text-muted-foreground">
                      Try changing your search
                      or filter.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {listQuery.isError && (
          <div role="alert" className="flex items-center justify-between gap-3 border-t border-border p-4 text-sm text-red-600 dark:text-red-400">
            The documents could not load.
            <Button variant="outline" size="sm" onClick={() => listQuery.refetch()}>Try again</Button>
          </div>
        )}
        {total > 0 && (
          <div className="border-t border-border px-4 py-3">
            <ListPagination
              page={page}
              totalPages={totalPages}
              total={total}
              from={(page - 1) * pageSize + 1}
              to={Math.min(total, page * pageSize)}
              pageSize={pageSize}
              pageSizes={[25, 50, 100]}
              onPage={setPage}
              onPageSize={setPageSize}
            />
          </div>
        )}
      </div>

      {/* ======================================================
          MODALS
      ====================================================== */}

      {bulkAction && (
        <BulkActionModal
          action={bulkAction}
          selectedDocs={getSelectedDocs()}
          onClose={() => setBulkAction(null)}
          onSuccess={() => {
            setBulkAction(null);
            setSelectedIds([]);
            reload();
          }}
        />
      )}

      {activeDocument && (
        <TrackingModal
          document={
            activeDocument
          }
          onClose={() =>
            setSelectedDocument(
              null,
            )
          }
          onSaveTracking={
            saveTracking
          }
          savingTracking={
            savingTracking
          }
          showPaymentForm={
            showPaymentForm
          }
          setShowPaymentForm={
            setShowPaymentForm
          }
          paymentForm={
            paymentForm
          }
          setPaymentForm={
            setPaymentForm
          }
        />
      )}
    </div>
  );
}
