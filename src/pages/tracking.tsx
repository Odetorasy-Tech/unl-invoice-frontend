import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  LayoutGrid,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Send,
  X,
  XCircle,
} from "lucide-react";
import {
  format,
  isPast,
  parseISO,
} from "date-fns";

import {
  useListInvoices,
  useListClients,
  useUpdateInvoiceTracking,
  type Invoice,
  type Client,
  type LocationInvoice,
  type DebitNote,
  useCreateInvoicePayment,
  useListInvoicePayments,
  useCreateLocationInvoicePayment,
  useListLocationInvoicePayments,
  useCreateDebitNotePayment,
  useListDebitNotePayments,
  useUpdateDebitNoteTracking,
 customFetch } 
 from "@/api-client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { toast } from "sonner";
import { cn } from "@/lib/utils";

/* ============================================================
   TYPES
============================================================ */

type DocumentType =
  | "invoice"
  | "location_invoice"
  | "debit_note";

type TrackingTab =
  | "all"
  | "invoice"
  | "location_invoice"
  | "debit_note";

type PaymentStatus =
  | "NOT_PAID"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERPAID";

type TrackingDocument = {
  id: number;
  type: DocumentType;
  number: string;
  clientId?: number;
  clientName: string;
  clientCode?: string;
  date: string;
  currency: string;
  total: number;

  sentDate?: string | null;
  dueDate?: string | null;
  rejectedDate?: string | null;
  resubmittedDate?: string | null;

  posted: boolean;
  paid: boolean;

  paymentAdviceNumber?: string | null;

  sapSalesOrderNumber?: string | null;
  sapInvoiceNumber?: string | null;

  locationName?: string;
  locationKind?: string;
  description?: string;

  original: Invoice | LocationInvoice | DebitNote;
};

type Payment = {
  id: number;
  paymentDate: string;
  grossAmount: number;
  vatDeducted?: number | null;
  whtAmount?: number | null;
  ncdAmount?: number | null;
  cabotageTaxAmount?: number | null;
  bankCharges?: number | null;
  netAmountReceived: number;
  reference?: string | null;
};

type PaymentForm = {
  paymentDate: string;
  grossAmount: string;
  vatDeducted: string;
  whtAmount: string;
  ncdAmount: string;
  cabotageTaxAmount: string;
  bankCharges: string;
  netAmountReceived: string;
  reference: string;
};

const today = () => format(new Date(), "yyyy-MM-dd");

const emptyPaymentForm: PaymentForm = {
  paymentDate: today(),
  grossAmount: "",
  vatDeducted: "",
  whtAmount: "",
  ncdAmount: "",
  cabotageTaxAmount: "",
  bankCharges: "",
  netAmountReceived: "",
  reference: "",
};

/* ============================================================
   HELPERS
============================================================ */

function safeNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function formatMoney(
  amount: number,
  currency: string,
): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency:
      currency === "USD"
        ? "USD"
        : "NGN",
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatDate(
  value?: string | null,
): string {
  if (!value) return "—";

  try {
    return format(
      parseISO(value),
      "dd MMM yyyy",
    );
  } catch {
    return value;
  }
}

function getPaymentTotals(
  total: number,
  payments: Payment[],
) {
  const totalPaid = payments.reduce(
    (sum, payment) =>
      sum + safeNumber(payment.grossAmount),
    0,
  );

  const outstanding = Math.max(
    0,
    total - totalPaid,
  );

  let status: PaymentStatus;

  if (totalPaid <= 0) {
    status = "NOT_PAID";
  } else if (totalPaid < total) {
    status = "PARTIALLY_PAID";
  } else if (
    Math.abs(totalPaid - total) < 0.01
  ) {
    status = "PAID";
  } else {
    status = "OVERPAID";
  }

  return {
    totalPaid,
    outstanding,
    status,
  };
}

function getLifecycleStatus(
  document: TrackingDocument,
  paymentStatus: PaymentStatus,
): string {
  if (paymentStatus === "PAID") {
    return "Paid";
  }

  if (paymentStatus === "PARTIALLY_PAID") {
    return "Partially Paid";
  }

  if (document.rejectedDate) {
    return "Rejected";
  }

  if (
    document.resubmittedDate &&
    !document.posted
  ) {
    return "Resubmitted";
  }

  if (document.posted) {
    if (
      document.dueDate &&
      isPast(parseISO(document.dueDate))
    ) {
      return "Payment Overdue";
    }

    return "Awaiting Payment";
  }

  if (document.sentDate) {
    return "Awaiting SAP";
  }

  return "Created";
}

function getStatusClasses(status: string) {
  switch (status) {
    case "Paid":
      return "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";

    case "Partially Paid":
      return "bg-blue-500/10 text-blue-600 border-blue-500/20";

    case "Payment Overdue":
      return "bg-red-500/10 text-red-600 border-red-500/20";

    case "Rejected":
      return "bg-red-500/10 text-red-600 border-red-500/20";

    case "Resubmitted":
      return "bg-amber-500/10 text-amber-600 border-amber-500/20";

    case "Awaiting SAP":
      return "bg-purple-500/10 text-purple-600 border-purple-500/20";

    case "Awaiting Payment":
      return "bg-orange-500/10 text-orange-600 border-orange-500/20";

    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

function matchesSearch(
  document: TrackingDocument,
  search: string,
) {
  const term = search.trim().toLowerCase();

  if (!term) return true;

  const values = [
    document.number,
    document.clientName,
    document.clientCode,
    document.locationName,
    document.locationKind,
    document.description,
    document.currency,
  ];

  return values.some((value) =>
    String(value ?? "")
      .toLowerCase()
      .includes(term),
  );
}

/* ============================================================
   GLOBAL API HELPER FOR TRACKING
============================================================ */

async function updateTrackingFn(doc: TrackingDocument, data: any) {
  if (doc.type === "invoice") {
    await customFetch(`/api/invoices/${doc.id}/tracking`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  } else if (doc.type === "location_invoice") {
    await customFetch(`/api/location-invoices/${doc.id}/tracking`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  } else if (doc.type === "debit_note") {
    await customFetch(`/api/debit-notes/${doc.id}/tracking`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  }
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

  // Used to trigger refetches for customFetch dependencies
  const [refreshKey, setRefreshKey] = useState(0);

  // Bulk Action State
  type BulkAction = "sent" | "rejected" | "payment" | null;
  const [bulkAction, setBulkAction] = useState<BulkAction>(null);

  /* ==========================================================
     API
  ========================================================== */

  const invoicesQuery = useListInvoices({});

  const clientsQuery = useListClients({});

  const [locationInvoices, setLocationInvoices] =
    useState<LocationInvoice[]>([]);

  const [debitNotes, setDebitNotes] =
    useState<DebitNote[]>([]);

  const [loadingOtherDocuments, setLoadingOtherDocuments] =
    useState(false);

  /* ==========================================================
     LOAD LOCATION INVOICES + DEBIT NOTES
  ========================================================== */

  useMemo(() => {
    let cancelled = false;

    async function loadOtherDocuments() {
      try {
        setLoadingOtherDocuments(true);

        const [
          locations,
          notes,
        ] = await Promise.all([
          customFetch<LocationInvoice[]>(
            "/api/location-invoices",
          ),
          customFetch<DebitNote[]>(
            "/api/debit-notes",
          ),
        ]);

        if (!cancelled) {
          setLocationInvoices(
            Array.isArray(locations)
              ? locations
              : [],
          );

          setDebitNotes(
            Array.isArray(notes)
              ? notes
              : [],
          );
        }
      } catch (error) {
        console.error(
          "Failed to load tracking documents",
          error,
        );

        if (!cancelled) {
          toast.error(
            "Some tracking documents could not be loaded.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingOtherDocuments(false);
        }
      }
    }

    loadOtherDocuments();

    return () => {
      cancelled = true;
    };
  }, [refreshKey]); // Triggers when bulk operations complete

  /* ==========================================================
     CLIENT MAP
  ========================================================== */

  const clientMap = useMemo(() => {
    const map = new Map<
      number,
      Client
    >();

    const clients =
      clientsQuery.data ?? [];

    clients.forEach((client) => {
      map.set(client.id, client);
    });

    return map;
  }, [clientsQuery.data]);

  /* ==========================================================
     NORMALISE DOCUMENTS
  ========================================================== */

  const documents = useMemo<
    TrackingDocument[]
  >(() => {
    const normalInvoices: TrackingDocument[] =
      (invoicesQuery.data ?? []).map(
        (invoice) => {
          const client =
            clientMap.get(invoice.clientId);

          return {
            id: invoice.id,
            type: "invoice",
            number: invoice.invoiceNumber,
            clientId: invoice.clientId,
            clientName:
              client?.name ??
              "Unknown Client",
            clientCode:
              client?.code,
            date: invoice.invoiceDate,
            currency: invoice.currency,
            total: safeNumber(
              invoice.total,
            ),

            sentDate:
              invoice.sentDate,
            dueDate:
              invoice.dueDate,
            rejectedDate:
              invoice.rejectedDate,
            resubmittedDate:
              invoice.resubmittedDate,

            posted:
              Boolean(invoice.posted),
            paid:
              Boolean(invoice.paid),

            paymentAdviceNumber:
              invoice.paymentAdviceNumber,

            sapSalesOrderNumber:
              invoice.sapSalesOrderNumber,

            sapInvoiceNumber:
              invoice.sapInvoiceNumber,

            locationName:
              undefined,

            locationKind:
              undefined,

            description:
              invoice.description ??
              undefined,

            original: invoice,
          };
        },
      );

    const locationDocs: TrackingDocument[] =
      locationInvoices.map(
        (invoice) => ({
          id: invoice.id,
          type: "location_invoice",
          number:
            invoice.invoiceNumber,
          clientId:
            invoice.clientId,
          clientName:
            invoice.clientName ??
            "Unknown Client",

          clientCode:
            clientMap.get(
              invoice.clientId,
            )?.code,

          date:
            invoice.invoiceDate,

          currency:
            invoice.currency,

          total:
            safeNumber(
              invoice.total,
            ),

          sentDate:
            invoice.sentDate,

          dueDate:
            invoice.dueDate,

          rejectedDate:
            invoice.rejectedDate,

          resubmittedDate:
            invoice.resubmittedDate,

          posted:
            Boolean(invoice.posted),

          paid:
            Boolean(invoice.paid),

          paymentAdviceNumber:
            invoice.paymentAdviceNumber,

          locationName:
            invoice.locationName,

          locationKind:
            invoice.kind,

          description:
            `${invoice.kind} location invoice`,

          original: invoice,
        }),
      );

    const debitNoteDocs: TrackingDocument[] =
      debitNotes.map(
        (note) => ({
          id: note.id,
          type: "debit_note",
          number:
            note.debitNoteNumber,

          clientId:
            note.clientId,

          clientName:
            note.clientName ??
            clientMap.get(
              note.clientId,
            )?.name ??
            "Unknown Client",

          clientCode:
            note.clientCode ??
            clientMap.get(
              note.clientId,
            )?.code,

          date:
            note.date,

          currency:
            note.currency,

          total:
            safeNumber(
              note.amount,
            ),

          sentDate:
            (note as any).sentDate,

          dueDate:
            (note as any).dueDate,

          rejectedDate:
            (note as any).rejectedDate,

          resubmittedDate:
            (note as any).resubmittedDate,

          posted:
            false,

          paid:
            Boolean(note.paid),

          paymentAdviceNumber:
            undefined,

          description:
            note.description,

          original: note,
        }),
      );

    return [
      ...normalInvoices,
      ...locationDocs,
      ...debitNoteDocs,
    ].sort(
      (a, b) =>
        new Date(b.date).getTime() -
        new Date(a.date).getTime(),
    );
  }, [
    invoicesQuery.data,
    locationInvoices,
    debitNotes,
    clientMap,
  ]);

  /* ==========================================================
     FILTER
  ========================================================== */

  const filteredDocuments =
    useMemo(() => {
      return documents.filter(
        (document) => {
          if (
            tab !== "all" &&
            document.type !== tab
          ) {
            return false;
          }

          return matchesSearch(
            document,
            search,
          );
        },
      );
    }, [documents, tab, search]);

  /* ==========================================================
     STATS
  ========================================================== */

  const stats = useMemo(() => {
    const total =
      documents.length;

    const posted =
      documents.filter(
        (document) =>
          document.posted,
      ).length;

    const paid =
      documents.filter(
        (document) =>
          document.paid,
      ).length;

    const rejected =
      documents.filter(
        (document) =>
          Boolean(
            document.rejectedDate,
          ),
      ).length;

    const awaitingSap =
      documents.filter(
        (document) =>
          Boolean(
            document.sentDate,
          ) &&
          !document.posted,
      ).length;

    const overdue =
      documents.filter(
        (document) =>
          document.dueDate &&
          !document.paid &&
          isPast(
            parseISO(
              document.dueDate,
            ),
          ),
      ).length;

    return {
      total,
      posted,
      paid,
      rejected,
      awaitingSap,
      overdue,
    };
  }, [documents]);

  /* ==========================================================
     SELECTION
  ========================================================== */

  function documentKey(
    document: TrackingDocument,
  ) {
    return `${document.type}:${document.id}`;
  }

  function getSelectedDocs() {
    return selectedIds.map(key => {
      const [type, id] = key.split(":");
      return documents.find(d => d.type === type && String(d.id) === id);
    }).filter(Boolean) as TrackingDocument[];
  }

  function toggleSelection(
    document: TrackingDocument,
  ) {
    const key =
      documentKey(document);

    setSelectedIds((current) =>
      current.includes(key)
        ? current.filter(
            (id) => id !== key,
          )
        : [...current, key],
    );
  }

  function toggleAll() {
    if (
      selectedIds.length ===
      filteredDocuments.length
    ) {
      setSelectedIds([]);
      return;
    }

    setSelectedIds(
      filteredDocuments.map(
        documentKey,
      ),
    );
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
      setRefreshKey(k => k + 1);
      invoicesQuery.refetch();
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
    <div className="min-h-screen bg-background p-6">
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
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                Tracking Centre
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
              count={documents.length}
            />

            <TabButton
              active={
                tab === "invoice"
              }
              onClick={() =>
                setTab("invoice")
              }
              label="Invoices"
              count={
                documents.filter(
                  (d) =>
                    d.type ===
                    "invoice",
                ).length
              }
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
              count={
                documents.filter(
                  (d) =>
                    d.type ===
                    "location_invoice",
                ).length
              }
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
              count={
                documents.filter(
                  (d) =>
                    d.type ===
                    "debit_note",
                ).length
              }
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
            onClick={() => setBulkAction("rejected")}
          >
            <XCircle className="mr-2 h-4 w-4" />
            Mark Rejected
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
              setRefreshKey(k => k + 1);
              invoicesQuery.refetch();
            }}
          >
            <Check className="mr-2 h-4 w-4" />
            Mark SAP Posted
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="border-primary/50 text-primary hover:text-primary hover:bg-primary/10"
            onClick={() => setBulkAction("payment")}
          >
            <CreditCard className="mr-2 h-4 w-4" />
            Bulk Payment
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
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <th className="w-12 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={
                      filteredDocuments.length >
                        0 &&
                      selectedIds.length ===
                        filteredDocuments.length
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
                0 && (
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
            setRefreshKey(k => k + 1);
            invoicesQuery.refetch();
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

/* ============================================================
   BULK ACTION MODAL
============================================================ */

type PaymentRow = {
  doc: TrackingDocument;
  outstanding: number;
  grossAmount: string;
  whtAmount: string;
  ncdAmount: string;
  vatDeducted: string;
  cabotageTaxAmount: string;
  bankCharges: string;
};

function BulkActionModal({
  action,
  selectedDocs,
  onClose,
  onSuccess,
}: {
  action: "sent" | "rejected" | "payment";
  selectedDocs: TrackingDocument[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

  // Table & Preview State
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [isLoadingBalances, setIsLoadingBalances] = useState(false);

  // Fetch initial outstanding balances on mount
  useMemo(() => {
    if (action !== "payment") return;
    setIsLoadingBalances(true);
    
    Promise.all(
      selectedDocs.map(async (doc) => {
        const typeSegment =
          doc.type === "invoice"
            ? "invoices"
            : doc.type === "location_invoice"
            ? "location-invoices"
            : "debit-notes";

        const existingPayments = await customFetch(`/api/${typeSegment}/${doc.id}/payments`);
        const totalPaid = (Array.isArray(existingPayments) ? existingPayments : []).reduce(
          (sum, p) => sum + Number(p.grossAmount || 0),
          0
        );

        const outstanding = Math.max(0, doc.total - totalPaid);
        return {
          doc,
          outstanding,
          grossAmount: outstanding.toString(),
          whtAmount: "",
          ncdAmount: "",
          vatDeducted: "",
          cabotageTaxAmount: "",
          bankCharges: "",
        };
      })
    ).then((data) => {
      setRows(data);
      setIsLoadingBalances(false);
    });
  }, [action, selectedDocs]);

  const updateRow = (index: number, field: keyof PaymentRow, value: string) => {
    const newRows = [...rows];
    newRows[index] = { ...newRows[index], [field]: value };
    setRows(newRows);
  };

  const handleProcess = async () => {
    setIsProcessing(true);
    let successCount = 0;

    for (let i = 0; i < selectedDocs.length; i++) {
      const doc = selectedDocs[i];
      try {
        if (action === "sent") {
          await updateTrackingFn(doc, { sentDate: date });
        } else if (action === "rejected") {
          await updateTrackingFn(doc, { rejectedDate: date });
        } else if (action === "payment") {
          const row = rows.find((r) => r.doc.id === doc.id && r.doc.type === doc.type);
          if (row) {
            const grossAmount = Number(row.grossAmount) || 0;
            
            if (grossAmount > 0) {
              const whtAmount = Number(row.whtAmount) || 0;
              const ncdAmount = Number(row.ncdAmount) || 0;
              const vatDeducted = Number(row.vatDeducted) || 0;
              const cabotageTaxAmount = Number(row.cabotageTaxAmount) || 0;
              const bankCharges = Number(row.bankCharges) || 0;

              const netAmountReceived =
                grossAmount - whtAmount - ncdAmount - vatDeducted - cabotageTaxAmount - bankCharges;

              const paymentData = {
                paymentDate: date,
                grossAmount,
                whtAmount: whtAmount > 0 ? whtAmount : null,
                ncdAmount: ncdAmount > 0 ? ncdAmount : null,
                vatDeducted: vatDeducted > 0 ? vatDeducted : null,
                cabotageTaxAmount: cabotageTaxAmount > 0 ? cabotageTaxAmount : null,
                bankCharges: bankCharges > 0 ? bankCharges : null,
                netAmountReceived,
                reference: reference || null,
              };

              const typeSegment =
                doc.type === "invoice"
                  ? "invoices"
                  : doc.type === "location_invoice"
                  ? "location-invoices"
                  : "debit-notes";

              // Post payment ONE by ONE
              await customFetch(`/api/${typeSegment}/${doc.id}/payments`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(paymentData),
              });

              if (grossAmount >= row.outstanding) {
                await updateTrackingFn(doc, { paid: true, paidDate: date });
              }
            } else if (!doc.paid && row.outstanding <= 0) {
               await updateTrackingFn(doc, { paid: true, paidDate: date });
            }
          }
        }
        successCount++;
      } catch (e) {
        console.error(`Failed to process doc ${doc.number}`, e);
      }
      setProgress(Math.round(((i + 1) / selectedDocs.length) * 100));
    }

    toast.success(`Processed ${successCount} out of ${selectedDocs.length} documents.`);
    setIsProcessing(false);
    onSuccess();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-6xl flex-col max-h-[90vh] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="border-b border-border bg-card px-6 py-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-foreground">
            {action === "sent" && "Mark Documents as Sent"}
            {action === "rejected" && "Mark Documents as Rejected"}
            {action === "payment" && (step === "edit" ? "Record Bulk Payments" : "Preview Bulk Payments")}
          </h2>
          <button
            onClick={!isProcessing ? onClose : undefined}
            disabled={isProcessing}
            className="rounded-lg p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          <div className="flex gap-4">
            <FormField label="Date">
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={isProcessing}
                className="w-48"
              />
            </FormField>
            {action === "payment" && (
              <FormField label="Global Reference (Optional)">
                <Input
                  placeholder="Global payment reference..."
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  disabled={isProcessing}
                  className="w-64"
                />
              </FormField>
            )}
          </div>

          {action === "payment" && isLoadingBalances ? (
            <div className="py-8 flex flex-col items-center justify-center text-muted-foreground">
              <Loader2 className="h-8 w-8 animate-spin mb-2" />
              <p>Loading outstanding balances...</p>
            </div>
          ) : action === "payment" ? (
            <div className="rounded-xl border border-border overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2">Document</th>
                    <th className="px-3 py-2">Outstanding</th>
                    <th className="px-3 py-2">Gross Pmt</th>
                    <th className="px-3 py-2">WHT</th>
                    <th className="px-3 py-2">NCD</th>
                    <th className="px-3 py-2">VAT</th>
                    <th className="px-3 py-2">Cabotage</th>
                    <th className="px-3 py-2">Bank Chg.</th>
                    <th className="px-3 py-2">Net (Calc)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {rows.map((row, index) => {
                    const gross = Number(row.grossAmount) || 0;
                    const deductions =
                      (Number(row.whtAmount) || 0) +
                      (Number(row.ncdAmount) || 0) +
                      (Number(row.vatDeducted) || 0) +
                      (Number(row.cabotageTaxAmount) || 0) +
                      (Number(row.bankCharges) || 0);
                    const net = gross - deductions;

                    return (
                      <tr key={row.doc.id}>
                        <td className="px-3 py-2 font-medium">{row.doc.number}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.outstanding.toFixed(2)}</td>
                        {step === "edit" ? (
                          <>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-24 h-8 text-xs" value={row.grossAmount} onChange={(e) => updateRow(index, "grossAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.whtAmount} onChange={(e) => updateRow(index, "whtAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.ncdAmount} onChange={(e) => updateRow(index, "ncdAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.vatDeducted} onChange={(e) => updateRow(index, "vatDeducted", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.cabotageTaxAmount} onChange={(e) => updateRow(index, "cabotageTaxAmount", e.target.value)} /></td>
                            <td className="px-3 py-2"><Input type="number" step="0.01" className="w-20 h-8 text-xs" value={row.bankCharges} onChange={(e) => updateRow(index, "bankCharges", e.target.value)} /></td>
                          </>
                        ) : (
                          <>
                            <td className="px-3 py-2">{row.grossAmount || "0"}</td>
                            <td className="px-3 py-2">{row.whtAmount || "0"}</td>
                            <td className="px-3 py-2">{row.ncdAmount || "0"}</td>
                            <td className="px-3 py-2">{row.vatDeducted || "0"}</td>
                            <td className="px-3 py-2">{row.cabotageTaxAmount || "0"}</td>
                            <td className="px-3 py-2">{row.bankCharges || "0"}</td>
                          </>
                        )}
                        <td className="px-3 py-2 font-medium">{net.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {isProcessing && (
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-medium text-muted-foreground">
                <span>Processing one by one...</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2 border-t border-border mt-6">
            <Button variant="outline" onClick={onClose} disabled={isProcessing}>
              Cancel
            </Button>
            
            {action === "payment" && step === "edit" ? (
              <Button onClick={() => setStep("preview")}>Preview Before Confirming</Button>
            ) : action === "payment" && step === "preview" ? (
              <>
                <Button variant="outline" onClick={() => setStep("edit")} disabled={isProcessing}>Back to Edit</Button>
                <Button onClick={handleProcess} disabled={isProcessing}>
                  {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirm & Post Payments
                </Button>
              </>
            ) : (
              <Button onClick={handleProcess} disabled={isProcessing}>
                {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Update Tracking
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   STAT CARD
============================================================ */

function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">
          {label}
        </span>

        <span className="text-muted-foreground/70">
          {icon}
        </span>
      </div>

      <div className="text-2xl font-semibold text-foreground">
        {value}
      </div>
    </div>
  );
}

/* ============================================================
   TAB BUTTON
============================================================ */

function TabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {label}

      <span
        className={cn(
          "ml-2 rounded-full px-1.5 py-0.5 text-[10px]",
          active
            ? "bg-primary-foreground/15 text-primary-foreground"
            : "bg-muted text-muted-foreground",
        )}
      >
        {count}
      </span>
    </button>
  );
}

/* ============================================================
   TABLE ROW
============================================================ */

function TrackingRow({
  document,
  selected,
  onSelect,
  onOpen,
}: {
  document: TrackingDocument;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const status =
    document.paid
      ? "Paid"
      : document.rejectedDate
        ? "Rejected"
        : document.posted
          ? "Awaiting Payment"
          : document.sentDate
            ? "Awaiting SAP"
            : "Created";

  return (
    <tr
      onClick={onOpen}
      className="cursor-pointer transition hover:bg-muted/40"
    >
      <td
        className="px-4 py-4"
        onClick={(event) =>
          event.stopPropagation()
        }
      >
        <input
          type="checkbox"
          checked={selected}
          onChange={onSelect}
          className="h-4 w-4 rounded border-border bg-background"
        />
      </td>

      <td className="px-4 py-4">
        <div className="flex items-center gap-3">
          <DocumentTypeIcon
            type={document.type}
          />

          <div>
            <div className="font-medium text-foreground">
              {document.number}
            </div>

            <div className="mt-0.5 text-xs text-muted-foreground">
              {document.type ===
                "invoice" &&
                "Invoice"}

              {document.type ===
                "location_invoice" &&
                `${document.locationKind ?? "Location"} · ${document.locationName ?? ""}`}

              {document.type ===
                "debit_note" &&
                "Debit Note"}
            </div>
          </div>
        </div>
      </td>

      <td className="px-4 py-4">
        <div className="font-medium text-foreground">
          {document.clientName}
        </div>

        {document.clientCode && (
          <div className="text-xs text-muted-foreground">
            {document.clientCode}
          </div>
        )}
      </td>

      <td className="px-4 py-4">
        <span
          className={cn(
            "inline-flex rounded-full border px-2.5 py-1 text-xs font-medium",
            getStatusClasses(
              status,
            ),
          )}
        >
          {status}
        </span>
      </td>

      <td className="px-4 py-4 font-medium text-foreground">
        {formatMoney(
          document.total,
          document.currency,
        )}
      </td>

      <td className="px-4 py-4 text-muted-foreground">
        {formatDate(
          document.sentDate,
        )}
      </td>

      <td className="px-4 py-4">
        <span
          className={cn(
            document.dueDate &&
              isPast(
                parseISO(
                  document.dueDate,
                ),
              ) &&
              !document.paid
              ? "font-medium text-destructive"
              : "text-muted-foreground",
          )}
        >
          {formatDate(
            document.dueDate,
          )}
        </span>
      </td>

      <td className="px-4 py-4">
        {document.type ===
        "debit_note" ? (
          <span className="text-muted-foreground/70">
            —
          </span>
        ) : document.posted ? (
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
            Posted
          </span>
        ) : (
          <span className="text-muted-foreground/70">
            Pending
          </span>
        )}
      </td>

      <td className="px-4 py-4">
        {document.paid ? (
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
            Paid
          </span>
        ) : (
          <span className="text-muted-foreground/70">
            Unpaid
          </span>
        )}
      </td>
    </tr>
  );
}

/* ============================================================
   DOCUMENT ICON
============================================================ */

function DocumentTypeIcon({
  type,
}: {
  type: DocumentType;
}) {
  if (type === "debit_note") {
    return (
      <div className="rounded-lg bg-orange-500/10 p-2 text-orange-600">
        <RotateCcw className="h-4 w-4" />
      </div>
    );
  }

  if (
    type ===
    "location_invoice"
  ) {
    return (
      <div className="rounded-lg bg-purple-500/10 p-2 text-purple-600">
        <LayoutGrid className="h-4 w-4" />
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600">
      <FileText className="h-4 w-4" />
    </div>
  );
}

/* ============================================================
   TRACKING MODAL
============================================================ */

function TrackingModal({
  document,
  onClose,
  onSaveTracking,
  savingTracking,
  showPaymentForm,
  setShowPaymentForm,
  paymentForm,
  setPaymentForm,
}: {
  document: TrackingDocument;
  onClose: () => void;
  onSaveTracking: (
    data: any,
  ) => Promise<void>;
  savingTracking: boolean;
  showPaymentForm: boolean;
  setShowPaymentForm: (
    value: boolean,
  ) => void;
  paymentForm: PaymentForm;
  setPaymentForm: React.Dispatch<
    React.SetStateAction<PaymentForm>
  >;
}) {
  /* ==========================================================
     PAYMENT HOOKS
  ========================================================== */

  const invoicePayments =
    useListInvoicePayments(
      document.type ===
        "invoice"
        ? document.id
        : 0,
      {
        query: {
          queryKey: [
            "invoicePayments",
            document.id,
          ],
          enabled:
            document.type ===
            "invoice",
        },
      },
    );

  const locationPayments =
    useListLocationInvoicePayments(
      document.type ===
        "location_invoice"
        ? document.id
        : 0,
      {
        query: {
          queryKey: [
            "locationInvoicePayments",
            document.id,
          ],
          enabled:
            document.type ===
            "location_invoice",
        },
      },
    );

  const debitNotePayments =
    useListDebitNotePayments(
      document.type ===
        "debit_note"
        ? document.id
        : 0,
      {
        query: {
          queryKey: [
            "debitNotePayments",
            document.id,
          ],
          enabled:
            document.type ===
            "debit_note",
        },
      },
    );

  const createInvoicePayment =
    useCreateInvoicePayment();

  const createLocationPayment =
    useCreateLocationInvoicePayment();

  const createDebitNotePayment =
    useCreateDebitNotePayment();

  /* ==========================================================
     PAYMENT DATA
  ========================================================== */

  const payments = useMemo<Payment[]>(
    () => {
      if (
        document.type ===
        "invoice"
      ) {
        return (
          (invoicePayments.data ??
            []) as Payment[]
        );
      }

      if (
        document.type ===
        "location_invoice"
      ) {
        return (
          (locationPayments.data ??
            []) as Payment[]
        );
      }

      return (
        (debitNotePayments.data ??
          []) as Payment[]
      );
    },
    [
      document.type,
      invoicePayments.data,
      locationPayments.data,
      debitNotePayments.data,
    ],
  );

  const paymentTotals =
    getPaymentTotals(
      document.total,
      payments,
    );

  /* ==========================================================
     ADD PAYMENT
  ========================================================== */

  async function handleAddPayment() {
    const grossAmount =
      safeNumber(
        paymentForm.grossAmount,
      );

    if (
      !Number.isFinite(
        grossAmount,
      ) ||
      grossAmount <= 0
    ) {
      toast.error(
        "Enter a valid gross payment amount.",
      );

      return;
    }

    const outstanding =
      paymentTotals.outstanding;

    if (
      grossAmount >
      outstanding + 0.01
    ) {
      toast.error(
        `Payment exceeds the outstanding amount by ${formatMoney(
          grossAmount -
            outstanding,
          document.currency,
        )}. Maximum allowed is ${formatMoney(
          outstanding,
          document.currency,
        )}.`,
      );

      return;
    }

    const data = {
      paymentDate:
        paymentForm.paymentDate,

      grossAmount,

      vatDeducted:
        paymentForm.vatDeducted
          ? safeNumber(
              paymentForm.vatDeducted,
            )
          : null,

      whtAmount:
        paymentForm.whtAmount
          ? safeNumber(
              paymentForm.whtAmount,
            )
          : null,

      ncdAmount:
        paymentForm.ncdAmount
          ? safeNumber(
              paymentForm.ncdAmount,
            )
          : null,

      cabotageTaxAmount:
        paymentForm.cabotageTaxAmount
          ? safeNumber(
              paymentForm.cabotageTaxAmount,
            )
          : null,

      bankCharges:
        paymentForm.bankCharges
          ? safeNumber(
              paymentForm.bankCharges,
            )
          : null,

      netAmountReceived:
        paymentForm.netAmountReceived
          ? safeNumber(
              paymentForm.netAmountReceived,
            )
          : grossAmount,

      reference:
        paymentForm.reference ||
        null,
    };

    try {
      if (
        document.type ===
        "invoice"
      ) {
        await createInvoicePayment.mutateAsync(
          {
            id:
              document.id,
            data,
          },
        );
      } else if (
        document.type ===
        "location_invoice"
      ) {
        await createLocationPayment.mutateAsync(
          {
            id:
              document.id,
            data,
          },
        );
      } else {
        await createDebitNotePayment.mutateAsync(
          {
            id:
              document.id,
            data,
          },
        );
      }

      const newTotalPaid =
        paymentTotals.totalPaid +
        grossAmount;

      if (
        Math.abs(
          newTotalPaid -
            document.total,
        ) < 0.01
      ) {
        if (
          document.type ===
          "invoice"
        ) {
          await onSaveTracking({
            paid: true,
          });
        } else if (
          document.type ===
          "location_invoice"
        ) {
          await onSaveTracking({
            paid: true,
          });
        } else {
          await onSaveTracking({
            paid: true,
            paidDate:
              paymentForm.paymentDate,
          });
        }
      }

      toast.success(
        "Payment recorded successfully.",
      );

      setPaymentForm(
        emptyPaymentForm,
      );

      setShowPaymentForm(false);

      await Promise.all([
        invoicePayments.refetch(),
        locationPayments.refetch(),
        debitNotePayments.refetch(),
      ]);
    } catch (error) {
      console.error(error);

      toast.error(
        "Failed to record payment.",
      );
    }
  }

  /* ==========================================================
     PAYMENT INPUT VALIDATION
  ========================================================== */

  const enteredPayment =
    safeNumber(
      paymentForm.grossAmount,
    );

  const paymentWouldExceed =
    enteredPayment >
    paymentTotals.outstanding +
      0.01;

  const paymentRemaining =
    Math.max(
      0,
      paymentTotals.outstanding -
        enteredPayment,
    );

  /* ==========================================================
     MODAL
  ========================================================== */

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (
          event.target ===
          event.currentTarget
        ) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        {/* ====================================================
            MODAL HEADER
        ==================================================== */}

        <div className="border-b border-border bg-card px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <DocumentTypeIcon
                type={document.type}
              />

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold text-foreground">
                    {document.number}
                  </h2>

                  <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">
                    {document.type ===
                      "invoice" &&
                      "Invoice"}

                    {document.type ===
                      "location_invoice" &&
                      "Location Invoice"}

                    {document.type ===
                      "debit_note" &&
                      "Debit Note"}
                  </span>
                </div>

                <p className="mt-1 text-sm text-muted-foreground">
                  {document.clientName}

                  {document.clientCode &&
                    ` · ${document.clientCode}`}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="rounded-lg p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* ====================================================
            MODAL CONTENT
        ==================================================== */}

        <div className="flex-1 overflow-y-auto bg-background p-6">
          {/* ==================================================
              PAYMENT SUMMARY
          ================================================== */}

          <div className="mb-6 grid grid-cols-1 gap-3 md:grid-cols-3">
            <MoneyCard
              label="Invoice Total"
              amount={
                document.total
              }
              currency={
                document.currency
              }
            />

            <MoneyCard
              label="Total Paid"
              amount={
                paymentTotals.totalPaid
              }
              currency={
                document.currency
              }
              emphasis={
                paymentTotals.status ===
                "PAID"
              }
            />

            <MoneyCard
              label="Outstanding"
              amount={
                paymentTotals.outstanding
              }
              currency={
                document.currency
              }
              emphasis={
                paymentTotals.outstanding >
                0
              }
            />
          </div>

          {/* ==================================================
              STATUS
          ================================================== */}

          <div className="mb-6 rounded-xl border border-border bg-card p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-foreground">
                  Current Status
                </h3>

                <p className="mt-1 text-xs text-muted-foreground">
                  Calculated from the document
                  lifecycle and payment history.
                </p>
              </div>

              <span
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium",
                  getStatusClasses(
                    getLifecycleStatus(
                      document,
                      paymentTotals.status,
                    ),
                  ),
                )}
              >
                {getLifecycleStatus(
                  document,
                  paymentTotals.status,
                )}
              </span>
            </div>

            <Lifecycle
              document={document}
              paymentStatus={
                paymentTotals.status
              }
            />
          </div>

          {/* ==================================================
              DOCUMENT DETAILS
          ================================================== */}

          <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-4 font-semibold text-foreground">
                Document Details
              </h3>

              <div className="grid grid-cols-2 gap-4">
                <Detail
                  label="Document Number"
                  value={
                    document.number
                  }
                />

                <Detail
                  label="Document Date"
                  value={formatDate(
                    document.date,
                  )}
                />

                <Detail
                  label="Client"
                  value={
                    document.clientName
                  }
                />

                <Detail
                  label="Currency"
                  value={
                    document.currency
                  }
                />

                <Detail
                  label="Total"
                  value={formatMoney(
                    document.total,
                    document.currency,
                  )}
                />

                {document.locationName && (
                  <Detail
                    label="Location"
                    value={
                      document.locationName
                    }
                  />
                )}

                {document.locationKind && (
                  <Detail
                    label="Type"
                    value={
                      document.locationKind
                    }
                  />
                )}

                {document.description && (
                  <div className="col-span-2">
                    <Detail
                      label="Description"
                      value={
                        document.description
                      }
                    />
                  </div>
                )}
              </div>
            </div>

            {/* ==================================================
                TRACKING
            ================================================== */}

            <div className="rounded-xl border border-border bg-card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-semibold text-foreground">
                  Tracking
                </h3>

                {savingTracking && (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground/70" />
                )}
              </div>

              <div className="space-y-4">
                <TrackingDateField
                  label="Sent Date"
                  value={
                    document.sentDate
                      ? document.sentDate.slice(
                          0,
                          10,
                        )
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      sentDate:
                        value ||
                        null,
                    })
                  }
                />

                {document.type !==
                  "debit_note" && (
                  <TrackingDateField
                    label="Due Date"
                    value={
                      document.dueDate
                        ? document.dueDate.slice(
                            0,
                            10,
                          )
                        : ""
                    }
                    disabled
                  />
                )}

                <TrackingDateField
                  label="Rejected Date"
                  value={
                    document.rejectedDate
                      ? document.rejectedDate.slice(
                          0,
                          10,
                        )
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      rejectedDate:
                        value ||
                        null,
                    })
                  }
                />

                <TrackingDateField
                  label="Resubmitted Date"
                  value={
                    document.resubmittedDate
                      ? document.resubmittedDate.slice(
                          0,
                          10,
                        )
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      resubmittedDate:
                        value ||
                        null,
                    })
                  }
                />

                {document.type !==
                  "debit_note" && (
                  <div className="flex items-center justify-between rounded-lg border border-border p-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        SAP Posted
                      </p>

                      <p className="text-xs text-muted-foreground">
                        Has the document been posted
                        into SAP?
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={
                        savingTracking
                      }
                      onClick={() =>
                        onSaveTracking({
                          posted:
                            !document.posted,
                        })
                      }
                      className={cn(
                        "relative h-6 w-11 rounded-full transition",
                        document.posted
                          ? "bg-emerald-500"
                          : "bg-muted",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition",
                          document.posted
                            ? "left-5"
                            : "left-0.5",
                        )}
                      />
                    </button>
                  </div>
                )}

                <TrackingDateField
                  label="Paid Date"
                  value={
                    document.type ===
                    "debit_note"
                      ? (
                          document.original as DebitNote
                        ).paidDate
                          ?.slice(
                            0,
                            10,
                          ) ?? ""
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      paid:
                        Boolean(
                          value,
                        ),
                      paidDate:
                        value ||
                        null,
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* ==================================================
              SAP
          ================================================== */}

          {document.type ===
            "invoice" && (
            <div className="mb-6 rounded-xl border border-border bg-card p-5">
              <h3 className="mb-4 font-semibold text-foreground">
                SAP Information
              </h3>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <EditableValue
                  label="SAP Sales Order"
                  value={
                    document.sapSalesOrderNumber ??
                    ""
                  }
                  onSave={(
                    value,
                  ) =>
                    onSaveTracking({
                      sapSalesOrderNumber:
                        value ||
                        null,
                    })
                  }
                />

                <EditableValue
                  label="SAP Invoice Number"
                  value={
                    document.sapInvoiceNumber ??
                    ""
                  }
                  onSave={(
                    value,
                  ) =>
                    onSaveTracking({
                      sapInvoiceNumber:
                        value ||
                        null,
                    })
                  }
                />

                <EditableValue
                  label="Payment Advice Number"
                  value={
                    document.paymentAdviceNumber ??
                    ""
                  }
                  onSave={(
                    value,
                  ) =>
                    onSaveTracking({
                      paymentAdviceNumber:
                        value ||
                        null,
                    })
                  }
                />
              </div>
            </div>
          )}

          {/* ==================================================
              LOCATION / DEBIT PAYMENT ADVICE
          ================================================== */}

          {document.type !==
            "invoice" && (
            <div className="mb-6 rounded-xl border border-border bg-card p-5">
              <h3 className="mb-4 font-semibold text-foreground">
                Payment Advice
              </h3>

              <EditableValue
                label="Payment Advice Number"
                value={
                  document.paymentAdviceNumber ??
                  ""
                }
                onSave={(
                  value,
                ) =>
                  onSaveTracking({
                    paymentAdviceNumber:
                      value ||
                      null,
                  })
                }
              />
            </div>
          )}

          {/* ==================================================
              PAYMENT HISTORY
          ================================================== */}

          <div className="rounded-xl border border-border bg-card p-5">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-semibold text-foreground">
                  Payment History
                </h3>

                <p className="mt-1 text-xs text-muted-foreground">
                  Gross payment amounts are used
                  to determine the outstanding balance.
                </p>
              </div>

              {paymentTotals.outstanding >
                0 && (
                <Button
                  size="sm"
                  onClick={() => {
                    setPaymentForm(
                      {
                        ...emptyPaymentForm,
                        grossAmount:
                          paymentTotals.outstanding.toFixed(
                            2,
                          ),
                      },
                    );

                    setShowPaymentForm(
                      true,
                    );
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Record Payment
                </Button>
              )}
            </div>

            {/* ==================================================
                PAYMENT STATUS BANNER
            ================================================== */}

            <PaymentStatusBanner
              status={
                paymentTotals.status
              }
              totalPaid={
                paymentTotals.totalPaid
              }
              outstanding={
                paymentTotals.outstanding
              }
              total={
                document.total
              }
              currency={
                document.currency
              }
            />

            {/* ==================================================
                ADD PAYMENT
            ================================================== */}

            {showPaymentForm && (
              <div className="mb-5 rounded-xl border border-border bg-muted/30 p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h4 className="font-semibold text-foreground">
                      Record Payment
                    </h4>

                    <p className="mt-1 text-xs text-muted-foreground">
                      Maximum allowed:
                      {" "}
                      <strong>
                        {formatMoney(
                          paymentTotals.outstanding,
                          document.currency,
                        )}
                      </strong>
                    </p>
                  </div>

                  <button
                    onClick={() =>
                      setShowPaymentForm(
                        false,
                      )
                    }
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-background hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <FormField
                    label="Payment Date"
                  >
                    <Input
                      type="date"
                      value={
                        paymentForm.paymentDate
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            paymentDate:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Gross Amount"
                  >
                    <Input
                      type="number"
                      min="0"
                      max={
                        paymentTotals.outstanding
                      }
                      step="0.01"
                      value={
                        paymentForm.grossAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            grossAmount:
                              event.target.value,
                          }),
                        )
                      }
                      className={cn(
                        paymentWouldExceed &&
                          "border-destructive focus-visible:ring-destructive",
                      )}
                    />

                    {paymentWouldExceed && (
                      <p className="mt-1 text-xs font-medium text-destructive">
                        Cannot exceed{" "}
                        {formatMoney(
                          paymentTotals.outstanding,
                          document.currency,
                        )}
                        .
                      </p>
                    )}
                  </FormField>

                  <FormField
                    label="Net Amount Received"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.netAmountReceived
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            netAmountReceived:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="VAT Deducted"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.vatDeducted
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            vatDeducted:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="WHT Amount"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.whtAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            whtAmount:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="NCD Amount"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.ncdAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            ncdAmount:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Cabotage Tax"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.cabotageTaxAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            cabotageTaxAmount:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Bank Charges"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.bankCharges
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            bankCharges:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Reference"
                  >
                    <Input
                      value={
                        paymentForm.reference
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            reference:
                              event.target.value,
                          }),
                        )
                      }
                      placeholder="Payment reference"
                    />
                  </FormField>
                </div>

                {/* ==============================================
                    REMAINING PREVIEW
                ============================================== */}

                <div
                  className={cn(
                    "mt-4 rounded-lg border p-4",
                    paymentWouldExceed
                      ? "border-destructive/30 bg-destructive/10"
                      : "border-border bg-card",
                  )}
                >
                  <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted-foreground">
                      Outstanding before payment
                    </span>

                    <strong>
                      {formatMoney(
                        paymentTotals.outstanding,
                        document.currency,
                      )}
                    </strong>
                  </div>

                  <div className="mt-2 flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted-foreground">
                      This payment
                    </span>

                    <strong>
                      {formatMoney(
                        enteredPayment,
                        document.currency,
                      )}
                    </strong>
                  </div>

                  <div className="mt-2 flex flex-col gap-2 border-t border-border pt-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="font-medium text-foreground">
                      Remaining after payment
                    </span>

                    <strong
                      className={cn(
                        paymentWouldExceed
                          ? "text-destructive"
                          : "text-foreground",
                      )}
                    >
                      {formatMoney(
                        paymentWouldExceed
                          ? 0
                          : paymentRemaining,
                        document.currency,
                      )}
                    </strong>
                  </div>

                  {paymentWouldExceed && (
                    <div className="mt-3 flex items-start gap-2 text-xs font-medium text-destructive">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />

                      <span>
                        This payment cannot be
                        recorded because it would
                        exceed the document total.
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setShowPaymentForm(
                        false,
                      )
                    }
                  >
                    Cancel
                  </Button>

                  <Button
                    disabled={
                      paymentWouldExceed ||
                      enteredPayment <= 0 ||
                      createInvoicePayment.isPending ||
                      createLocationPayment.isPending ||
                      createDebitNotePayment.isPending
                    }
                    onClick={
                      handleAddPayment
                    }
                  >
                    {(
                      createInvoicePayment.isPending ||
                      createLocationPayment.isPending ||
                      createDebitNotePayment.isPending
                    ) && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}

                    Record Payment
                  </Button>
                </div>
              </div>
            )}

            {/* ==================================================
                PAYMENT TABLE
            ================================================== */}

            {payments.length ===
            0 ? (
              <div className="rounded-xl border border-dashed border-border py-10 text-center">
                <CreditCard className="mx-auto mb-3 h-7 w-7 text-muted-foreground/50" />

                <p className="font-medium text-foreground">
                  No payments recorded
                </p>

                <p className="mt-1 text-xs text-muted-foreground">
                  This document is currently
                  not paid.
                </p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-3">
                        Date
                      </th>

                      <th className="px-4 py-3">
                        Gross
                      </th>

                      <th className="px-4 py-3">
                        Net Received
                      </th>

                      <th className="px-4 py-3">
                        Reference
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-border/50">
                    {payments.map(
                      (payment) => (
                        <tr
                          key={
                            payment.id
                          }
                        >
                          <td className="px-4 py-3 text-muted-foreground">
                            {formatDate(
                              payment.paymentDate,
                            )}
                          </td>

                          <td className="px-4 py-3 font-medium text-foreground">
                            {formatMoney(
                              safeNumber(
                                payment.grossAmount,
                              ),
                              document.currency,
                            )}
                          </td>

                          <td className="px-4 py-3 text-muted-foreground">
                            {formatMoney(
                              safeNumber(
                                payment.netAmountReceived,
                              ),
                              document.currency,
                            )}
                          </td>

                          <td className="px-4 py-3 text-muted-foreground">
                            {payment.reference ??
                              "—"}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* ====================================================
            FOOTER
        ==================================================== */}

        <div className="flex items-center justify-between border-t border-border bg-card px-6 py-4">
          <div className="text-xs text-muted-foreground">
            Last updated{" "}
            {formatDate(
              (
                document.original as any
              ).updatedAt ??
                (
                  document.original as any
                ).createdAt,
            )}
          </div>

          <Button
            variant="outline"
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   PAYMENT STATUS BANNER
============================================================ */

function PaymentStatusBanner({
  status,
  totalPaid,
  outstanding,
  total,
  currency,
}: {
  status: PaymentStatus;
  totalPaid: number;
  outstanding: number;
  total: number;
  currency: string;
}) {
  if (status === "PAID") {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />

        <div>
          <p className="font-semibold text-emerald-600">
            Fully Paid
          </p>

          <p className="mt-1 text-sm text-emerald-600/80">
            {formatMoney(
              totalPaid,
              currency,
            )}{" "}
            paid against{" "}
            {formatMoney(
              total,
              currency,
            )}
            .
          </p>
        </div>
      </div>
    );
  }

  if (
    status ===
    "PARTIALLY_PAID"
  ) {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-blue-500/30 bg-blue-500/10 p-4">
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />

        <div>
          <p className="font-semibold text-blue-600">
            Partially Paid
          </p>

          <p className="mt-1 text-sm text-blue-600/80">
            {formatMoney(
              totalPaid,
              currency,
            )}{" "}
            paid.{" "}
            <strong>
              {formatMoney(
                outstanding,
                currency,
              )}{" "}
              remains outstanding.
            </strong>
          </p>
        </div>
      </div>
    );
  }

  if (
    status ===
    "OVERPAID"
  ) {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />

        <div>
          <p className="font-semibold text-destructive">
            Payment Data Error
          </p>

          <p className="mt-1 text-sm text-destructive/80">
            Recorded payments exceed the document
            total. New payments are blocked.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-5 flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
      <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />

      <div>
        <p className="font-semibold text-foreground">
          Not Paid
        </p>

        <p className="mt-1 text-sm text-muted-foreground">
          No payments have been recorded.
          Outstanding:
          {" "}
          <strong>
            {formatMoney(
              outstanding,
              currency,
            )}
          </strong>
        </p>
      </div>
    </div>
  );
}

/* ============================================================
   LIFECYCLE
============================================================ */

function Lifecycle({
  document,
  paymentStatus,
}: {
  document: TrackingDocument;
  paymentStatus: PaymentStatus;
}) {
  const steps = [
    {
      label: "Created",
      complete: true,
      date: document.date,
    },
    {
      label: "Sent",
      complete:
        Boolean(
          document.sentDate,
        ),
      date:
        document.sentDate,
    },
    {
      label: "SAP Posted",
      complete:
        document.posted,
      date:
        document.posted
          ? "Posted"
          : undefined,
    },
    {
      label: "Payment",
      complete:
        paymentStatus ===
          "PARTIALLY_PAID" ||
        paymentStatus ===
          "PAID",
      date:
        paymentStatus ===
          "PARTIALLY_PAID"
          ? "Partial"
          : paymentStatus ===
              "PAID"
            ? "Paid"
            : undefined,
    },
    {
      label: "Paid",
      complete:
        paymentStatus ===
        "PAID",
      date:
        paymentStatus ===
        "PAID"
          ? "Complete"
          : undefined,
    },
  ];

  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-[650px] items-start">
        {steps.map(
          (step, index) => (
            <div
              key={step.label}
              className="flex flex-1 items-start"
            >
              <div className="flex flex-col items-center">
                <div
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-full border-2",
                    step.complete
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground/50",
                  )}
                >
                  {step.complete ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-border" />
                  )}
                </div>

                <span className="mt-2 text-xs font-medium text-muted-foreground">
                  {step.label}
                </span>

                {step.date && (
                  <span className="mt-0.5 text-[10px] text-muted-foreground/70">
                    {step.date}
                  </span>
                )}
              </div>

              {index <
                steps.length -
                  1 && (
                <div
                  className={cn(
                    "mt-4 h-0.5 flex-1",
                    steps[
                      index + 1
                    ].complete
                      ? "bg-primary"
                      : "bg-border",
                  )}
                />
              )}
            </div>
          ),
        )}
      </div>

      {document.rejectedDate && (
        <div className="mt-5 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <XCircle className="h-4 w-4" />

          Rejected on{" "}
          {formatDate(
            document.rejectedDate,
          )}

          {document.resubmittedDate && (
            <>
              {" "}
              · Resubmitted on{" "}
              {formatDate(
                document.resubmittedDate,
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   MONEY CARD
============================================================ */

function MoneyCard({
  label,
  amount,
  currency,
  emphasis,
}: {
  label: string;
  amount: number;
  currency: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4",
        emphasis
          ? "border-emerald-500/30 bg-emerald-500/10"
          : "border-border bg-card",
      )}
    >
      <p className="text-xs font-medium text-muted-foreground">
        {label}
      </p>

      <p
        className={cn(
          "mt-2 text-xl font-semibold",
          emphasis
            ? "text-emerald-600"
            : "text-foreground",
        )}
      >
        {formatMoney(
          amount,
          currency,
        )}
      </p>
    </div>
  );
}

/* ============================================================
   DETAIL
============================================================ */

function Detail({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground/70">
        {label}
      </p>

      <p className="mt-1 text-sm font-medium text-foreground">
        {value || "—"}
      </p>
    </div>
  );
}

/* ============================================================
   TRACKING DATE FIELD
============================================================ */

function TrackingDateField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange?: (
    value: string,
  ) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Label className="text-sm font-medium text-muted-foreground">
        {label}
      </Label>

      <Input
        type="date"
        value={value}
        disabled={disabled}
        onChange={(event) =>
          onChange?.(
            event.target.value,
          )
        }
        className="w-44"
      />
    </div>
  );
}

/* ============================================================
   EDITABLE VALUE
============================================================ */

function EditableValue({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (
    value: string,
  ) => void;
}) {
  const [localValue, setLocalValue] =
    useState(value);

  return (
    <div>
      <Label className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>

      <div className="mt-1 flex gap-2">
        <Input
          value={localValue}
          onChange={(event) =>
            setLocalValue(
              event.target.value,
            )
          }
          placeholder={`Enter ${label.toLowerCase()}`}
        />

        <Button
          size="icon"
          variant="outline"
          onClick={() =>
            onSave(localValue)
          }
        >
          <Check className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

/* ============================================================
   FORM FIELD
============================================================ */

function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>

      <div className="mt-1">
        {children}
      </div>
    </div>
  );
}