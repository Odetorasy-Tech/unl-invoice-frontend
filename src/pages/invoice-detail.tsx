import { serverPdfOr } from "@/lib/server-pdf";
import { usePageDetail } from "@/lib/page-title";
import { ActivityCard } from "@/components/activity-card";
import { QuickTracking } from "@/components/tracking/quick-tracking";
import { DocumentFlowCard } from "@/components/document-flow";
import { RejectDialog, isOpenRejection } from "@/components/reject-dialog";
import { DocSizeBadge } from "@/components/doc-size-badge";
import { apiUrl } from "@/api-client";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { Copy, Mail } from "lucide-react";
import { SendEmailDialog } from "@/components/send-email-dialog";
import { ProformaPanel } from "@/components/proforma-panel";
import { EmailHistory } from "@/components/email-history";
import { SapChoicesCard } from "@/components/sap-choices-card";
import { PfiReconciliationCard } from "@/components/pfi-reconciliation-card";
import { SupportingDocuments, type SupportingDoc } from "@/components/supporting-documents";
import { ConfirmDelete } from "@/components/list/ConfirmDelete";
import {
  AmountHero, DetailBody, DetailCard, DetailHeader, Field, FieldGrid, PrevNext, TextBlock, ToneBadge, TotalsRows,
  daysBetween, deleteBtnClass, dueHint, prettyDate,
} from "@/components/detail-ui";
import { useLocation, useParams, Link } from "wouter";
import { generateInvoicePdfBytes } from "@/lib/generateInvoicePdf";
import { format } from "date-fns";
import { spellCurrency2 } from "@/lib/words";
import {
  ArrowLeft,
  Printer,
  Edit,
  Trash2,
  CheckCircle2,
  FileText,
  Paperclip,
  ArrowUp,
  ArrowDown,
  Image as ImageIcon,
  Download,
  Loader2,
  Send,
  RotateCcw,
  XCircle,
  Clock,
  AlertTriangle,
  ChevronRight,
  ChevronLeft,
  ExternalLink,
  Wallet,
} from "lucide-react";
import { differenceInDays, isPast, parseISO } from "date-fns";

import {
  useGetInvoice,
  useDeleteInvoice,
  getGetInvoiceQueryKey,
  useListInvoiceDocuments,
  useAddInvoiceDocument,
  useReorderInvoiceDocuments,
  useDeleteInvoiceDocument,
  getListInvoiceDocumentsQueryKey,
  useListInvoices,
  useListClients,
  useListUsers,
  customFetch,
} from "@/api-client";
import type { Invoice } from "@/api-client";


import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { DownloadProgressDialog, useDownloadProgress } from "@/components/DownloadProgressDialog";
import { buildPackage, saveBlob } from "@/lib/package-download";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

const colorMap = {
  blue: {
    bg: "bg-blue-100 dark:bg-blue-500/15",
    text: "text-blue-600",
    border: "border-blue-200",
    dot: "bg-blue-500",
  },
  red: {
    bg: "bg-red-100 dark:bg-red-500/15",
    text: "text-red-600",
    border: "border-red-200",
    dot: "bg-red-500",
  },
  amber: {
    bg: "bg-amber-100 dark:bg-amber-500/15",
    text: "text-amber-600",
    border: "border-amber-200",
    dot: "bg-amber-500",
  },
  green: {
    bg: "bg-green-100 dark:bg-green-500/15",
    text: "text-green-700",
    border: "border-green-200",
    dot: "bg-green-500",
  },
};

function PhaseRow({
  icon,
  label,
  done,
  color,
  optional,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  done: boolean;
  color: keyof typeof colorMap;
  optional?: boolean;
  children: React.ReactNode;
}) {
  const c = colorMap[color];
  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center pt-0.5">
        <div
          className={`rounded-full p-1.5 shrink-0 ${done ? `${c.bg} ${c.text}` : "bg-muted text-muted-foreground"}`}
        >
          {icon}
        </div>
      </div>
      <div className="flex-1 min-w-0 pb-1">
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-sm font-medium">{label}</span>
          {optional && !done && (
            <span className="text-[10px] text-muted-foreground border rounded-full px-1.5 py-0.5">
              optional
            </span>
          )}
          {done && (
            <span className={`text-[10px] font-medium ${c.text}`}>✓ Done</span>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

function DueDateRow({
  dueDate,
  paid,
  label = "Due date",
}: {
  dueDate: string;
  paid: boolean;
  label?: string;
}) {
  const due = parseISO(dueDate);
  const diff = differenceInDays(due, new Date());
  const overdue = isPast(due) && !paid;

  return (
    <div
      className={`flex items-center gap-2 text-xs rounded-md px-2.5 py-1.5 mt-2 w-fit ${overdue ? "bg-red-50 text-red-600 border border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30" : "bg-muted/50 text-muted-foreground"}`}
    >
      {overdue ? (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Clock className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="font-medium">{label}:</span>
      <span>{format(due, "dd MMM yyyy")}</span>
      {!paid && (
        <span className="font-semibold">
          {overdue
            ? `(${Math.abs(diff)}d overdue)`
            : diff === 0
              ? "(today)"
              : `(in ${diff}d)`}
        </span>
      )}
    </div>
  );
}

export default function InvoiceDetail() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [rejectOpen, setRejectOpen] = useState(false);
  const id = Number(params.id);

  // 1. Fetch Current Invoice
  const {
    data: invoice,
    isLoading,
    error,
  } = useGetInvoice(id, {
    query: {
      enabled: !!id,
      queryKey: getGetInvoiceQueryKey(id),
    },
  });

  // 2. Fetch All Invoices to determine the "Next" and "Previous" invoice for this client
  const { data: invoicesResponse } = useListInvoices();
  const { data: clientsResponse } = useListClients();
  const { data: users = [] } = useListUsers();
  const invoicesList: Invoice[] = Array.isArray(invoicesResponse)
    ? invoicesResponse
    : Array.isArray((invoicesResponse as any)?.data)
      ? (invoicesResponse as any).data
      : [];
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const invoiceClientCode = invoice ? clientById.get(invoice.clientId)?.code : undefined;

  const client = invoice ? clientById.get(invoice.clientId) : null;

  const sameClientInvoices = invoicesList
    .filter((inv) => inv.clientId === invoice?.clientId)
    .sort((a, b) => a.id - b.id); // Sort chronologically by ID

  const currentIndex = sameClientInvoices.findIndex((inv) => inv.id === id);
  
  const prevInvoice = 
    currentIndex > 0 
      ? sameClientInvoices[currentIndex - 1] 
      : null;
      
  const nextInvoice =
    currentIndex !== -1 && currentIndex < sameClientInvoices.length - 1
      ? sameClientInvoices[currentIndex + 1]
      : null;

  const deleteInvoice = useDeleteInvoice();

  const { data: documents = [] } = useListInvoiceDocuments(id, {
    query: {
      enabled: !!id,
      queryKey: getListInvoiceDocumentsQueryKey(id),
    },
  });

  const addDocument = useAddInvoiceDocument();
  const reorderDocuments = useReorderInvoiceDocuments();
  const deleteDocument = useDeleteInvoiceDocument();

  const [isUploading, setIsUploading] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const dl = useDownloadProgress("Rendering invoice");
  const isDownloading = dl.isRunning;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = ""; // allow re-picking the same file
    if (picked.length === 0) return;

    setIsUploading(true);
    try {
      // upload in parallel (4 at a time), attach in the order the user picked so sortOrder is stable
      const { uploaded, failed } = await uploadFilesConcurrently(picked);
      await attachDocuments([Number(params.id)], uploaded.map(toDocInput), (invId, data) =>
        addDocument.mutateAsync({ id: invId, data }),
      );
      queryClient.invalidateQueries({ queryKey: getListInvoiceDocumentsQueryKey(Number(params.id)) });
      if (failed.length) {
        toast({ title: `${failed.length} file(s) failed to upload`, description: failed.map((f) => f.file.name).join(", "), variant: "destructive" });
      }
      if (uploaded.length) toast({ title: `${uploaded.length} document(s) uploaded` });
    } catch (err) {
      console.error(err);
      toast({ title: "Upload failed", variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  const handleReorder = async (docId: number, direction: "up" | "down") => {
    const currentIndex = documents.findIndex((d) => d.id === docId);
    if (currentIndex === -1) return;
    if (direction === "up" && currentIndex === 0) return;
    if (direction === "down" && currentIndex === documents.length - 1) return;

    const newDocs = [...documents];
    const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;

    [newDocs[currentIndex], newDocs[targetIndex]] = [
      newDocs[targetIndex],
      newDocs[currentIndex],
    ];

    const orderedIds = newDocs.map((d) => d.id);
    queryClient.setQueryData(getListInvoiceDocumentsQueryKey(id), newDocs);

    reorderDocuments.mutate(
      { id, data: { orderedIds } },
      {
        onError: () => {
          queryClient.invalidateQueries({
            queryKey: getListInvoiceDocumentsQueryKey(id),
          });
          toast({ title: "Failed to reorder documents", variant: "destructive" });
        },
      },
    );
  };

  const [confirmInvoiceDelete, setConfirmInvoiceDelete] = useState(false);
  const [docPendingDelete, setDocPendingDelete] = useState<{ id: number; filename: string } | null>(null);

  const handleDeleteDoc = async (docId: number) => {
    deleteDocument.mutate(
      { invoiceId: id, documentId: docId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getListInvoiceDocumentsQueryKey(id),
          });
          toast({ title: "Document deleted" });
        },
        onError: () => toast({ title: "Failed to delete document", variant: "destructive" }),
        onSettled: () => setDocPendingDelete(null),
      },
    );
  };

  const downloadPackage = async () => {
    if (!invoice || !client) return;
    await dl.run(async (progress) => {
      const bytes = await buildPackage({
        renderBase: () => serverPdfOr("invoice", invoice.id, () => generateInvoicePdfBytes(invoice, client, users)),
        documents,
        progress,
      });
      return {
        bytes,
        fileName: `${invoice.invoiceNumber}-${invoice.description?.toUpperCase() || invoice.lineItems?.[0]?.description?.toUpperCase() || "PACKAGE"}.pdf`,
      };
    }, saveBlob);
  };

  const handleDelete = () => {
    deleteInvoice.mutate(
      { id },
      {
        onSuccess: () => {
          toast({ title: "Invoice deleted" });
          setLocation("/invoices");
        },
        onError: () => toast({ title: "Failed to delete invoice", variant: "destructive" }),
        onSettled: () => setConfirmInvoiceDelete(false),
      },
    );
  };

  usePageDetail(invoice?.invoiceNumber);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <Skeleton className="h-100 w-full" />
          </div>
          <Skeleton className="h-100 w-full" />
        </div>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="text-center py-20">
        <h2 className="text-2xl font-bold">Invoice Not Found</h2>
        <Button variant="link" onClick={() => setLocation("/")}>
          Return to Dashboard
        </Button>
      </div>
    );
  }

  const currencySymbol = invoice.currency === "NGN" ? "₦" : "$";
  const cur = invoice.currency || "NGN";
  const isProforma = !!(invoice as any).isProforma;
  const money = (n?: number | null) =>
    `${currencySymbol}${Number(n ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // bankAccountSnapshot is a point-in-time copy of the paying account, taken
  // when this invoice (or this split row) was created — it stays accurate
  // even if the account is later edited or deactivated in Settings.
  const bankSnapshot = invoice.bankAccountSnapshot as
    | { bankName?: string; accountNumber?: string; accountName?: string }
    | undefined;

  // A split invoice's own currency/subTotal/total stay denominated in the
  // batch's original currency (e.g. USD) — splitCurrency/splitPercent only
  // describe which currency/account THIS row is routed to, not a converted
  // amount. Sibling rows from the same split share splitBatchId.
  const splitSiblings = invoice.isSplit && invoice.splitBatchId
    ? invoicesList
        .filter((inv) => inv.splitBatchId === invoice.splitBatchId && inv.id !== invoice.id)
        .sort((a, b) => a.id - b.id)
    : [];

  const markupAmount = (invoice as any).markupAmount;
  const serviceLabel = markupAmount != null && Number(markupAmount) > 0
    ? "Service Charge"
    : `${Number(invoice.markupPercent ?? 0)}% Service Charge`;
  const hasService = Number(invoice.serviceCharge || 0) > 0;
  const age = daysBetween(invoice.sentDate, invoice.paid ? (invoice as any).paidDate || null : null);
  const words = spellCurrency2(invoice.total, cur === "NGN" ? "Naira" : "Dollars", cur === "NGN" ? "Kobo" : "Cents");
  const uploadFiles = async (picked: File[]) => {
    if (!picked.length) return;
    await handleUpload({ target: { files: picked, value: "" } } as any);
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 pb-20">
      <DetailHeader
        backHref={isProforma ? "/proformas" : "/invoices"}
        backLabel="Back to invoices"
        title={invoice.invoiceNumber}
        badges={
          <>
            {isProforma ? (
              <ToneBadge tone="violet">Pro forma</ToneBadge>
            ) : invoice.posted ? (
              <ToneBadge tone="blue">Posted</ToneBadge>
            ) : (
              <ToneBadge tone="gray">Not posted</ToneBadge>
            )}
            {!isProforma && (invoice.paid ? <ToneBadge tone="green">Paid</ToneBadge> : <ToneBadge tone="amber">Unpaid</ToneBadge>)}
            {!isProforma && isOpenRejection((invoice as any).rejectedDate, (invoice as any).resubmittedDate) && <ToneBadge tone="red">Rejected</ToneBadge>}
            {invoice.isSplit && <ToneBadge tone="gray">Split {invoice.splitPercent}% · {invoice.splitCurrency}</ToneBadge>}
            {(invoice as any).source === "TRACKER" && <ToneBadge tone="violet">From tracker</ToneBadge>}
          </>
        }
        subtitle={<>{client ? `${client.code} – ${client.name}` : "No client"}</>}
        actions={
          <>
            <Button variant="outline" className="gap-2" onClick={() => window.open(`/invoices/${id}/print`, "_blank")}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button variant="outline" className="gap-2" onClick={() => setLocation(`/invoices/${id}/edit`)}>
              <Edit className="h-4 w-4" /> Edit
            </Button>
            <Button variant="outline" className="gap-2" onClick={() => setLocation(`/invoices/${id}/copy`)}>
              <Copy className="h-4 w-4" /> Copy
            </Button>
            <Button variant="outline" className="gap-2" onClick={() => setEmailOpen(true)}>
              <Mail className="h-4 w-4" /> Email
            </Button>
            <Button className="gap-2" onClick={downloadPackage} disabled={isDownloading}>
              {isDownloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {isDownloading ? "Preparing…" : documents.length ? `Download package (${documents.length + 1})` : "Download"}
            </Button>
            {!isProforma && (
              <Button variant="outline" className="gap-2" onClick={() => setRejectOpen(true)}>
              <XCircle className="h-4 w-4" /> {isOpenRejection((invoice as any).rejectedDate, (invoice as any).resubmittedDate) ? "Resubmit" : "Reject"}
            </Button>
            )}
            <Button variant="outline" className={deleteBtnClass} onClick={() => setConfirmInvoiceDelete(true)}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </>
        }
      />
      <RejectDialog
        target={{ kind: "INVOICE", id: Number(id), number: invoice.invoiceNumber, rejectedDate: (invoice as any).rejectedDate, resubmittedDate: (invoice as any).resubmittedDate }}
        open={rejectOpen}
        onOpenChange={setRejectOpen}
      />
      <SendEmailDialog
        target={{ kind: "invoice", id: Number(id) }}
        open={emailOpen}
        onOpenChange={setEmailOpen}
        title={`Email ${isProforma ? "pro forma" : "invoice"} ${invoice.invoiceNumber}`}
      />

      <PrevNext
        prevHref={prevInvoice ? `/invoices/${prevInvoice.id}` : null}
        nextHref={nextInvoice ? `/invoices/${nextInvoice.id}` : null}
      />

      <DetailBody
        main={
          <>
            <DetailCard title="Details">
              <div className="space-y-6">
                <AmountHero label={isProforma ? "Pro forma total" : "Amount due"} amount={money(invoice.total)} currency={cur} words={`${words} only.`} />
                <FieldGrid>
                  <Field label="Invoice date">{prettyDate(invoice.invoiceDate)}</Field>
                  <Field label="Client" hint={client?.name}>{client?.code || "—"}</Field>
                  <Field label="Type">{invoice.invoiceType === "NON_PO" ? "NON PO" : invoice.invoiceType}</Field>
                  <Field label={invoice.invoiceType === "PO" ? "PO number" : "Ref number"} mono>
                    {invoice.invoiceType === "PO" ? invoice.poNumber || "—" : invoice.nonPoRefNo || "—"}
                  </Field>
                  <Field label="Service entry (SE)" mono>{(invoice as any).seNumber || "—"}</Field>
                  <Field label="Period">{invoice.period || "—"}</Field>
                  <Field label="Rig / well name">{invoice.rigWellName || "—"}</Field>
                  <Field label="Contract no">{invoice.contractNo || "—"}</Field>
                  <Field label="Prepared by" hint={invoice.preparedByPosition || undefined}>{invoice.preparedBy || "—"}</Field>
                  {!isProforma && <Field label="Sent">{prettyDate(invoice.sentDate)}</Field>}
                  {!isProforma && (
                    <Field label="Due date" hint={!invoice.paid && invoice.dueDate ? dueHint(invoice.dueDate) : undefined}>
                      {prettyDate(invoice.dueDate)}
                    </Field>
                  )}
                  {!isProforma && (
                    <Field label={invoice.paid ? "Days to pay" : "Days since sent"}>{age == null ? "—" : `${age} day${age === 1 ? "" : "s"}`}</Field>
                  )}
                  {!isProforma && <Field label="SAP sales order" mono>{invoice.sapSalesOrderNumber || "—"}</Field>}
                  {!isProforma && <Field label="SAP invoice no" mono>{invoice.sapInvoiceNumber || "—"}</Field>}
                  {!isProforma && <Field label="Payment advice" mono>{invoice.paymentAdviceNumber || "—"}</Field>}
                  <Field label="Created">{prettyDate(invoice.createdAt)}</Field>
                  <Field label="Last updated">{prettyDate((invoice as any).updatedAt)}</Field>
                  <Field label="Documents">{documents.length}</Field>
                </FieldGrid>
                <TextBlock label="Description">
                  {invoice.description?.toUpperCase() || invoice.lineItems?.[0]?.description?.toUpperCase() || "No description provided."}
                </TextBlock>
              </div>
            </DetailCard>

            <DetailCard title="Line items" contentClassName="p-0 pt-0">
              <div className="overflow-x-auto">
                <table className="block w-full text-sm md:table">
                  <thead className="hidden bg-muted/40 text-xs font-medium text-muted-foreground md:table-header-group">
                    <tr>
                      <th className="w-16 p-3 text-left">S/N</th>
                      <th className="p-3 text-left">Description</th>
                      <th className="p-3 text-right">Qty</th>
                      <th className="p-3 text-right">Rate</th>
                      <th className="p-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="block divide-y md:table-row-group">
                    {invoice.lineItems.map((item, idx) => (
                      <tr key={idx} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 p-4 md:table-row md:p-0">
                        <td className="hidden text-muted-foreground md:table-cell md:p-3">{item.serialNo}</td>
                        <td className="col-span-2 md:table-cell md:p-3"><span className="mr-1.5 text-muted-foreground md:hidden">{item.serialNo}.</span>{item.description}</td>
                        <td className="text-left text-xs text-muted-foreground md:table-cell md:p-3 md:text-right md:text-sm md:text-foreground"><span className="md:hidden">{item.qty} × {item.rate.toLocaleString()}</span><span className="hidden md:inline">{item.qty}</span></td>
                        <td className="hidden md:table-cell md:p-3 md:text-right">{item.rate.toLocaleString()}</td>
                        <td className="text-right font-medium tabular-nums md:table-cell md:p-3">
                          {item.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t p-4 sm:p-5">
                <TotalsRows
                  rows={[
                    { label: "Sub Total A", value: money(invoice.subTotalA) },
                    ...(hasService || Number(invoice.markupPercent || 0) > 0
                      ? [{ label: serviceLabel, value: money(invoice.serviceCharge) }, { label: "Sub Total B", value: money(invoice.subTotalB), rule: true }]
                      : []),
                    { label: "7.5% VAT", value: money(invoice.vat) },
                    { label: "Total", value: money(invoice.total), strong: true },
                  ]}
                />
              </div>
            </DetailCard>

            {!isProforma && (
              <DetailCard title="Payment">
                <FieldGrid cols={2}>
                  <Field label={invoice.isSplit ? `Paid into (${invoice.splitCurrency})` : "Bank account"} hint={bankSnapshot?.accountName}>
                    {bankSnapshot?.bankName || "—"}
                    {bankSnapshot?.accountNumber ? ` — ${bankSnapshot.accountNumber}` : ""}
                  </Field>
                  <Field label="Status">
                    {invoice.paid ? <ToneBadge tone="green">Fully paid</ToneBadge> : <ToneBadge tone="amber">Pending payment</ToneBadge>}
                  </Field>
                </FieldGrid>
                {invoice.isSplit && (
                  <div className="mt-5 space-y-3 border-t pt-4">
                    <p className="text-xs text-muted-foreground">
                      This invoice is one part of a split. Amounts above reflect this {invoice.splitPercent}% share; the
                      currency shown is this invoice's own billed currency ({cur}), not the payout currency.
                    </p>
                    {splitSiblings.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">Other splits in this batch</p>
                        {splitSiblings.map((sib) => (
                          <Link key={sib.id} href={`/invoices/${sib.id}`}>
                            <div className="flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs transition-colors hover:bg-muted/40">
                              <span className="font-mono">{sib.invoiceNumber}</span>
                              <span className="text-muted-foreground">{sib.splitPercent}% · {sib.splitCurrency}</span>
                            </div>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </DetailCard>
            )}
          </>
        }
        side={
          <>
            {isProforma ? (
              <ProformaPanel invoice={invoice} />
            ) : (
              <DetailCard
                title="Lifecycle"
                icon={<Clock className="h-4 w-4 text-muted-foreground" />}
                description="Sent, rejected and SAP dates."
              >
                <div className="space-y-5">
                  <PhaseRow icon={<Send className="h-4 w-4" />} label="Invoice sent" done={!!invoice.sentDate} color="blue">
                    {invoice.sentDate ? (
                      <p className="text-xs font-medium text-muted-foreground">Sent on {prettyDate(invoice.sentDate)}</p>
                    ) : (
                      <p className="text-xs italic text-muted-foreground/60">Not sent yet</p>
                    )}
                    {invoice.sentDate && invoice.dueDate && <DueDateRow dueDate={invoice.dueDate} paid={invoice.paid} />}
                  </PhaseRow>
                  {invoice.rejectedDate && (
                    <PhaseRow icon={<XCircle className="h-4 w-4" />} label="Rejected by client" done color="red">
                      <p className="text-xs font-medium text-muted-foreground">Rejected on {prettyDate(invoice.rejectedDate)}</p>
                    </PhaseRow>
                  )}
                  {invoice.resubmittedDate && (
                    <PhaseRow icon={<RotateCcw className="h-4 w-4" />} label="Resubmitted" done color="amber">
                      <p className="text-xs font-medium text-muted-foreground">Resubmitted on {prettyDate(invoice.resubmittedDate)}</p>
                      {invoice.dueDate && <DueDateRow dueDate={invoice.dueDate} paid={invoice.paid} label="New due date" />}
                    </PhaseRow>
                  )}
                  <PhaseRow icon={<FileText className="h-4 w-4" />} label="Posted to SAP" done={!!invoice.posted} color="blue">
                    <p className="text-xs text-muted-foreground">
                      SO <span className="font-mono font-medium text-foreground">{invoice.sapSalesOrderNumber || "—"}</span>
                      {" · "}Inv <span className="font-mono font-medium text-foreground">{invoice.sapInvoiceNumber || "—"}</span>
                    </p>
                  </PhaseRow>
                  <PhaseRow icon={<CheckCircle2 className="h-4 w-4" />} label="Paid" done={invoice.paid} color="green">
                    {invoice.paid ? (
                      <p className="text-xs text-muted-foreground">
                        Knocked off{invoice.paymentAdviceNumber ? <> · advice <span className="font-mono font-medium text-foreground">{invoice.paymentAdviceNumber}</span></> : null}
                      </p>
                    ) : (
                      <p className="text-xs italic text-muted-foreground/60">
                        Not paid yet{invoice.paymentAdviceNumber ? ` · advice ${invoice.paymentAdviceNumber} logged, waiting for the money` : ""}
                      </p>
                    )}
                  </PhaseRow>
                  <div className="flex justify-end">
                    <QuickTracking kind="invoice" record={invoice} />
                  </div>
                </div>
              </DetailCard>
            )}

            {/* a pro forma is never posted to SAP (its SAP details 404): show the card once it is an invoice */}
            {!isProforma && <SapChoicesCard docType="INVOICE" id={Number(id)} posted={!!invoice.posted} />}
            <PfiReconciliationCard invoiceId={Number(id)} />
            <DocumentFlowCard kind="INVOICE" id={Number(id)} />
            <ActivityCard kind="invoice" id={Number(id)} />

            <SupportingDocuments
              documents={documents as SupportingDoc[]}
              uploading={isUploading}
              onUpload={uploadFiles}
              onMove={handleReorder}
              onDelete={(doc) => setDocPendingDelete({ id: doc.id, filename: doc.filename })}
              description="Print uses the invoice only. Download package merges these files after it."
            />

            <EmailHistory documentType="INVOICE" documentId={Number(id)} onResend={() => setEmailOpen(true)} />
          </>
        }
      />

      <DownloadProgressDialog {...dl.dialogProps} />

      <ConfirmDelete
        noun={isProforma ? "pro forma" : "invoice"}
        label={confirmInvoiceDelete ? invoice.invoiceNumber : null}
        pending={deleteInvoice.isPending}
        onConfirm={handleDelete}
        onCancel={() => setConfirmInvoiceDelete(false)}
      />
      <ConfirmDelete
        noun="document"
        label={docPendingDelete?.filename ?? null}
        pending={deleteDocument.isPending}
        onConfirm={() => docPendingDelete && handleDeleteDoc(docPendingDelete.id)}
        onCancel={() => setDocPendingDelete(null)}
      />
    </div>
  );
}
