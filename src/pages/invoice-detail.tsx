import { DocSizeBadge } from "@/components/doc-size-badge";
import { apiUrl } from "@/api-client";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { Copy, Mail } from "lucide-react";
import { SendEmailDialog } from "@/components/send-email-dialog";
import { ProformaPanel } from "@/components/proforma-panel";
import { EmailHistory } from "@/components/email-history";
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

import { InvoiceTemplate } from "@/components/InvoiceTemplate";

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

export default function InvoiceDetail() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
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
  const printRef = useRef<HTMLDivElement>(null);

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
        renderBase: () => generateInvoicePdfBytes(invoice, client, users),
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
          setLocation("/");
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
        <h2 className="text-2xl font-bold">Invoice Not Found</h2>
        <Button variant="link" onClick={() => setLocation("/")}>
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

  // A split invoice's own currency/subTotal/total stay denominated in the
  // batch's original currency (e.g. USD) — splitCurrency/splitPercent only
  // describe which currency/account THIS row is routed to, not a converted
  // amount. Sibling rows from the same split share splitBatchId.
  const splitSiblings = invoice.isSplit && invoice.splitBatchId
    ? invoicesList
        .filter((inv) => inv.splitBatchId === invoice.splitBatchId && inv.id !== invoice.id)
        .sort((a, b) => a.id - b.id)
    : [];

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20 relative">
      <div className="overflow-hidden absolute w-0 h-0 opacity-0">
        <div ref={printRef} className="w-[210mm]">
           <InvoiceTemplate invoice={invoice} />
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
              {(invoice as any).isProforma ? (
                <Badge className="bg-violet-100 text-violet-800 hover:bg-violet-100 border-violet-200">Pro forma</Badge>
              ) : invoice.posted ? (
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
          <Button variant="outline" onClick={() => setLocation(`/invoices/${id}/edit`)}>
            <Edit className="mr-2 h-4 w-4" /> Edit
          </Button>
          <Button variant="outline" onClick={() => setLocation(`/invoices/${id}/copy`)}>
            <Copy className="mr-2 h-4 w-4" /> Copy
          </Button>
          <Button onClick={() => window.open(`/invoices/${id}/print`, "_blank")}>
            <Printer className="mr-2 h-4 w-4" /> Print Preview
          </Button>
          <Button variant="outline" onClick={() => setEmailOpen(true)}>
            <Mail className="mr-2 h-4 w-4" /> Email
          </Button>
          <SendEmailDialog
            target={{ kind: "invoice", id: Number(id) }}
            open={emailOpen}
            onOpenChange={setEmailOpen}
            title={`Email ${(invoice as any).isProforma ? "pro forma" : "invoice"} ${invoice.invoiceNumber}`}
          />
        </div>
      </div>

      {/* ── Secondary nav row: Prev/Next, kept lighter so the eye goes to the invoice, not the navigation ── */}
      <div className="flex items-center gap-2 -mt-2">
        {prevInvoice ? (
          <Link href={`/invoices/${prevInvoice.id}`}>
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
          <Link href={`/invoices/${nextInvoice.id}`}>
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
              <CardTitle>Invoice Summary</CardTitle>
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
                  <div className="text-sm text-muted-foreground mb-1">Type</div>
                  <div className="font-medium break-words">{invoice.invoiceType}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">
                    {invoice.invoiceType === "PO" ? "PO Number" : "Ref Number"}
                  </div>
                  <div className="font-medium break-words">
                    {invoice.invoiceType === "PO"
                      ? invoice.poNumber || "—"
                      : invoice.nonPoRefNo || "—"}
                  </div>
                </div>
                {(invoiceClientCode === "ESSO" || invoiceClientCode === "REN" || invoiceClientCode === "SNEPCO") && invoice.invoiceType === "PO" && (
                  <div className="min-w-0">
                    <div className="text-sm text-muted-foreground mb-1">
                      {invoiceClientCode === "ESSO" ? "SE Number" : "Service Entry"}
                    </div>
                    <div className="font-medium break-words">{(invoice as any).seNumber || "—"}</div>
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Period</div>
                  <div className="font-medium break-words">{invoice.period}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">
                    {invoiceClientCode === "ESSO" || invoiceClientCode === "REN" || invoiceClientCode === "SNEPCO"
                      ? "Well Name"
                      : "Rig/Well Name"}
                  </div>
                  <div className="font-medium break-words">{invoice.rigWellName}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground mb-1">Contract No</div>
                  <div className="font-medium break-words">{invoice.contractNo || "—"}</div>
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
              <CardTitle>Invoice Description</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">
                {invoice.description?.toUpperCase() || invoice.lineItems[0].description?.toUpperCase() || "No description provided."}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b bg-muted/20">
              <CardTitle>Line Items</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="block w-full text-sm md:table">
                  <thead className="hidden bg-muted/50 font-medium md:table-header-group">
                    <tr>
                      <th className="p-4 text-left w-16">S/N</th>
                      <th className="p-4 text-left">Description</th>
                      <th className="p-4 text-right">Qty</th>
                      <th className="p-4 text-right">Rate</th>
                      <th className="p-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="block divide-y md:table-row-group">
                    {invoice.lineItems.map((item, idx) => (
                      <tr key={idx} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 p-4 hover:bg-muted/20 md:table-row md:p-0">
                        <td className="hidden text-muted-foreground md:table-cell md:p-4">{item.serialNo}</td>
                        <td className="col-span-2 md:table-cell md:p-4"><span className="mr-1.5 text-muted-foreground md:hidden">{item.serialNo}.</span>{item.description}</td>
                        <td className="text-left text-xs text-muted-foreground md:table-cell md:p-4 md:text-right md:text-sm md:text-foreground"><span className="md:hidden">{item.qty} × {item.rate.toLocaleString()}</span><span className="hidden md:inline">{item.qty}</span></td>
                        <td className="hidden md:table-cell md:p-4 md:text-right">{item.rate.toLocaleString()}</td>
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
              </div>

              <div className="p-4 sm:p-6 bg-muted/5 flex justify-end border-t">
                <div className="w-full sm:w-72 space-y-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Sub Total A:</span>
                    <span className="font-medium">
                      {currencySymbol}
                      {invoice.subTotalA.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {`${invoice.markupPercent ?? 10}% Service Charge:`}
                    </span>
                    <span className="font-medium">
                      {currencySymbol}
                      {invoice.serviceCharge.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between border-t pt-2">
                    <span className="font-medium">Sub Total B:</span>
                    <span className="font-medium">
                      {currencySymbol}
                      {invoice.subTotalB.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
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
          <EmailHistory documentType="INVOICE" documentId={Number(id)} onResend={() => setEmailOpen(true)} />
          {(invoice as any).isProforma ? (
            <ProformaPanel invoice={invoice} />
          ) : (
          <>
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

              {/* SAP Information */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">Posted to SAP</span>
                  {invoice.posted ? (
                    <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100">Yes</Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground">No</Badge>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span className="text-xs text-muted-foreground block mb-1">SAP Sales Order</span>
                    <span className="text-sm font-mono font-medium">{invoice.sapSalesOrderNumber || "—"}</span>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground block mb-1">SAP Invoice No</span>
                    <span className="text-sm font-mono font-medium">{invoice.sapInvoiceNumber || "—"}</span>
                  </div>
                </div>
              </div>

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
                  {invoice.isSplit ? `Paid into (${invoice.splitCurrency})` : "Bank Account"}
                </div>
                <div className="font-medium break-words">
                  {bankSnapshot?.bankName || "—"}
                  {bankSnapshot?.accountNumber ? ` — ${bankSnapshot.accountNumber}` : ""}
                </div>
              </div>

              {invoice.isSplit && (
                <div className="space-y-3 pt-3 border-t">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Payment Split</span>
                    <Badge variant="secondary">
                      {invoice.splitPercent}% · {invoice.splitCurrency}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This invoice is one part of a split. Amounts above reflect this{" "}
                    {invoice.splitPercent}% share; the currency shown is this invoice's
                    own billed currency ({cur}), not the payout currency.
                  </p>
                  {splitSiblings.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-muted-foreground">Other splits in this batch:</p>
                      {splitSiblings.map((sib) => (
                        <Link key={sib.id} href={`/invoices/${sib.id}`}>
                          <div className="flex items-center justify-between text-xs rounded-md border px-2.5 py-1.5 hover:bg-muted/40 transition-colors">
                            <span className="font-mono">{sib.invoiceNumber}</span>
                            <span className="text-muted-foreground">
                              {sib.splitPercent}% · {sib.splitCurrency}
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
          </>
          )}

          {/* Supporting documents: shown for invoices and pro formas */}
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
                    Permanently delete this invoice.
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
                      <AlertDialogTitle>Delete this invoice?</AlertDialogTitle>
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