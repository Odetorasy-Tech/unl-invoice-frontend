import { DocumentFlowCard } from "@/components/document-flow";
import { DocSizeBadge } from "@/components/doc-size-badge";
import { apiUrl } from "@/api-client";
import { useLocation, useParams, Link } from "wouter";
import { generateLocationInvoicePdfBytes } from "@/lib/generateLocationInvoicePdf";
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
  Mail,
} from "lucide-react";
import { SendEmailDialog } from "@/components/send-email-dialog";
import { EmailHistory } from "@/components/email-history";
import { SapChoicesCard } from "@/components/sap-choices-card";
import { SupportingDocuments, type SupportingDoc } from "@/components/supporting-documents";
import { ConfirmDelete } from "@/components/list/ConfirmDelete";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import {
  AmountHero, DetailBody, DetailCard, DetailHeader, Field, FieldGrid, PrevNext, ToneBadge, TotalsRows,
  daysBetween, deleteBtnClass, dueHint, prettyDate,
} from "@/components/detail-ui";
import { differenceInDays, isPast, parseISO } from "date-fns";

import {
  useGetLocationInvoice,
  useDeleteLocationInvoice,
  getGetLocationInvoiceQueryKey,
  useListLocationInvoiceDocuments,
  useAddLocationInvoiceDocument,
  useReorderLocationInvoiceDocuments,
  useDeleteLocationInvoiceDocument,
  getListLocationInvoiceDocumentsQueryKey,
  useListLocationInvoices,
  useListClients,
  useListUsers,
  customFetch,
} from "@/api-client";
import type { LocationInvoice } from "@/api-client";

import { LocationInvoiceTemplate } from "@/components/LocationInvoiceTemplate";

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

const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: "Extra breakfast",
  EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
  FULL_ACCOMMODATION: "Full accommodation",
  ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
};

const colorMap = {
  blue: {
    bg: "bg-blue-100",
    text: "text-blue-600",
    border: "border-blue-200",
    dot: "bg-blue-500",
  },
  red: {
    bg: "bg-red-100",
    text: "text-red-600",
    border: "border-red-200",
    dot: "bg-red-500",
  },
  amber: {
    bg: "bg-amber-100",
    text: "text-amber-600",
    border: "border-amber-200",
    dot: "bg-amber-500",
  },
  green: {
    bg: "bg-green-100",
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
      className={`flex items-center gap-2 text-xs rounded-md px-2.5 py-1.5 mt-2 w-fit ${overdue ? "bg-red-50 text-red-600 border border-red-200" : "bg-muted/50 text-muted-foreground"}`}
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

export default function LocationInvoiceDetail() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const id = Number(params.id);

  // 1. Fetch Current Location Invoice (includes rateLines / cateringLines)
  const {
    data: invoice,
    isLoading,
    error,
  } = useGetLocationInvoice(id, {
    query: {
      enabled: !!id,
      queryKey: getGetLocationInvoiceQueryKey(id),
    },
  });

  // 2. Fetch all Location Invoices to find "Next"/"Previous" and any
  // sibling rows from the same payment-split batch.
  const { data: locInvoicesResponse } = useListLocationInvoices();
  const { data: clientsResponse } = useListClients();
  const { data: users = [] } = useListUsers();
  const invoicesList: LocationInvoice[] = Array.isArray(locInvoicesResponse)
    ? locInvoicesResponse
    : Array.isArray((locInvoicesResponse as any)?.data)
      ? (locInvoicesResponse as any).data
      : [];
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];

  // Prev/Next navigate within the same Location, chronologically by id —
  // the natural sequence for a location's rig-rate/catering invoices.
  const sameLocationInvoices = invoicesList
    .filter((inv) => inv.locationId === invoice?.locationId)
    .sort((a, b) => a.id - b.id);

  const currentIndex = sameLocationInvoices.findIndex((inv) => inv.id === id);

  const prevInvoice =
    currentIndex > 0 ? sameLocationInvoices[currentIndex - 1] : null;

  const nextInvoice =
    currentIndex !== -1 && currentIndex < sameLocationInvoices.length - 1
      ? sameLocationInvoices[currentIndex + 1]
      : null;

  const deleteInvoice = useDeleteLocationInvoice();

  const { data: documents = [] } = useListLocationInvoiceDocuments(id, {
    query: {
      enabled: !!id,
      queryKey: getListLocationInvoiceDocumentsQueryKey(id),
    },
  });

  const addDocument = useAddLocationInvoiceDocument();
  const reorderDocuments = useReorderLocationInvoiceDocuments();
  const deleteDocument = useDeleteLocationInvoiceDocument();

  const [isUploading, setIsUploading] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const dl = useDownloadProgress("Rendering invoice");
  const isDownloading = dl.isRunning;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const printRef = useRef<HTMLDivElement>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        let remoteobjectPath = "";
              let uploadSuccess = false;
        
              try {
                const { uploadURL, objectPath } = (await customFetch(apiUrl("/api/storage/uploads/request-url"), {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
                })) as { uploadURL: string; objectPath: string };
        
                const uploadRes = await fetch(uploadURL, {
                  method: "PUT",
                  headers: { "Content-Type": file.type, "x-ms-blob-type": "BlockBlob" },
                  body: file,
                });
        
                  if (uploadRes.ok) {
                    remoteobjectPath = objectPath;
                    uploadSuccess = true;
                  }
                }
               catch (remoteErr) {
                console.warn("Presigned URL upload unavailable, attempting local fallback...");
              }
        
              if (!uploadSuccess) {
                const formData = new FormData();
                formData.append("file", file);
                formData.append("name", file.name);
                formData.append("contentType", file.type);
        
                const localRes = await fetch(apiUrl("/api/storage/local-objects"), { method: "POST", credentials: "include", body: formData });
                if (!localRes.ok) {
                  throw new Error(`Failed to upload ${file.name} to both remote and local storage`);
                }
                const localData = await localRes.json();
                remoteobjectPath = localData.objectPath;
                uploadSuccess = true;
              }

        if (!uploadSuccess) {
          throw new Error(`Failed to upload ${file.name} to both remote and local storage`);
        }

        await addDocument.mutateAsync({
          id: Number(params.id),
          data: { objectPath:remoteobjectPath, filename: file.name, contentType: file.type },
        });
      }

      queryClient.invalidateQueries({
        queryKey: getListLocationInvoiceDocumentsQueryKey(Number(params.id)),
      });
      toast({ title: "Documents uploaded successfully" });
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
    queryClient.setQueryData(getListLocationInvoiceDocumentsQueryKey(id), newDocs);

    reorderDocuments.mutate(
      { id, data: { orderedIds } },
      {
        onError: () => {
          queryClient.invalidateQueries({
            queryKey: getListLocationInvoiceDocumentsQueryKey(id),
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
      { locationInvoiceId: id, documentId: docId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getListLocationInvoiceDocumentsQueryKey(id),
          });
          toast({ title: "Document deleted" });
        },
        onError: () => toast({ title: "Failed to delete document", variant: "destructive" }),
        onSettled: () => setDocPendingDelete(null),
      },
    );
  };

  const downloadPackage = async () => {
    if (!invoice || clients.length === 0) return;
    await dl.run(async (progress) => {
      const bytes = await buildPackage({
        renderBase: () => generateLocationInvoicePdfBytes(invoice, clients, users),
        documents,
        progress,
      });
      return {
        bytes,
        fileName: `${invoice.invoiceNumber}-${invoice.locationName} ${invoice.kind} FOR ${invoice.period}.pdf`,
      };
    }, saveBlob);
  };

  const handleDelete = () => {
    deleteInvoice.mutate(
      { id },
      {
        onSuccess: () => {
          toast({ title: "Location invoice deleted" });
          setLocation("/invoices");
        },
        onError: () => toast({ title: "Failed to delete invoice", variant: "destructive" }),
        onSettled: () => setConfirmInvoiceDelete(false),
      },
    );
  };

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
        <h2 className="text-2xl font-bold">Location Invoice Not Found</h2>
        <Button variant="link" onClick={() => setLocation("/invoices")}>
          Return to Dashboard
        </Button>
      </div>
    );
  }

  const currencySymbol = invoice.currency === "NGN" ? "₦" : "$";
  const cur = invoice.currency || "NGN";
  const money = (n?: number | null) =>
    `${currencySymbol}${Number(n ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // bankAccountSnapshot is a point-in-time copy of the paying account, taken
  // when this invoice (or this split row) was created — it stays accurate
  // even if the account is later edited or deactivated in Settings.
  const bankSnapshot = invoice.bankAccountSnapshot as
    | { bankName?: string; accountNumber?: string; accountName?: string }
    | undefined;

  // A Location Invoice is only ever percentage-split within a single
  // currency (never a currency conversion) — splitPercent is 100 for a
  // non-split invoice. Sibling rows from the same split batch share
  // splitBatchId.
  const isSplit = invoice.splitPercent !== 100;
  const splitSiblings = invoice.splitBatchId
    ? invoicesList
        .filter((inv) => inv.splitBatchId === invoice.splitBatchId && inv.id !== invoice.id)
        .sort((a, b) => a.id - b.id)
    : [];
  const clientCode = clients.find((c) => c.id === invoice.clientId)?.code;
  const age = daysBetween(invoice.sentDate, invoice.paid ? (invoice as any).paidDate || null : null);
  const words = spellCurrency2(invoice.total, cur === "NGN" ? "Naira" : "Dollars", cur === "NGN" ? "Kobo" : "Cents");
  const lineCount = invoice.kind === "RIG_RATE" ? (invoice.rateLines ?? []).length : (invoice.cateringLines ?? []).length;
  const uploadFiles = async (picked: File[]) => {
    if (!picked.length) return;
    setIsUploading(true);
    try {
      const { uploaded, failed } = await uploadFilesConcurrently(picked);
      await attachDocuments([id], uploaded.map(toDocInput), (invId, data) => addDocument.mutateAsync({ id: invId, data }));
      queryClient.invalidateQueries({ queryKey: getListLocationInvoiceDocumentsQueryKey(id) });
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

  const thCls = "p-3";
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 pb-20">
      <div className="absolute h-0 w-0 overflow-hidden opacity-0">
        <div ref={printRef} className="w-[210mm]">
          <LocationInvoiceTemplate invoice={invoice} />
        </div>
      </div>

      <DetailHeader
        backHref="/invoices"
        backLabel="Back to location invoices"
        title={invoice.invoiceNumber}
        badges={
          <>
            {invoice.posted ? <ToneBadge tone="blue">Posted</ToneBadge> : <ToneBadge tone="gray">Not posted</ToneBadge>}
            {invoice.paid ? <ToneBadge tone="green">Paid</ToneBadge> : <ToneBadge tone="amber">Unpaid</ToneBadge>}
            <ToneBadge tone="gray">{invoice.kind === "RIG_RATE" ? "Rig rate" : "Catering"}</ToneBadge>
            {isSplit && <ToneBadge tone="gray">Split {invoice.splitPercent}%</ToneBadge>}
          </>
        }
        subtitle={<>{clientCode ? `${clientCode} – ` : ""}{invoice.clientName || "No client"} · {invoice.locationName}</>}
        actions={
          <>
            <Button variant="outline" className="gap-2" onClick={() => window.open(`/location-invoices/${id}/print`, "_blank")}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button variant="outline" className="gap-2" onClick={() => setLocation(`/location-invoices/${id}/edit`)}>
              <Edit className="h-4 w-4" /> Edit
            </Button>
            {invoice.splitBatchId && (
              <Button variant="outline" className="gap-2" onClick={() => setEmailOpen(true)}>
                <Mail className="h-4 w-4" />
                {splitSiblings.length > 0 ? `Email all ${splitSiblings.length + 1}` : "Email"}
              </Button>
            )}
            <Button className="gap-2" onClick={downloadPackage} disabled={isDownloading}>
              {isDownloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {isDownloading ? "Preparing…" : documents.length ? `Download package (${documents.length + 1})` : "Download"}
            </Button>
            <Button variant="outline" className={deleteBtnClass} onClick={() => setConfirmInvoiceDelete(true)}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </>
        }
      />
      {invoice.splitBatchId && (
        <SendEmailDialog
          target={{ kind: "location-batch", splitBatchId: invoice.splitBatchId }}
          open={emailOpen}
          onOpenChange={setEmailOpen}
          title={
            splitSiblings.length > 0
              ? `Email ${[invoice, ...splitSiblings].map((i) => i.invoiceNumber).join(" + ")} together`
              : `Email invoice ${invoice.invoiceNumber}`
          }
        />
      )}

      <PrevNext
        prevHref={prevInvoice ? `/location-invoices/${prevInvoice.id}` : null}
        nextHref={nextInvoice ? `/location-invoices/${nextInvoice.id}` : null}
      />

      <DetailBody
        main={
          <>
            <DetailCard title="Details">
              <div className="space-y-6">
                <AmountHero label="Amount due" amount={money(invoice.total)} currency={cur} words={`${words} only.`} />
                <FieldGrid>
                  <Field label="Invoice date">{prettyDate(invoice.invoiceDate)}</Field>
                  <Field label="Client" hint={invoice.clientName}>{clientCode || "—"}</Field>
                  <Field label="Location">{invoice.locationName || "—"}</Field>
                  <Field label="Kind">{invoice.kind === "RIG_RATE" ? "Rig rate" : "Catering"}</Field>
                  <Field label="Period">{invoice.period || "—"}</Field>
                  <Field label="Currency">{cur}</Field>
                  <Field label="PO number" mono>{invoice.poNumber || "—"}</Field>
                  <Field label="Service entry (SE)" mono>{invoice.seNumber || "—"}</Field>
                  <Field label="Prepared by" hint={invoice.preparedByPosition || undefined}>{invoice.preparedBy || "—"}</Field>
                  <Field label="Sent">{prettyDate(invoice.sentDate)}</Field>
                  <Field label="Due date" hint={!invoice.paid && invoice.dueDate ? dueHint(invoice.dueDate) : undefined}>{prettyDate(invoice.dueDate)}</Field>
                  <Field label={invoice.paid ? "Days to pay" : "Days since sent"}>{age == null ? "—" : `${age} day${age === 1 ? "" : "s"}`}</Field>
                  <Field label="SAP sales order" mono>{(invoice as any).sapSalesOrderNumber || "—"}</Field>
                  <Field label="Payment advice" mono>{invoice.paymentAdviceNumber || "—"}</Field>
                  <Field label="Lines">{lineCount}</Field>
                  <Field label="Created">{prettyDate(invoice.createdAt)}</Field>
                  <Field label="Last updated">{prettyDate(invoice.updatedAt)}</Field>
                  <Field label="Documents">{documents.length}</Field>
                </FieldGrid>
              </div>
            </DetailCard>

            <DetailCard title="Line items" contentClassName="p-0 pt-0">
              <div className="overflow-x-auto">
                {invoice.kind === "RIG_RATE" ? (
                  <table className="block w-full text-sm md:table">
                    <thead className="hidden bg-muted/40 text-xs font-medium text-muted-foreground md:table-header-group">
                      <tr>
                        <th className={`${thCls} w-16 text-left`}>S/N</th>
                        <th className={`${thCls} text-left`}>Rate</th>
                        <th className={`${thCls} text-right`}>Days</th>
                        <th className={`${thCls} text-right`}>Daily rate</th>
                        <th className={`${thCls} text-right`}>Amount</th>
                      </tr>
                    </thead>
                    <tbody className="block divide-y md:table-row-group">
                      {(invoice.rateLines ?? []).map((item, idx) => (
                        <tr key={idx} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 p-4 md:table-row md:p-0">
                          <td className="hidden text-muted-foreground md:table-cell md:p-3">{idx + 1}</td>
                          <td className="col-span-2 md:table-cell md:p-3">
                            {item.rateName}
                            <span className="block text-xs text-muted-foreground">{item.companySharePercent}% company share</span>
                          </td>
                          <td className="text-left text-xs text-muted-foreground md:table-cell md:p-3 md:text-right md:text-sm md:text-foreground"><span className="md:hidden">{item.billableDays} days × {item.dailyRate.toLocaleString()}</span><span className="hidden md:inline">{item.billableDays}</span></td>
                          <td className="hidden md:table-cell md:p-3 md:text-right">{item.dailyRate.toLocaleString()}</td>
                          <td className="text-right font-medium tabular-nums md:table-cell md:p-3">
                            {item.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="block w-full text-sm md:table">
                    <thead className="hidden bg-muted/40 text-xs font-medium text-muted-foreground md:table-header-group">
                      <tr>
                        <th className={`${thCls} w-16 text-left`}>S/N</th>
                        <th className={`${thCls} text-left`}>Category</th>
                        <th className={`${thCls} text-right`}>Qty</th>
                        <th className={`${thCls} text-right`}>Unit price</th>
                        <th className={`${thCls} text-right`}>Amount</th>
                      </tr>
                    </thead>
                    <tbody className="block divide-y md:table-row-group">
                      {(invoice.cateringLines ?? []).map((item, idx) => (
                        <tr key={idx} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 p-4 md:table-row md:p-0">
                          <td className="hidden text-muted-foreground md:table-cell md:p-3">{idx + 1}</td>
                          <td className="col-span-2 md:table-cell md:p-3">{CATERING_LABELS[item.category] || item.category}</td>
                          <td className="text-left text-xs text-muted-foreground md:table-cell md:p-3 md:text-right md:text-sm md:text-foreground"><span className="md:hidden">{item.quantity} × {item.unitPrice.toLocaleString()}</span><span className="hidden md:inline">{item.quantity}</span></td>
                          <td className="hidden md:table-cell md:p-3 md:text-right">{item.unitPrice.toLocaleString()}</td>
                          <td className="text-right font-medium tabular-nums md:table-cell md:p-3">
                            {item.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div className="border-t p-4 sm:p-5">
                <TotalsRows
                  rows={[
                    { label: "Sub Total", value: money(invoice.subTotal) },
                    ...(isSplit ? [{ label: `${invoice.splitPercent}% Split`, value: money(invoice.splitAmount) }] : []),
                    { label: "7.5% VAT", value: money(invoice.vat) },
                    { label: "Total", value: money(invoice.total), strong: true },
                  ]}
                />
              </div>
            </DetailCard>

            <DetailCard title="Payment">
              <FieldGrid cols={2}>
                <Field label={isSplit ? `Paid into (${cur})` : "Bank account"} hint={bankSnapshot?.accountName}>
                  {bankSnapshot?.bankName || "—"}
                  {bankSnapshot?.accountNumber ? ` — ${bankSnapshot.accountNumber}` : ""}
                </Field>
                <Field label="Status">
                  {invoice.paid ? <ToneBadge tone="green">Fully paid</ToneBadge> : <ToneBadge tone="amber">Pending payment</ToneBadge>}
                </Field>
              </FieldGrid>
              {isSplit && (
                <div className="mt-5 space-y-3 border-t pt-4">
                  <p className="text-xs text-muted-foreground">
                    This is one bank account's share of the {invoice.locationName} {cur} total for {invoice.period}. A
                    location invoice only splits by percentage within one currency, never across currencies.
                  </p>
                  {splitSiblings.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">Other splits in this batch</p>
                      {splitSiblings.map((sib) => (
                        <Link key={sib.id} href={`/location-invoices/${sib.id}`}>
                          <div className="flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs transition-colors hover:bg-muted/40">
                            <span className="font-mono">{sib.invoiceNumber}</span>
                            <span className="text-muted-foreground">{sib.splitPercent}% · {sib.currency}</span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </DetailCard>
          </>
        }
        side={
          <>
            <DetailCard
              title="Lifecycle"
              icon={<Clock className="h-4 w-4 text-muted-foreground" />}
              description="Update these dates in the Tracking Center."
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
                    SO <span className="font-mono font-medium text-foreground">{(invoice as any).sapSalesOrderNumber || "—"}</span>
                  </p>
                </PhaseRow>
                <PhaseRow icon={<CheckCircle2 className="h-4 w-4" />} label="Paid" done={invoice.paid} color="green">
                  {invoice.paymentAdviceNumber ? (
                    <p className="text-xs text-muted-foreground">
                      Advice No: <span className="font-mono font-medium text-foreground">{invoice.paymentAdviceNumber}</span>
                    </p>
                  ) : (
                    <p className="text-xs italic text-muted-foreground/60">{invoice.paid ? "Paid" : "Not paid yet"}</p>
                  )}
                </PhaseRow>
                <div className="flex justify-end">
                  <Link href="/tracking">
                    <Button variant="link" size="sm" className="h-auto p-0 text-xs">
                      Manage tracking <ExternalLink className="ml-1 h-3 w-3" />
                    </Button>
                  </Link>
                </div>
              </div>
            </DetailCard>

            <SapChoicesCard docType="LOCATION_INVOICE" id={id} posted={!!invoice.posted} />
            <DocumentFlowCard kind="LOCATION_INVOICE" id={id} />

            <SupportingDocuments
              documents={documents as SupportingDoc[]}
              uploading={isUploading}
              onUpload={uploadFiles}
              onMove={handleReorder}
              onDelete={(doc) => setDocPendingDelete({ id: doc.id, filename: doc.filename })}
              description="Print uses the invoice only. Download package merges these files after it."
            />

            <EmailHistory documentType="LOCATION_INVOICE" documentId={id} onResend={invoice.splitBatchId ? () => setEmailOpen(true) : undefined} />
          </>
        }
      />

      <DownloadProgressDialog {...dl.dialogProps} />

      <ConfirmDelete
        noun="location invoice"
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
