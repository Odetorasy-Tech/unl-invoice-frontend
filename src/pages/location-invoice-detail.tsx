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

  // bankAccountSnapshot is a point-in-time copy of the paying account, taken
  // when this invoice (or this split row) was created — it stays accurate
  // even if the account is later edited or deactivated in Settings.
  const bankSnapshot = invoice.bankAccountSnapshot as
    | { bankName?: string; accountNumber?: string }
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

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20 relative">
      <div className="overflow-hidden absolute w-0 h-0 opacity-0">
        <div ref={printRef} className="w-[210mm]">
          <LocationInvoiceTemplate invoice={invoice} />
        </div>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4">
          <Button variant="outline" size="icon" onClick={() => setLocation("/invoices")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight flex flex-wrap items-center gap-2 sm:gap-3">
              {invoice.invoiceNumber}
              {invoice.posted ? (
                <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 border-blue-200">
                  Posted
                </Badge>
              ) : (
                <Badge variant="outline">Draft</Badge>
              )}
              {invoice.paid && (
                <Badge className="bg-green-100 text-green-800 hover:bg-green-100 border-green-200">
                  Paid
                </Badge>
              )}
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Created {format(new Date(invoice.createdAt), "MMM dd, yyyy")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setLocation(`/location-invoices/${id}/edit`)}>
            <Edit className="mr-2 h-4 w-4" /> Edit
          </Button>
          <Button onClick={() => window.open(`/location-invoices/${id}/print`, "_blank")}>
            <Printer className="mr-2 h-4 w-4" /> Print Preview
          </Button>
          {invoice.splitBatchId && (
            <>
              <Button variant="outline" onClick={() => setEmailOpen(true)}>
                <Mail className="mr-2 h-4 w-4" />
                {splitSiblings.length > 0 ? `Email all ${splitSiblings.length + 1}` : "Email"}
              </Button>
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
            </>
          )}
        </div>
      </div>

      {/* ── Secondary nav row: Prev/Next within the same Location ── */}
      <div className="flex items-center gap-2 -mt-2">
        {prevInvoice ? (
          <Link href={`/location-invoices/${prevInvoice.id}`}>
            <Button variant="ghost" size="sm" className="text-muted-foreground">
              <ChevronLeft className="mr-1 h-3.5 w-3.5" />
              Prev
            </Button>
          </Link>
        ) : (
          <Button variant="ghost" size="sm" disabled className="text-muted-foreground opacity-50 cursor-not-allowed">
            <ChevronLeft className="mr-1 h-3.5 w-3.5" />
            Prev
          </Button>
        )}

        {nextInvoice ? (
          <Link href={`/location-invoices/${nextInvoice.id}`}>
            <Button variant="ghost" size="sm" className="text-muted-foreground">
              Next
              <ChevronRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </Link>
        ) : (
          <Button variant="ghost" size="sm" disabled className="text-muted-foreground opacity-50 cursor-not-allowed">
            Next
            <ChevronRight className="ml-1 h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader className="border-b bg-muted/20">
              <CardTitle>Location Invoice Summary</CardTitle>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Date</div>
                  <div className="font-medium break-words">
                    {format(new Date(invoice.invoiceDate), "MMM dd, yyyy")}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Kind</div>
                  <div className="font-medium break-words">
                    {invoice.kind === "RIG_RATE" ? "Rig Rate" : "Catering"}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Location</div>
                  <div className="font-medium break-words">{invoice.locationName}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Client</div>
                  <div className="font-medium break-words">{invoice.clientName}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Period</div>
                  <div className="font-medium break-words">{invoice.period}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Currency</div>
                  <div className="font-medium break-words">{cur}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Prepared By</div>
                  <div className="font-medium break-words">{invoice.preparedBy || "—"}</div>
                  {invoice.preparedByPosition && (
                    <div className="text-xs text-muted-foreground break-words">{invoice.preparedByPosition}</div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b bg-muted/20">
              <CardTitle>Line Items</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                {invoice.kind === "RIG_RATE" ? (
                  <table className="block w-full text-sm md:table">
                    <thead className="hidden bg-muted/50 font-medium md:table-header-group">
                      <tr>
                        <th className="p-4 text-left w-16">S/N</th>
                        <th className="p-4 text-left">Rate</th>
                        <th className="p-4 text-right">Days</th>
                        <th className="p-4 text-right">Daily Rate</th>
                        <th className="p-4 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="block divide-y md:table-row-group">
                      {(invoice.rateLines ?? []).map((item, idx) => (
                        <tr key={idx} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 p-4 hover:bg-muted/20 md:table-row md:p-0">
                          <td className="hidden text-muted-foreground md:table-cell md:p-4">{idx + 1}</td>
                          <td className="col-span-2 md:table-cell md:p-4">
                            {item.rateName}
                            <span className="text-xs text-muted-foreground block">
                              {item.companySharePercent}% company share
                            </span>
                          </td>
                          <td className="text-left text-xs text-muted-foreground md:table-cell md:p-4 md:text-right md:text-sm md:text-foreground"><span className="md:hidden">{item.billableDays} days × {item.dailyRate.toLocaleString()}</span><span className="hidden md:inline">{item.billableDays}</span></td>
                          <td className="hidden md:table-cell md:p-4 md:text-right">
                            {item.dailyRate.toLocaleString()}
                          </td>
                          <td className="text-right font-medium md:table-cell md:p-4">
                            {item.amount.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="block w-full text-sm md:table">
                    <thead className="hidden bg-muted/50 font-medium md:table-header-group">
                      <tr>
                        <th className="p-4 text-left w-16">S/N</th>
                        <th className="p-4 text-left">Category</th>
                        <th className="p-4 text-right">Qty</th>
                        <th className="p-4 text-right">Unit Price</th>
                        <th className="p-4 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="block divide-y md:table-row-group">
                      {(invoice.cateringLines ?? []).map((item, idx) => (
                        <tr key={idx} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 p-4 hover:bg-muted/20 md:table-row md:p-0">
                          <td className="hidden text-muted-foreground md:table-cell md:p-4">{idx + 1}</td>
                          <td className="col-span-2 md:table-cell md:p-4">
                            {CATERING_LABELS[item.category] || item.category}
                          </td>
                          <td className="text-left text-xs text-muted-foreground md:table-cell md:p-4 md:text-right md:text-sm md:text-foreground"><span className="md:hidden">{item.quantity} × {item.unitPrice.toLocaleString()}</span><span className="hidden md:inline">{item.quantity}</span></td>
                          <td className="hidden md:table-cell md:p-4 md:text-right">
                            {item.unitPrice.toLocaleString()}
                          </td>
                          <td className="text-right font-medium md:table-cell md:p-4">
                            {item.amount.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="p-4 sm:p-6 bg-muted/5 flex justify-end border-t">
                <div className="w-full sm:w-72 space-y-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Sub Total:</span>
                    <span className="font-medium">
                      {currencySymbol}
                      {invoice.subTotal.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  {isSplit && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        {`${invoice.splitPercent}% Split:`}
                      </span>
                      <span className="font-medium">
                        {currencySymbol}
                        {invoice.splitAmount.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">7.5% VAT:</span>
                    <span className="font-medium">
                      {currencySymbol}
                      {invoice.vat.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  <div className="flex justify-between border-t border-primary/20 pt-3 text-lg">
                    <span className="font-bold">Total:</span>
                    <span className="font-bold">
                      {currencySymbol}
                      {invoice.total.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b bg-muted/20">
              <CardTitle>Total in Words</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-bold">
                {spellCurrency2(
                  invoice.total,
                  cur === "NGN" ? "Naira" : "Dollars",
                  cur === "NGN" ? "Kobo" : "Cents",
                )}
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          {/* ── Read-Only Invoice Lifecycle (SHOW Mode) ── */}
          <Card>
            <CardHeader className="border-b bg-muted/20">
              <CardTitle className="text-lg flex items-center gap-2">
                <Clock className="h-5 w-5 text-muted-foreground" />
                Lifecycle Status
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                Update these dates in the Tracking Center.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-5">
              {/* Sent Status */}
              <PhaseRow
                icon={<Send className="h-4 w-4" />}
                label="Invoice Sent"
                done={!!invoice.sentDate}
                color="blue"
              >
                {invoice.sentDate ? (
                  <p className="text-xs font-medium text-muted-foreground">
                    Sent on {format(parseISO(invoice.sentDate), "MMMM dd, yyyy")}
                  </p>
                ) : (
                  <p className="text-xs italic text-muted-foreground/50">Not sent yet</p>
                )}
                {invoice.sentDate && invoice.dueDate && (
                  <DueDateRow dueDate={invoice.dueDate} paid={invoice.paid} />
                )}
              </PhaseRow>

              {/* Rejected Status */}
              {invoice.rejectedDate && (
                <PhaseRow
                  icon={<XCircle className="h-4 w-4" />}
                  label="Rejected by Client"
                  done={true}
                  color="red"
                >
                  <p className="text-xs font-medium text-muted-foreground">
                    Rejected on {format(parseISO(invoice.rejectedDate), "MMMM dd, yyyy")}
                  </p>
                </PhaseRow>
              )}

              {/* Resubmitted Status */}
              {invoice.resubmittedDate && (
                <PhaseRow
                  icon={<RotateCcw className="h-4 w-4" />}
                  label="Resubmitted"
                  done={true}
                  color="amber"
                >
                  <p className="text-xs font-medium text-muted-foreground">
                    Resubmitted on {format(parseISO(invoice.resubmittedDate), "MMMM dd, yyyy")}
                  </p>
                  {invoice.dueDate && (
                    <DueDateRow dueDate={invoice.dueDate} paid={invoice.paid} label="New due date" />
                  )}
                </PhaseRow>
              )}

              <Separator />

              {/* Payment Status */}
              <PhaseRow
                icon={<CheckCircle2 className="h-4 w-4" />}
                label="Payment Status"
                done={invoice.paid}
                color="green"
              >
                <div className="space-y-2 mt-1">
                  {invoice.paid ? (
                    <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">Fully Paid</Badge>
                  ) : (
                    <Badge variant="outline" className="text-amber-600 bg-amber-50">Pending Payment</Badge>
                  )}
                  {invoice.paymentAdviceNumber && (
                    <p className="text-xs text-muted-foreground">
                      Advice No: <span className="font-mono font-medium text-foreground">{invoice.paymentAdviceNumber}</span>
                    </p>
                  )}
                </div>
              </PhaseRow>

              <div className="mt-4 flex justify-end">
                <Link href="/tracking">
                  <Button variant="link" size="sm" className="text-xs h-auto p-0">
                    Manage Tracking <ExternalLink className="h-3 w-3 ml-1" />
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b bg-muted/20">
              <CardTitle className="text-lg flex items-center gap-2">
                <Wallet className="h-5 w-5 text-muted-foreground" />
                Payment
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              <div>
                <div className="text-sm text-muted-foreground mb-1">
                  {isSplit ? `Paid into (${cur})` : "Bank Account"}
                </div>
                <div className="font-medium break-words">
                  {bankSnapshot?.bankName || "—"}
                  {bankSnapshot?.accountNumber ? ` — ${bankSnapshot.accountNumber}` : ""}
                </div>
              </div>

              {isSplit && (
                <div className="space-y-3 pt-3 border-t">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Payment Split</span>
                    <Badge variant="secondary">
                      {invoice.splitPercent}% · {cur}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This is one bank account's share of the {invoice.locationName}{" "}
                    {cur} total for {invoice.period} — a Location Invoice only ever
                    splits by percentage within a single currency, never across
                    currencies.
                  </p>
                  {splitSiblings.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-muted-foreground">Other splits in this batch:</p>
                      {splitSiblings.map((sib) => (
                        <Link key={sib.id} href={`/location-invoices/${sib.id}`}>
                          <div className="flex items-center justify-between text-xs rounded-md border px-2.5 py-1.5 hover:bg-muted/40 transition-colors">
                            <span className="font-mono">{sib.invoiceNumber}</span>
                            <span className="text-muted-foreground">
                              {sib.splitPercent}% · {sib.currency}
                            </span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b bg-muted/20">
              <CardTitle className="text-lg flex items-center gap-2">
                <Paperclip className="h-5 w-5 text-muted-foreground" />
                Supporting Documents
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              {documents.length === 0 ? (
                <div className="text-center py-6 text-muted-foreground border-2 border-dashed rounded-lg bg-muted/20">
                  <p className="text-sm">No supporting documents yet.</p>
                  <p className="text-xs mt-1">
                    Upload files to include them in the invoice package.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {documents.map((doc, idx) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between p-3 border rounded-lg bg-background hover:bg-muted/10 transition-colors"
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        {doc.contentType === "application/pdf" ? (
                          <FileText className="h-8 w-8 text-red-500 shrink-0" />
                        ) : (
                          <ImageIcon className="h-8 w-8 text-blue-500 shrink-0" />
                        )}
                        <div className="truncate">
                          <p
                            className="text-sm font-medium truncate"
                            title={doc.filename}
                          >
                            {doc.filename}
                          </p>
                          <Badge
                            variant="secondary"
                            className="text-[10px] px-1 py-0"
                          >
                            {doc.contentType.split("/")[1]}
                          </Badge>
                          <DocSizeBadge doc={doc} />
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 ml-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => handleReorder(doc.id, "up")}
                          disabled={idx === 0}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => handleReorder(doc.id, "down")}
                          disabled={idx === documents.length - 1}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDocPendingDelete({ id: doc.id, filename: doc.filename })}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <input
                type="file"
                ref={fileInputRef}
                onChange={handleUpload}
                className="hidden"
                multiple
                accept=".pdf,image/jpeg,image/png"
              />

              <div className="flex flex-col gap-2 pt-2">
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                >
                  {isUploading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Paperclip className="h-4 w-4 mr-2" />
                  )}
                  {isUploading ? "Uploading..." : "Upload Files"}
                </Button>

                <Button
                  className="w-full"
                  onClick={downloadPackage}
                  disabled={isDownloading}
                >
                  {isDownloading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4 mr-2" />
                  )}
                  {isDownloading
                    ? "Generating Package..."
                    : "Download Invoice Package"}
                </Button>

                <DownloadProgressDialog {...dl.dialogProps} />
              </div>
            </CardContent>
          </Card>

          <Card className="border-destructive/20 bg-destructive/5">
            <CardContent className="pt-6">
              <div className="flex items-start justify-between">
                <div className="space-y-1">
                  <h4 className="text-sm font-medium text-destructive">
                    Danger Zone
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Permanently delete this location invoice.
                  </p>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" size="sm">
                      <Trash2 className="h-4 w-4 mr-2" /> Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this location invoice?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete {invoice.invoiceNumber}. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        onClick={handleDelete}
                      >
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <AlertDialog open={!!docPendingDelete} onOpenChange={(open) => !open && setDocPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>
              {docPendingDelete ? `This will permanently delete "${docPendingDelete.filename}". This action cannot be undone.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => docPendingDelete && handleDeleteDoc(docPendingDelete.id)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}