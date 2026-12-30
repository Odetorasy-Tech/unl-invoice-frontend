import { serverPdfOr } from "@/lib/server-pdf";
import { useFlip } from "@/lib/motion";
import { ActivityCard } from "@/components/activity-card";
import { nextNumbers } from "@/lib/numbering";
import { refreshAfterChange } from "@/api-client/refresh";
import { WccInvoicingSource } from "@/components/wcc-invoicing-source";
import { wccLabel } from "@/lib/wcc-label";
import { DocumentFlowCard } from "@/components/document-flow";
import { DocSizeBadge } from "@/components/doc-size-badge";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useLocation, useParams } from "wouter";
import { WccServiceEntries } from "@/components/wcc-service-entries";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Loader2, FileText, ImageIcon, Pencil, Receipt, Trash2, Upload, GripVertical, Settings2, X, Mail } from "lucide-react";
import { SendEmailDialog } from "@/components/send-email-dialog";
import { EmailHistory } from "@/components/email-history";
import { ConfirmDelete } from "@/components/list/ConfirmDelete";
import { confirmDialog, errorDialog } from "@/components/feedback";
import {
  AmountHero, DetailBody, DetailCard, DetailHeader, Field, FieldGrid, TextBlock, ToneBadge, TotalsRows,
  deleteBtnClass, prettyDate,
} from "@/components/detail-ui";
import { wccFileName } from "@/lib/wcc-file-name";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { DownloadProgressDialog, useDownloadProgress } from "@/components/DownloadProgressDialog";
import { buildPackage, saveBlob } from "@/lib/package-download";

import {
  useGetWcc, useDeleteWcc, useListClients, useListBankAccounts, useCurrentUser,
  useAssignWccLineItemPo, useAddWccDocument, useDeleteWccDocument, useReorderWccDocuments,
  useCreateInvoice, useAddInvoiceDocument,
  useListInvoices, getInvoice, listInvoiceDocuments,
  useCreateLocationInvoice, useAddLocationInvoiceDocument, useListLocations, useGetLocation, getLocationInvoice,
  apiUrl, customFetch,
  getListWccDocumentsQueryKey, getListInvoicesQueryKey, useListLocationInvoices,
  useSeBilling,
} from "@/api-client";
import type { InvoiceInput, LocationInvoicePreview, WccLineItem, WccDocument } from "@/api-client";
import { generateWccPdfBlob } from "@/lib/generateWCCPdf";

import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { NOT_ALLOWED_MESSAGE, UPLOAD_ACCEPT, splitAllowed } from "@/lib/allowed-files";
import {
  allocateInvoiceNumbers, buildInvoicePrefix, calcTotals, currencySymbol, fmtMoney, periodFromDate, toNum,
} from "@/lib/invoice-utils";

const MAX_WCC_DOCUMENTS = 8;
type Role = "reimbursable" | "markup";
type Currency = "NGN" | "USD";

const MONTHS = [
  { value: "01", label: "January" }, { value: "02", label: "February" }, { value: "03", label: "March" },
  { value: "04", label: "April" }, { value: "05", label: "May" }, { value: "06", label: "June" },
  { value: "07", label: "July" }, { value: "08", label: "August" }, { value: "09", label: "September" },
  { value: "10", label: "October" }, { value: "11", label: "November" }, { value: "12", label: "December" },
];

interface PreviewRow {
  key: string;
  invoiceNumber: string;
  title: string;
  subtitle?: string;
  currency: string;
  subTotal: number;
  vat: number;
  total: number;
  /** Only set for normal invoices: markup carries VAT, reimbursable does not. */
  vatApplied?: boolean;
  splitRows?: Array<{ label: string; currency: string; amount?: number }>;
}

const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: 'Extra breakfast',
  EXTRA_LUNCH_DINNER: 'Extra lunch / dinner',
  FULL_ACCOMMODATION: 'Full accommodation',
  ACCOMMODATION_WITHOUT_FOOD: 'Accommodation without food',
};

const getCategoryFromLabel = (label: string) => {
  const entry = Object.entries(CATERING_LABELS).find(([k, v]) => v.toLowerCase() === label.toLowerCase());
  return entry ? entry[0] : label;
};

const amountFor = (li: WccLineItem, c: Currency) => (c === "USD" ? li.amountUsd : li.amountNgn);

function toInvoiceLine(li: WccLineItem, currency: Currency, serialNo: number, customQty?: number) {
  const originalAmount = toNum(amountFor(li, currency));
  const baseQty = toNum(li.effectiveQty ?? li.quantity ?? li.actualQty, 0);
  const qty = customQty ?? baseQty;
  const rate = toNum(currency === "USD" ? li.rateUsd : li.rateNgn, 0);
  
  const consistent = baseQty > 0 && rate > 0 && Math.abs(baseQty * rate - originalAmount) < 0.01;
  const targetRate = consistent ? rate : originalAmount;
  const targetQty = consistent ? qty : 1; 
  
  return {
    serialNo,
    description: li.description,
    qty: targetQty,
    rate: targetRate,
    amount: targetQty * targetRate,
  };
}

export default function WccDetail() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const id = Number(params.id);
  const progress = useProgressModal();

  const { data: userData } = useCurrentUser();
  const user = userData?.user ?? null;

  const { data: wcc, isLoading } = useGetWcc(id, { query: { queryKey: id ? ["wcc", id] : ["wcc"], enabled: !!id } });
  const { data: clientsData } = useListClients();
  const { data: banksData } = useListBankAccounts();
  const { data: mainInvoicesRes } = useListInvoices();
  const { data: locInvoicesRes } = useListLocationInvoices();

  const clients = useMemo(() => (Array.isArray(clientsData) ? clientsData : []), [clientsData]);
  const bankAccounts = useMemo(() => (Array.isArray(banksData) ? banksData.filter((b) => b.active) : []), [banksData]);
  const lineItems: WccLineItem[] = useMemo(() => wcc?.lineItems ?? [], [wcc?.lineItems]);

  const isLocationInvoice = wcc?.wccType === "RIG_RATE" || wcc?.wccType === "CATERING";

  const assignPoMutation = useAssignWccLineItemPo(id);
  const createInvoice = useCreateInvoice();
  const addInvoiceDocument = useAddInvoiceDocument();
  const createLocationInvoice = useCreateLocationInvoice();
  const addLocationInvoiceDocument = useAddLocationInvoiceDocument();
  const reorderDocuments = useReorderWccDocuments();
  const deleteDocument = useDeleteWccDocument();
  const addWccDocument = useAddWccDocument();

  // PDF Settings Toggle: Effective Quantity Only vs Original & Split
  const [useEffectiveQuantityOnly, setUseEffectiveQuantityOnly] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);

  // Selection state
  const [selectedLineIds, setSelectedLineIds] = useState<number[]>([]);
  const eligibleIds = useMemo(() => lineItems.filter((li) => li.id && !li.convertedToPo).map((li) => li.id as number), [lineItems]);
  const allSelected = eligibleIds.length > 0 && eligibleIds.every((x) => selectedLineIds.includes(x));
  const toggleLine = (lineId: number, checked: boolean) =>
    setSelectedLineIds((prev) => (checked ? [...new Set([...prev, lineId])] : prev.filter((x) => x !== lineId)));
  const toggleAll = (checked: boolean) => setSelectedLineIds(checked ? eligibleIds : []);

  // Invoice creation dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [poNumber, setPoNumber] = useState("");
  const [serviceEntryNumber, setServiceEntryNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [currency, setCurrency] = useState<Currency>("NGN");
  const [bankAccountId, setBankAccountId] = useState<number>(0);
  const [attachWccDocs, setAttachWccDocs] = useState(false);
  // Payment split (normal invoices). Location invoices take their splits from the Location's own settings.
  const [paymentMode, setPaymentMode] = useState<"single" | "split">("single");
  const [splits, setSplits] = useState<Array<{ percent: number; payableIn: Currency; bankAccountId: number }>>([]);
  const splitsPercentTotal = splits.reduce((sum, s) => sum + (Number(s.percent) || 0), 0);
  // Extra documents uploaded for the new invoice(s)
  const [files, setFiles] = useState<File[]>([]);
  // Two-step dialog: 1 = fill in details, 2 = preview invoices before creating
  const [dialogStep, setDialogStep] = useState<1 | 2>(1);
  const [previews, setPreviews] = useState<PreviewRow[]>([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [invoiceQtys, setInvoiceQtys] = useState<Record<number, number>>({});
  
  const [selectedLocationId, setSelectedLocationId] = useState<number | undefined>(undefined);
  const [invoicePeriod, setInvoicePeriod] = useState("");
  // The month/year the invoice BELONGS to. It drives the invoice-number series and the period,
  // and is independent of the date the invoice is raised.
  const [uiMonth, setUiMonth] = useState(() => new Date().toISOString().slice(5, 7));
  const [uiYear, setUiYear] = useState(() => new Date().toISOString().slice(0, 4));

  // Documents
  const [docOrder, setDocOrder] = useState<WccDocument[]>([]);
  const [dragId, setDragId] = useState<number | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [docToDelete, setDocToDelete] = useState<WccDocument | null>(null);
  const [confirmWccDelete, setConfirmWccDelete] = useState(false);
  const deleteWcc = useDeleteWcc();
  const handleDeleteWcc = async () => {
    try {
      await deleteWcc.mutateAsync({ id });
      refreshAfterChange(queryClient);
      toast({ title: "WCC deleted" });
      setLocation("/wcc");
    } catch {
      toast({ title: "Could not delete WCC", variant: "destructive" });
      setConfirmWccDelete(false);
    }
  };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const invoiceFilesRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDocOrder([...(wcc?.documents ?? [])].sort((a, b) => a.sortOrder - b.sortOrder));
  }, [wcc?.documents]);

  const { data: locationsResponse } = useListLocations(
    { clientId: wcc?.clientId }, 
    { query: { queryKey: ["locations", wcc?.clientId], enabled: dialogOpen && isLocationInvoice && !!wcc?.clientId } }
  );
  const locations = Array.isArray(locationsResponse) ? locationsResponse.filter((l) => l.active) : [];
  // all the client's locations, to name the WCC's own
  const { data: wccLocations } = useListLocations(
    { clientId: wcc?.clientId },
    { query: { queryKey: ["locations", wcc?.clientId, "all"], enabled: !!wcc?.clientId } }
  );

  const { data: locationDetail } = useGetLocation(selectedLocationId ?? 0, {
    query: { queryKey: ["location", selectedLocationId], enabled: !!selectedLocationId && dialogOpen }
  });

  const selectedLines = useMemo(() => lineItems.filter((li) => li.id && selectedLineIds.includes(li.id) && !li.convertedToPo), [lineItems, selectedLineIds]);

  const groups = useMemo(() => {
    if (isLocationInvoice) return [];
    const map = new Map<Role, WccLineItem[]>();
    for (const li of selectedLines) {
      const role: Role = wcc?.wccType === "NORMAL" && li.lineRole === "markup" ? "markup" : "reimbursable";
      map.set(role, [...(map.get(role) ?? []), li]);
    }
    return Array.from(map.entries()).map(([role, lines]) => {
      const items = lines.map((li, i) => {
        const line = toInvoiceLine(li, currency, i + 1, invoiceQtys[li.id!]);
        // Only NORMAL WCC lines that were explicitly marked markup/reimbursable carry the suffix
        if (wcc?.wccType !== "NORMAL" || !li.lineRole) return line;
        const suffix = li.lineRole === "markup" ? "Markup" : "Reimbursable";
        return { ...line, description: `${line.description} — ${suffix}` };
      });
      const totals = calcTotals({ lineItems: items, markupPercent: 0, applyVatOnSubtotal: role === "markup" });
      return { role, lines, items, totals };
    });
  }, [selectedLines, wcc?.wccType, currency, invoiceQtys, isLocationInvoice]);

  const linesMissingAmount = selectedLines.filter((li) => amountFor(li, currency) == null).length;

  // The invoices (before VAT) should equal what is left on the SE, in each currency.
  const seNo = dialogOpen ? serviceEntryNumber : "";
  const seUsd = useSeBilling(seNo, "USD");
  const seNgn = useSeBilling(seNo, "NGN");
  const seFound = !!(seUsd.data?.found || seNgn.data?.found);
  const seNumberShown = seUsd.data?.seNumber || seNgn.data?.seNumber || serviceEntryNumber.trim().toUpperCase();
  const seChecks = (["USD", "NGN"] as const)
    .map((c) => {
      const b = (c === "USD" ? seUsd : seNgn).data;
      const inPreview = previews.filter((p) => p.currency === c);
      const invoiced = inPreview.reduce((a, p) => a + p.subTotal, 0);
      return { c, left: b?.found ? b.left ?? null : null, amount: b?.found ? b.amount ?? null : null, invoiced: b?.invoiced ?? 0, has: inPreview.length > 0, previewed: invoiced };
    });
  const seRelevant = seChecks.filter((x) => x.has && x.left != null);
  const seMismatch = seRelevant.some((x) => Math.abs(x.previewed - (x.left as number)) >= 0.01);
  const symOf = (c: string) => currencySymbol(c as Currency);
  const fmt2 = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const banksForCurrency = bankAccounts.filter((b) => b.currency === currency);

  useEffect(() => {
    const month = MONTHS.find((m) => m.value === uiMonth);
    if (month && /^\d{4}$/.test(uiYear)) setInvoicePeriod(`${month.label.toUpperCase()} ${uiYear}`);
  }, [uiMonth, uiYear]);

  const openDialog = () => {
    const first = selectedLines[0];
    const inferred: Currency =
      selectedLines.length > 0 && selectedLines.every((li) => li.amountNgn == null && li.amountUsd != null) ? "USD" : "NGN";
    setCurrency(inferred);
    setUiMonth(invoiceDate.slice(5, 7));
    setUiYear(invoiceDate.slice(0, 4));
    setPoNumber(first?.poNumber || wcc?.poNumber || "");
    setServiceEntryNumber(first?.serviceEntryNumber || wcc?.serviceEntryNumber || "");
    setBankAccountId(0);
    setPaymentMode("single");
    setSplits([]);
    setFiles([]);
    setDialogStep(1);
    setPreviews([]);
    setPreviewWarnings([]);
    setSelectedLocationId(undefined);
    
    const initialQtys: Record<number, number> = {};
    selectedLines.forEach(li => {
      if (li.id) {
        initialQtys[li.id] = toNum(li.effectiveQty ?? li.quantity ?? li.actualQty, 1);
      }
    });
    setInvoiceQtys(initialQtys);
    setDialogOpen(true);
  };

  const invalidateAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["wcc", id] }),
      queryClient.invalidateQueries({ queryKey: getListWccDocumentsQueryKey(id) }),
      queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: ["wcc-service-entries", id] }),
      queryClient.invalidateQueries({ queryKey: ["service-entries"] }),
    ]);
  }, [queryClient, id]);

  const handleUploadDocs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    const room = MAX_WCC_DOCUMENTS - docOrder.length;
    if (picked.length > room) {
      toast({
        title: `Max ${MAX_WCC_DOCUMENTS} documents`,
        description: room > 0 ? `You can add ${room} more.` : "Delete one first.",
        variant: "destructive",
      });
      return;
    }
    setIsUploading(true);
    try {
      const { uploaded, failed } = await uploadFilesConcurrently(picked);
      await attachDocuments([id], uploaded.map(toDocInput), (wccId, data) =>
        addWccDocument.mutateAsync({ id: wccId, data }),
      );
      await invalidateAll();
      if (failed.length) {
        toast({ title: `${failed.length} file(s) failed to upload`, description: failed.map((f) => f.file.name).join(", "), variant: "destructive" });
      }
      if (uploaded.length) toast({ title: `${uploaded.length} document(s) uploaded` });
    } catch {
      toast({ title: "Upload failed", variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  // Drag and drop: the dragged file lifts and the others make room while you drag (live), then the
  // new order is saved once when you let go.
  const dragStartOrder = useRef<number[]>([]);
  const startDrag = (docId: number) => {
    dragStartOrder.current = docOrder.map((d) => d.id);
    setDragId(docId);
  };
  const dragOver = (targetId: number) => {
    if (dragId === null || dragId === targetId) return;
    setDocOrder((cur) => {
      const from = cur.findIndex((d) => d.id === dragId);
      const to = cur.findIndex((d) => d.id === targetId);
      if (from < 0 || to < 0) return cur;
      const next = [...cur];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };
  const handleDrop = () => {
    setDragId(null);
    const ids = docOrder.map((d) => d.id);
    if (ids.join(",") === dragStartOrder.current.join(",")) return;
    dragStartOrder.current = ids; // drop and drag-end both fire: save once
    reorderDocuments.mutate(
      { id, data: { orderedIds: ids } },
      {
        onSuccess: () => invalidateAll(),
        onError: () => {
          invalidateAll();
          toast({ title: "Failed to reorder documents", variant: "destructive" });
        },
      },
    );
  };
  const docList = useRef<HTMLDivElement | null>(null);
  useFlip(docList, [docOrder.map((d) => d.id).join(",")]);

  const handleDeleteDoc = () => {
    if (!docToDelete) return;
    deleteDocument.mutate(
      { wccId: id, documentId: docToDelete.id },
      {
        onSuccess: () => { invalidateAll(); toast({ title: "Document deleted" }); },
        onError: () => toast({ title: "Failed to delete document", variant: "destructive" }),
        onSettled: () => setDocToDelete(null),
      },
    );
  };

  const [createdIds, setCreatedIds] = useState<number[]>([]);
  const [createdType, setCreatedType] = useState<"NORMAL" | "LOCATION" | null>(null);

  const existingInvoiceNumbers = (): string[] => {
    const main = Array.isArray(mainInvoicesRes) ? mainInvoicesRes : (mainInvoicesRes as any)?.data || [];
    const loc = Array.isArray(locInvoicesRes) ? locInvoicesRes : (locInvoicesRes as any)?.data || [];
    return [...main, ...loc].map((i: any) => i.invoiceNumber as string);
  };

  const updatePreviewNumber = (index: number, value: string) =>
    setPreviews((prev) => prev.map((p, i) => (i === index ? { ...p, invoiceNumber: value } : p)));

  // ---- Location invoices (rig rate / catering) ----
  // Maps the selected WCC lines onto the location's rates / catering categories.
  const buildLocationCalc = (): { payload: any } | { error: string } => {
    if (!poNumber.trim()) return { error: "PO number is required" };
    if (!serviceEntryNumber.trim()) return { error: "SE Number is compulsory for RIG RATE and CATERING invoices" };
    if (!selectedLocationId) return { error: "Please select a Location" };
    if (!/^\d{4}$/.test(uiYear)) return { error: "Enter a 4-digit invoice year" };
    if (!invoicePeriod.trim()) return { error: "Period is required" };

    const base = {
      locationId: selectedLocationId,
      period: invoicePeriod.toUpperCase(),
      invoiceDate,
      seNumber: serviceEntryNumber.trim(),
      poNumber: poNumber.trim(),
    };

    if (wcc?.wccType === "RIG_RATE") {
      if (!locationDetail) return { error: "Location details are still loading. Try again in a moment." };
      const rateHours: any[] = [];
      for (const li of selectedLines) {
        const rate = locationDetail.rates.find((r: any) => r.name.toLowerCase() === li.description.toLowerCase());
        if (!rate) return { error: `Cannot find a Rig Rate matching "${li.description}" in ${locationDetail.name}. Ensure descriptions match.` };
        rateHours.push({ rateId: rate.id, billableDays: invoiceQtys[li.id!] });
      }
      return { payload: { ...base, kind: "RIG_RATE" as const, rateHours } };
    }

    const cateringQuantities = selectedLines.map((li) => ({
      category: getCategoryFromLabel(li.description),
      quantity: invoiceQtys[li.id!],
    }));
    return { payload: { ...base, kind: "CATERING" as const, cateringQuantities } };
  };

  const previewLocationInvoices = async () => {
    if (!wcc) return;
    const calc = buildLocationCalc();
    if ("error" in calc) {
      toast({ title: calc.error, variant: "destructive" });
      return;
    }
    const client = clients.find((c) => c.id === wcc.clientId);
    if (!client) {
      toast({ title: "Client details not found", variant: "destructive" });
      return;
    }

    setIsPreviewing(true);
    try {
      // The Location's own payment splits decide how many invoices come out of this request.
      const preview = await customFetch<LocationInvoicePreview>(apiUrl("/api/location-invoices/preview"), {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(calc.payload),
      });
      if (preview.warnings?.length) {
        setPreviewWarnings(preview.warnings);
        return;
      }
      if (!preview.splits?.length) {
        setPreviewWarnings(["No invoices would be generated for these lines. Check the location's rates and payment splits."]);
        return;
      }
      const prefix = buildInvoicePrefix(client.code, `${uiYear}-${uiMonth}-01`, client);
      const numbers = await nextNumbers(prefix, preview.splits.length); // free across all invoice tables
      const kindLabel = wcc.wccType === "RIG_RATE" ? "Rig rate" : "Catering";
      setPreviews(
        preview.splits.map((s, i) => ({
          key: `loc-${i}`,
          invoiceNumber: numbers[i],
          title: `${kindLabel} invoice`,
          subtitle: `${invoicePeriod.toUpperCase()} · ${s.bankName} — ${s.accountNumber}${preview.splits.length > 1 ? ` · ${s.percent}% payment split` : ""}`,
          currency: s.currency,
          subTotal: s.subTotal,
          vat: s.vat,
          total: s.total,
        })),
      );
      setPreviewWarnings([]);
      setDialogStep(2);
    } catch (err: any) {
      toast({ title: "Could not generate the preview", description: err?.message, variant: "destructive" });
    } finally {
      setIsPreviewing(false);
    }
  };

  // ---- Normal invoices ----
  const validateNormal = () => {
    if (!wcc) return { error: "WCC not loaded" } as const;
    const client = clients.find((c) => c.id === wcc.clientId);
    if (!client) return { error: "Client details not found" } as const;
    if (!poNumber.trim()) return { error: "PO number is required" } as const;
    if (!/^\d{4}$/.test(uiYear)) return { error: "Enter a 4-digit invoice year" } as const;
    if (paymentMode === "single" && !bankAccountId) return { error: "Choose the bank account" } as const;
    const cleanSplits = splits.filter((s) => s.bankAccountId);
    if (paymentMode === "split") {
      if (cleanSplits.length === 0) return { error: "Add at least one payment split" } as const;
      const sum = cleanSplits.reduce((acc, s) => acc + (Number(s.percent) || 0), 0);
      if (Math.round(sum * 100) / 100 !== 100) return { error: `Splits must total 100% (currently ${sum}%)` } as const;
    }
    if (groups.length === 0) return { error: "No eligible line items selected" } as const;
    if (linesMissingAmount > 0) return { error: `${linesMissingAmount} selected line(s) have no ${currency} amount` } as const;
    return { client, cleanSplits } as const;
  };

  const previewNormalInvoices = async () => {
    const v = validateNormal();
    if ("error" in v) {
      toast({ title: v.error, variant: "destructive" });
      return;
    }
    const { client, cleanSplits } = v;

    const prefix = buildInvoicePrefix(client.code, `${uiYear}-${uiMonth}-01`, client);
    const numbers = await nextNumbers(prefix, groups.length); // free across all invoice tables
    const hasRoles = wcc?.wccType === "NORMAL" && selectedLines.some((l) => l.lineRole);

    setPreviews(
      groups.map((g, i) => {
        const vat = toNum(g.totals.vat);
        const total = toNum(g.totals.total);
        return {
          key: g.role,
          invoiceNumber: numbers[i],
          title: hasRoles ? (g.role === "markup" ? "Markup invoice" : "Reimbursable invoice") : "Invoice",
          subtitle: `${(invoicePeriod.trim() || periodFromDate(invoiceDate)).toUpperCase()} · ${g.lines.length} line item${g.lines.length === 1 ? "" : "s"}`,
          currency,
          subTotal: total - vat,
          vat,
          total,
          vatApplied: g.role === "markup",
          splitRows:
            paymentMode === "split"
              ? cleanSplits.map((s) => {
                  const bank = bankAccounts.find((b) => b.id === s.bankAccountId);
                  return {
                    label: `${s.percent}% → ${bank ? `${bank.bankName} — ${bank.accountNumber}` : "account"}`,
                    currency: s.payableIn,
                    // only show an amount when the split is paid in the invoice's own currency (no FX guessing)
                    amount: s.payableIn === currency ? (total * s.percent) / 100 : undefined,
                  };
                })
              : undefined,
        };
      }),
    );
    setPreviewWarnings([]);
    setDialogStep(2);
  };

  const handlePreview = async () => {
    if (isLocationInvoice) await previewLocationInvoices();
    else void previewNormalInvoices();
  };

  // Uploads the dialog's files once, then attaches them (plus the WCC's own documents if ticked) to every created invoice.
  const attachAllDocuments = async (ids: number[], add: (invId: number, data: any) => Promise<unknown>): Promise<boolean> => {
    const wccDocs = attachWccDocs
      ? (wcc?.documents ?? []).map((d) => ({ objectPath: d.objectPath, filename: d.filename, contentType: d.contentType }))
      : [];
    if (files.length === 0 && wccDocs.length === 0) {
      progress.skip("files", "No documents to attach");
      return true;
    }
    progress.begin("files", files.length ? `Uploading ${files.length} file(s)…` : `Attaching ${wccDocs.length} WCC document(s)…`);
    let uploadedDocs: any[] = [];
    if (files.length > 0) {
      const { uploaded, failed } = await uploadFilesConcurrently(files, {
        onProgress: (p) => {
          progress.setFiles(p);
          progress.detail("files", `${p.filter((x) => x.status === "done").length} of ${p.length} uploaded`);
        },
      });
      if (failed.length) {
        progress.fail(
          `${failed.length} file(s) could not be uploaded (${failed.map((f) => f.file.name).join(", ")}). ` +
            `The invoice(s) are saved — attach the files from the invoice's page.`,
        );
        return false;
      }
      uploadedDocs = uploaded.map(toDocInput);
    }
    const all = [...wccDocs, ...uploadedDocs];
    await attachDocuments(ids, all, add);
    progress.complete("files", `${all.length} document(s) attached`);
    return true;
  };

  const handleCreateInvoices = async () => {
    if (previews.some((p) => !p.invoiceNumber.trim())) {
      toast({ title: "Every invoice needs an invoice number", variant: "destructive" });
      return;
    }
    if (isLocationInvoice) await handleCreateLocationInvoices();
    else await handleCreateNormalInvoices();
  };

  const handleCreateLocationInvoices = async () => {
    if (!wcc) return;
    const calc = buildLocationCalc();
    if ("error" in calc) {
      toast({ title: calc.error, variant: "destructive" });
      return;
    }
    const invoiceNumber = previews.map((p) => p.invoiceNumber.trim()).join(",");

    setDialogOpen(false);
    setCreatedIds([]);
    setCreatedType("LOCATION");
    progress.start("Creating location invoice(s) from WCC", { details: "Creating invoices", files: "Attaching documents", check: "Final check" });

    try {
      progress.begin("details", `Creating ${previews.length} location invoice(s)…`);
      const result = await createLocationInvoice.mutateAsync({ data: { ...calc.payload, invoiceNumber } });
      const createdInvs = Array.isArray(result) ? result : [result];
      const cIds = createdInvs.map((i) => i.id);
      setCreatedIds(cIds);

      progress.detail("details", "Tagging WCC lines with PO / service entry…");
      await assignPoMutation.mutateAsync({
        lineItemIds: selectedLines.map((l) => l.id as number),
        poNumber: poNumber.trim(),
        serviceEntryNumber: serviceEntryNumber.trim(),
      });
      progress.complete("details", `${cIds.length} location invoice(s) created`);

      if (!(await attachAllDocuments(cIds, (invId, data) => addLocationInvoiceDocument.mutateAsync({ id: invId, data })))) {
        await invalidateAll();
        return;
      }

      progress.begin("check", "Confirming the invoices were saved…");
      const fresh = await Promise.all(cIds.map((i) => getLocationInvoice(i)));
      const missing = fresh.filter((f: any, i: number) => !f || f.id !== cIds[i]).length;
      if (missing > 0) {
        await invalidateAll();
        progress.fail(`${missing} invoice(s) could not be confirmed. Please check the invoices list.`);
        return;
      }
      progress.complete("check", `${cIds.length} invoice(s) confirmed`);

      await invalidateAll();
      progress.finish(`${cIds.length} location invoice(s) ready`);
      setSelectedLineIds([]);
    } catch (err: any) {
      await invalidateAll();
      progress.fail(err?.message || "Could not create Location Invoice(s).");
    }
  };

  const handleCreateNormalInvoices = async () => {
    if (!wcc) return;
    const v = validateNormal();
    if ("error" in v) {
      toast({ title: v.error, variant: "destructive" });
      return;
    }
    const { cleanSplits } = v;

    setDialogOpen(false);
    setCreatedIds([]);
    setCreatedType("NORMAL");
    progress.start("Creating invoice(s) from WCC", { details: "Creating invoices", files: "Attaching documents", check: "Final check" });

    const created: Array<{ ids: number[]; lineIds: number[]; expectedTotal: number }> = [];
    try {
      progress.begin("details", `Creating ${groups.length} invoice(s)…`);
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const payload: InvoiceInput = {
          invoiceNumber: previews[i].invoiceNumber.trim(),
          invoiceDate,
          invoiceType: "PO",
          clientId: wcc.clientId,
          poNumber: poNumber.trim(),
          seNumber: serviceEntryNumber.trim() || "",
          rigWellName: wcc.wellName || "",
          period: invoicePeriod.trim().toUpperCase() || periodFromDate(invoiceDate),
          description: wcc.jobDescription || "",
          currency,
          markupPercent: 0,
          // markup invoices carry VAT, reimbursable invoices do not
          applyVatOnSubtotal: g.role === "markup",
          lineItems: g.items,
          bankAccountId: paymentMode === "split" ? cleanSplits[0].bankAccountId : bankAccountId,
          ...(paymentMode === "split" ? { splits: cleanSplits } : {}),
        };
        const res = await createInvoice.mutateAsync({ data: payload });
        // with splits the API returns one invoice per split
        const invs = Array.isArray(res) ? res : [res];
        created.push({ ids: invs.map((x: any) => x.id), lineIds: g.lines.map((l) => l.id as number), expectedTotal: g.totals.total });
      }

      await assignPoMutation.mutateAsync({
        lineItemIds: created.flatMap((c) => c.lineIds),
        poNumber: poNumber.trim(),
        serviceEntryNumber: serviceEntryNumber.trim() || undefined,
      });

      const createdInvoiceIds = created.flatMap((c) => c.ids);
      setCreatedIds(createdInvoiceIds);
      progress.complete("details", `${createdInvoiceIds.length} invoice(s) created`);

      if (!(await attachAllDocuments(createdInvoiceIds, (invId, data) => addInvoiceDocument.mutateAsync({ id: invId, data })))) {
        await invalidateAll();
        return;
      }

      progress.begin("check", "Comparing the saved invoices with the preview…");
      if (paymentMode === "single") {
        for (const c of created) {
          const saved = await getInvoice(c.ids[0]);
          if (Math.abs(toNum(saved.total) - c.expectedTotal) > 0.01) {
            await invalidateAll();
            progress.fail(`Saved total is ${toNum(saved.total).toLocaleString()} but the preview showed ${c.expectedTotal.toLocaleString()}. The invoice is saved — please review it.`);
            return;
          }
        }
        progress.complete("check", "Totals match");
      } else {
        progress.complete("check", "Split invoices saved");
      }

      await invalidateAll();
      progress.finish(`${createdInvoiceIds.length} invoice(s) ready`);
      setSelectedLineIds([]);
    } catch (err: any) {
      await invalidateAll();
      progress.fail(err?.message || "Could not create the invoice(s).");
    }
  };

  const closeProgress = () => {
    progress.close();
    // location invoices open on their own page; several at once -> the invoices list
    const detailPath = createdType === "LOCATION" ? "/location-invoices" : "/invoices";
    if (createdIds.length === 1) setLocation(`${detailPath}/${createdIds[0]}`);
    else if (createdIds.length > 1) setLocation("/invoices");
  };

  const dl = useDownloadProgress("Rendering WCC");
  const isDownloading = dl.isRunning;
  const handleDownloadFullPackage = async () => {
    if (!wcc) return;
    const client = clients.find((c) => c.id === wcc.clientId);
    if (!client) {
      toast({ title: "Client details not found", variant: "destructive" });
      return;
    }
    const filename = wccFileName(wcc);

    await dl.run(async (progress) => {
      const bytes = await buildPackage({
        renderBase: () => serverPdfOr("wcc", wcc.id, () => generateWccPdfBlob({ ...wcc }, client, user?.signature, { useEffectiveQuantityOnly }), { effectiveQuantityOnly: useEffectiveQuantityOnly }),
        documents: (wcc.documents ?? []).map((d) => ({ objectPath: d.objectPath, filename: d.filename, contentType: d.contentType })),
        progress,
      });
      return { bytes, fileName: filename };
    }, saveBlob);
  };

  if (isLoading || !wcc) {
    return (
      <div className="max-w-6xl mx-auto space-y-6 pb-20 mt-10">
        <Skeleton className="h-8 w-[240px]" />
        <Skeleton className="h-[360px] w-full" />
      </div>
    );
  }

  const sym = currencySymbol(currency);
  // Documents for the new invoice(s): shown on the details step and again on the preview,
  // so files can be added after checking the preview without going back.
  const docsBlock = (
    <>
      {/* Extra documents */}
      <div>
        <Label>Upload documents</Label>
        {/* hidden input opened by the button: the dialog auto-focuses its first field on open,
            and a focused file input could refuse to open the file picker until it was re-drawn */}
        <input
          ref={invoiceFilesRef}
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            e.target.value = "";
            const { ok, rejected } = splitAllowed(picked);
            if (rejected.length) errorDialog({ title: "Some files were not added", message: `${NOT_ALLOWED_MESSAGE}\n\nNot added: ${rejected.join(", ")}` });
            if (ok.length) setFiles((prev) => [...prev, ...ok]);
          }}
        />
        <Button type="button" variant="outline" size="sm" className="mt-1 gap-2" onClick={() => invoiceFilesRef.current?.click()}>
          <Upload className="h-4 w-4" /> Choose files
        </Button>
        {files.length > 0 && (
          <ul className="mt-2 space-y-1">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between rounded-md border px-2 py-1 text-xs">
                <span className="truncate">{f.name}</span>
                <button type="button" onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))} className="p-0.5 text-destructive hover:text-destructive/80">
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-xs text-muted-foreground">PDF, pictures or Word files. Each file is attached to every invoice created.</p>
      </div>

      {(wcc.documents?.length ?? 0) > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={attachWccDocs} onCheckedChange={(c) => setAttachWccDocs(c === true)} />
          Attach the WCC's {wcc.documents!.length} document(s) to the new invoice(s)
        </label>
      )}
    </>
  );
  const wccClient = clients.find((c) => c.id === wcc.clientId);
  const locName = ((wccLocations ?? []) as any[]).find((l) => l.id === (wcc as any).locationId)?.name as string | undefined;
  const convertedCount = lineItems.filter((l) => !!l.convertedToPo).length;
  const typeLabel = wcc.wccType === "RIG_RATE" ? "Rig rate" : wcc.wccType === "CATERING" ? "Catering" : wcc.wccType === "NORMAL" ? "Normal" : wcc.wccType;
  const hasUsd = wcc.totalUsd != null && Number(wcc.totalUsd) !== 0;
  const hasNgn = wcc.totalNgn != null && Number(wcc.totalNgn) !== 0;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 pb-20">
      <DetailHeader
        backHref="/wcc"
        backLabel="Back to WCCs"
        title={wccLabel(wcc as any)}
        badges={
          <>
            <ToneBadge tone="gray">{typeLabel}</ToneBadge>
            {lineItems.length > 0 && convertedCount === lineItems.length ? (
              <ToneBadge tone="green">Fully invoiced</ToneBadge>
            ) : convertedCount > 0 ? (
              <ToneBadge tone="amber">{convertedCount}/{lineItems.length} lines invoiced</ToneBadge>
            ) : (
              <ToneBadge tone="amber">Not invoiced</ToneBadge>
            )}
          </>
        }
        subtitle={<>{wccClient ? `${wccClient.code} – ${wccClient.name}` : "No client"}</>}
        actions={
          <>
            <Button variant="outline" onClick={() => setLocation(`/wcc/${id}/edit`)} className="gap-2"><Pencil className="h-4 w-4" />Edit</Button>
            <Button variant="outline" onClick={() => setEmailOpen(true)} className="gap-2"><Mail className="h-4 w-4" />Email</Button>
            <Button onClick={handleDownloadFullPackage} disabled={isDownloading} className="gap-2">
              {isDownloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {isDownloading ? "Preparing…" : docOrder.length ? `Download package (${docOrder.length + 1})` : "Download"}
            </Button>
            <Button variant="outline" className={deleteBtnClass} onClick={() => setConfirmWccDelete(true)}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </>
        }
      />
      <SendEmailDialog
        target={{ kind: "wcc", id, useEffectiveQuantityOnly }}
        open={emailOpen}
        onOpenChange={setEmailOpen}
        title={`Email ${wccFileName(wcc).replace(/\.pdf$/, "")}`}
        allowMarkAsSent={false}
      />
      <DownloadProgressDialog {...dl.dialogProps} />

      <DetailBody
        main={
          <>
            <DetailCard title="Details">
              <div className="space-y-6">
                <AmountHero
                  label="WCC total"
                  amount={
                    hasUsd && hasNgn ? (
                      <>${fmtMoney(wcc.totalUsd)} <span className="text-muted-foreground">·</span> ₦{fmtMoney(wcc.totalNgn)}</>
                    ) : hasNgn ? `₦${fmtMoney(wcc.totalNgn)}` : `$${fmtMoney(wcc.totalUsd)}`
                  }
                  currency={hasUsd && hasNgn ? "USD · NGN" : hasNgn ? "NGN" : "USD"}
                />
                <FieldGrid>
                  <Field label="Client" hint={wccClient?.name}>{wccClient?.code || "—"}</Field>
                  <Field label="Type">{typeLabel}</Field>
                  <Field label="PO number" mono>{wcc.poNumber || "—"}</Field>
                  <Field label="Service entry #" mono>
                    {wcc.serviceEntryNumber || ((wcc as any).serviceEntryNumbers as string[] | undefined)?.join(", ") || "—"}
                  </Field>
                  <Field label="Well name">{wcc.wellName || "—"}</Field>
                  <Field label="Network / Act. / Act. El.">{wcc.networkAct || "—"}</Field>
                  <Field label="Vendor number" mono>{wcc.vendorNumber || "—"}</Field>
                  <Field label="Vendor name">{wcc.vendorName || "—"}</Field>
                  <Field label="Agreement no" mono>{wcc.agreementNo || "—"}</Field>
                  <Field label="Prepared by" hint={wcc.preparedByTitle || undefined}>{wcc.preparedByName || "—"}</Field>
                  <Field label="Lines">{lineItems.length} ({convertedCount} invoiced)</Field>
                  <Field label="Documents">{docOrder.length}/{MAX_WCC_DOCUMENTS}</Field>
                  <Field label="Location">{locName || "— (pick one on Edit)"}</Field>
                  <Field label="Currency">{!(wcc as any).valueCurrency || (wcc as any).valueCurrency === "BOTH" ? "USD and NGN (dual)" : `${(wcc as any).valueCurrency} only`}</Field>
                  <Field label="Currency split" hint={(wcc as any).fxRate ? `rate ₦${fmtMoney((wcc as any).fxRate)}/$${(wcc as any).fxRateDate ? ` (${prettyDate((wcc as any).fxRateDate)})` : ""}` : undefined}>
                    {(wcc as any).splitEnabled
                      ? `${Number((wcc as any).splitPercent)}% to ${(wcc as any).valueCurrency === "USD" ? "NGN" : "USD"}`
                      : "None"}
                  </Field>
                  {(wcc as any).valueCurrency && (
                    <Field label="To cover">
                      ${fmtMoney((wcc as any).allocUsd)} · ₦{fmtMoney((wcc as any).allocNgn)}
                    </Field>
                  )}
                  <Field label="Created">{prettyDate(wcc.createdAt)}</Field>
                  <Field label="Last updated">{prettyDate(wcc.updatedAt)}</Field>
                </FieldGrid>
                <TextBlock label="Job description">{wcc.jobDescription || "—"}</TextBlock>
                {wcc.remarks && <TextBlock label="Remarks">{wcc.remarks}</TextBlock>}
              </div>
            </DetailCard>

            <DetailCard
              title="Line items"
              description="Select lines to convert to invoice."
              contentClassName="p-0 pt-0"
              action={
                <Button size="sm" disabled={selectedLines.length === 0} onClick={openDialog} className="gap-2">
                  <Receipt className="h-4 w-4" />
                  Create invoice{selectedLines.length ? ` (${selectedLines.length})` : ""}
                </Button>
              }
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 pl-4">
                      <Checkbox checked={allSelected} disabled={eligibleIds.length === 0} onCheckedChange={(c) => toggleAll(c === true)} />
                    </TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">USD</TableHead>
                    <TableHead className="pr-4 text-right">NGN</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lineItems.map((item) => {
                    const converted = !!item.convertedToPo;
                    return (
                      <TableRow key={item.id} className={converted ? "opacity-60" : undefined}>
                        <TableCell className="pl-4">
                          <Checkbox
                            checked={!!item.id && selectedLineIds.includes(item.id)}
                            disabled={converted}
                            onCheckedChange={(c) => item.id && toggleLine(item.id, c === true)}
                          />
                        </TableCell>
                        <TableCell>
                          {item.description}
                          {converted && <span className="ml-2 text-xs text-muted-foreground">invoiced</span>}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">{item.effectiveQty ?? item.quantity ?? "—"}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{item.amountUsd != null ? fmtMoney(item.amountUsd) : "—"}</TableCell>
                        <TableCell className="pr-4 text-right font-mono text-xs">{item.amountNgn != null ? fmtMoney(item.amountNgn) : "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="border-t p-4 sm:p-5">
                <TotalsRows
                  rows={[
                    { label: "Total USD", value: `$${fmtMoney(wcc.totalUsd)}` },
                    { label: "Total NGN", value: `₦${fmtMoney(wcc.totalNgn)}` },
                  ]}
                />
              </div>
            </DetailCard>

            <WccInvoicingSource wccId={id} type={(wcc as any)?.invoicingSourceType} date={(wcc as any)?.invoicingSourceDate} />
            <WccServiceEntries wccId={id} clientId={wcc?.clientId} />
            <DocumentFlowCard kind="WCC" id={id} />
          </>
        }
        side={
          <>
            <DetailCard
              title="PDF options"
              icon={<Settings2 className="h-4 w-4 text-muted-foreground" />}
            >
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Effective quantity only</span>
                <Checkbox checked={useEffectiveQuantityOnly} onCheckedChange={(c) => setUseEffectiveQuantityOnly(c === true)} />
              </label>
              <p className="mt-2 text-xs text-muted-foreground">Used for download and email.</p>
            </DetailCard>

            <DetailCard
              title="Supporting documents"
              icon={<FileText className="h-4 w-4 text-muted-foreground" />}
              description={`${docOrder.length}/${MAX_WCC_DOCUMENTS}. Drag to reorder. Order is the page order in the package.`}
            >
              <div className="space-y-3">
                {docOrder.length === 0 ? (
                  <div className="rounded-lg border-2 border-dashed bg-muted/20 py-6 text-center text-sm text-muted-foreground">
                    No documents yet.
                  </div>
                ) : (
                  <div ref={docList} className="space-y-2">
                    {docOrder.map((doc) => (
                      <div
                        key={doc.id}
                        data-flip-key={doc.id}
                        draggable
                        onDragStart={() => startDrag(doc.id)}
                        onDragEnter={() => dragOver(doc.id)}
                        onDragOver={(e: DragEvent<HTMLDivElement>) => e.preventDefault()}
                        onDrop={(e: DragEvent<HTMLDivElement>) => { e.preventDefault(); handleDrop(); }}
                        onDragEnd={() => (dragId !== null ? handleDrop() : undefined)}
                        className={`flex items-center gap-2 rounded-lg border bg-background p-2 transition-[background-color,box-shadow,transform] duration-200 hover:bg-muted/10 ${dragId === doc.id ? "drag-lifted" : ""}`}
                      >
                        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
                        {doc.contentType === "application/pdf" ? (
                          <FileText className="h-6 w-6 shrink-0 text-red-500" />
                        ) : (
                          <ImageIcon className="h-6 w-6 shrink-0 text-blue-500" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium" title={doc.filename}>{doc.filename}</p>
                          <Badge variant="secondary" className="px-1 py-0 text-[10px]">{doc.contentType.split("/")[1]}</Badge>{" "}<DocSizeBadge doc={doc} />
                        </div>
                        <Button aria-label="Delete"
                          variant="ghost"
                          className="expand-btn h-8 shrink-0 gap-0 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setDocToDelete(doc)}
                        >
                          <Trash2 className="h-4 w-4" />
                          <span className="expand-label text-xs" aria-hidden>Delete</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleUploadDocs}
                  className="hidden"
                  multiple
                  accept=".pdf,image/jpeg,image/png"
                />
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading || docOrder.length >= MAX_WCC_DOCUMENTS}
                >
                  {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  {isUploading ? "Uploading..." : "Upload files"}
                </Button>
              </div>
            </DetailCard>

            <EmailHistory documentType="WCC" documentId={id} onResend={() => setEmailOpen(true)} />
            <ActivityCard kind="wcc" id={id} />
          </>
        }
      />

      <ConfirmDelete
        noun="WCC"
        label={confirmWccDelete ? wccLabel(wcc as any) : null}
        pending={deleteWcc.isPending}
        onConfirm={handleDeleteWcc}
        onCancel={() => setConfirmWccDelete(false)}
      />

      {/* Invoice creation dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{isLocationInvoice ? "Create Location Invoice from WCC" : "Create Invoice from WCC"}</DialogTitle>
            <DialogDescription>
              {isLocationInvoice
                ? "Rig rate and catering WCCs become location invoices. Payment splits come from the location's settings."
                : "Reimbursable and markup lines are invoiced separately. Choose how each invoice is paid."}
            </DialogDescription>
          </DialogHeader>

          {dialogStep === 1 && (
          <div className="space-y-4 py-2">
            {/* documents first: upload, then fill in, then preview */}
            <div className="space-y-3 rounded-lg border border-dashed bg-muted/20 p-3">{docsBlock}</div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>PO Number</Label>
                <Input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} />
              </div>
              <div>
                <Label>Service Entry{isLocationInvoice ? "" : " (optional)"}</Label>
                <Input value={serviceEntryNumber} onChange={(e) => setServiceEntryNumber(e.target.value)} />
                {serviceEntryNumber.trim().length >= 3 && (seUsd.data || seNgn.data) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {seFound
                      ? seChecks
                          .filter((x) => x.amount != null)
                          .map((x) => `${x.c}: ${symOf(x.c)}${fmt2(x.amount!)} · invoiced ${symOf(x.c)}${fmt2(x.invoiced)} · left ${symOf(x.c)}${fmt2(x.left ?? 0)}`)
                          .join("  |  ") || "SE found, but it has no amounts typed yet."
                      : "This SE is not in the app yet, so its value can't be checked."}
                  </p>
                )}
              </div>
              <div className="col-span-2 grid grid-cols-2 gap-4">
                <div>
                  <Label>Invoice month</Label>
                  <Select value={uiMonth} onValueChange={setUiMonth}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MONTHS.map((m) => (<SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Invoice year</Label>
                  <Input value={uiYear} onChange={(e) => setUiYear(e.target.value)} maxLength={4} />
                </div>
                <p className="col-span-2 -mt-2 text-xs text-muted-foreground">
                  The month the work belongs to. It sets the invoice number series and the period, whatever date the invoice is raised.
                </p>
              </div>
              <div>
                <Label>Invoice Date</Label>
                <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
              </div>
              <div>
                <Label>Period</Label>
                <Input value={invoicePeriod} onChange={(e) => setInvoicePeriod(e.target.value)} placeholder="e.g. OCTOBER 2026" />
              </div>
              {!isLocationInvoice && (
                <div>
                  <Label>Invoice Currency</Label>
                  <Select value={currency} onValueChange={(v) => setCurrency(v as Currency)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NGN">NGN</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {isLocationInvoice && (
              <div>
                <Label>Location</Label>
                <Select value={selectedLocationId ? String(selectedLocationId) : ""} onValueChange={(v) => setSelectedLocationId(Number(v))}>
                  <SelectTrigger><SelectValue placeholder="Select location" /></SelectTrigger>
                  <SelectContent>
                    {locations.map((l) => (<SelectItem key={l.id} value={String(l.id)}>{l.name}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Quantities */}
            <div>
              <Label>{wcc.wccType === "RIG_RATE" ? "Billable days" : "Quantities"}</Label>
              <div className="mt-1 space-y-2 rounded-md border p-2">
                {selectedLines.map((li) => (
                  <div key={li.id} className="flex items-center gap-3">
                    <span className="flex-1 truncate text-sm">{li.description}</span>
                    <Input
                      type="number"
                      step="any"
                      className="w-28 text-right"
                      value={invoiceQtys[li.id!] ?? ""}
                      onChange={(e) => setInvoiceQtys((prev) => ({ ...prev, [li.id!]: e.target.value === "" ? 0 : Number(e.target.value) }))}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Payment: normal invoices only */}
            {!isLocationInvoice && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Payment</Label>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant={paymentMode === "single" ? "default" : "outline"} onClick={() => setPaymentMode("single")}>Single account</Button>
                    <Button type="button" size="sm" variant={paymentMode === "split" ? "default" : "outline"} onClick={() => setPaymentMode("split")}>Split across accounts</Button>
                  </div>
                </div>

                {paymentMode === "single" ? (
                  <Select value={bankAccountId ? String(bankAccountId) : ""} onValueChange={(v) => setBankAccountId(Number(v))}>
                    <SelectTrigger><SelectValue placeholder={`Select ${currency} account`} /></SelectTrigger>
                    <SelectContent>
                      {banksForCurrency.map((a) => (<SelectItem key={a.id} value={String(a.id)}>{a.bankName} — {a.accountNumber}</SelectItem>))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="space-y-2 rounded-md border p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">Percentages must total 100%. Each split can be paid out in a different currency.</p>
                      <Badge variant={splitsPercentTotal === 100 ? "default" : "secondary"}>{splitsPercentTotal}% of 100%</Badge>
                    </div>
                    {splits.map((s, index) => (
                      <div key={index} className="grid grid-cols-[80px_90px_1fr_auto] items-center gap-2">
                        <Input
                          type="number"
                          step="any"
                          value={s.percent || ""}
                          placeholder="%"
                          onChange={(e) => setSplits((prev) => prev.map((x, i) => (i === index ? { ...x, percent: Number(e.target.value) } : x)))}
                        />
                        <Select
                          value={s.payableIn}
                          onValueChange={(v) => setSplits((prev) => prev.map((x, i) => (i === index ? { ...x, payableIn: v as Currency, bankAccountId: 0 } : x)))}
                        >
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="NGN">NGN</SelectItem>
                            <SelectItem value="USD">USD</SelectItem>
                          </SelectContent>
                        </Select>
                        <Select
                          value={s.bankAccountId ? String(s.bankAccountId) : ""}
                          onValueChange={(v) => setSplits((prev) => prev.map((x, i) => (i === index ? { ...x, bankAccountId: Number(v) } : x)))}
                        >
                          <SelectTrigger><SelectValue placeholder="Account" /></SelectTrigger>
                          <SelectContent>
                            {bankAccounts.filter((b) => b.currency === s.payableIn).map((a) => (
                              <SelectItem key={a.id} value={String(a.id)}>{a.bankName} — {a.accountNumber}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button aria-label="Delete" type="button" variant="ghost" size="icon" onClick={() => setSplits((prev) => prev.filter((_, i) => i !== index))}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full border-dashed"
                      onClick={() => setSplits((prev) => [...prev, { percent: 0, payableIn: currency, bankAccountId: 0 }])}
                    >
                      Add Split
                    </Button>
                  </div>
                )}

                {groups.length > 0 && (
                  <div className="space-y-1 text-xs text-muted-foreground">
                    {groups.map((g) => (
                      <div key={g.role} className="flex justify-between">
                        <span>{g.role === "markup" ? "Markup — VAT applies" : "Reimbursable — no VAT"}</span>
                        <span className="font-mono">{sym}{fmtMoney(g.totals.total)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {linesMissingAmount > 0 && (
                  <p className="text-xs text-destructive">{linesMissingAmount} selected line(s) have no {currency} amount.</p>
                )}
              </div>
            )}
          </div>
          )}

          {dialogStep === 2 && (
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2 text-sm">
                <span className="font-medium">
                  {previews.length} invoice{previews.length === 1 ? "" : "s"} will be created
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {Array.from(
                    previews.reduce((m, p) => m.set(p.currency, (m.get(p.currency) ?? 0) + p.total), new Map<string, number>()),
                  )
                    .map(([c, amt]) => `${currencySymbol(c as Currency)}${fmtMoney(amt)}`)
                    .join(" · ")}
                </span>
              </div>

              {previews.map((pv, idx) => {
                const psym = currencySymbol(pv.currency as Currency);
                return (
                  <div key={pv.key} className="space-y-3 rounded-md border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{pv.title}</p>
                        {pv.subtitle && <p className="truncate text-xs text-muted-foreground">{pv.subtitle}</p>}
                      </div>
                      {pv.vatApplied !== undefined && (
                        <Badge variant={pv.vatApplied ? "default" : "secondary"}>{pv.vatApplied ? "VAT applies" : "No VAT"}</Badge>
                      )}
                    </div>
                    <div>
                      <Label className="text-xs">Invoice number</Label>
                      <Input value={pv.invoiceNumber} onChange={(e) => updatePreviewNumber(idx, e.target.value)} className="font-mono text-sm" />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div><span className="block text-muted-foreground">Sub-total</span><span className="font-mono">{psym}{fmtMoney(pv.subTotal)}</span></div>
                      <div><span className="block text-muted-foreground">VAT</span><span className="font-mono">{psym}{fmtMoney(pv.vat)}</span></div>
                      <div><span className="block text-muted-foreground">Total</span><span className="font-mono font-semibold">{psym}{fmtMoney(pv.total)}</span></div>
                    </div>
                    {pv.splitRows && (
                      <div className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
                        <p>Saved as {pv.splitRows.length} linked invoices, one per payment split:</p>
                        {pv.splitRows.map((s, i) => (
                          <div key={i} className="flex justify-between">
                            <span>{s.label} ({s.currency})</span>
                            <span className="font-mono">{s.amount !== undefined ? `${currencySymbol(s.currency as Currency)}${fmtMoney(s.amount)}` : "—"}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {!isLocationInvoice && (
                <p className="text-xs text-muted-foreground">Markup invoices include VAT; reimbursable invoices do not.</p>
              )}
              <div className="space-y-3 border-t pt-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {files.length + (attachWccDocs ? wcc.documents?.length ?? 0 : 0)} document(s) will be attached. You can still add more here.
                </p>
                {docsBlock}
              </div>
            </div>
          )}

          {dialogStep === 2 && seRelevant.length > 0 && (
            <div
              className={`space-y-1 rounded-md border p-3 text-sm ${seMismatch ? "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30" : "border-green-200 bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/30"}`}
            >
              {seRelevant.map((x) =>
                Math.abs(x.previewed - (x.left as number)) >= 0.01 ? (
                  <p key={x.c}>
                    {x.c}: these invoices come to <b>{symOf(x.c)}{fmt2(x.previewed)}</b> before VAT, but SE {seNumberShown} has{" "}
                    <b>{symOf(x.c)}{fmt2(x.left as number)}</b> left. Go back and change the quantities, or check the SE.
                  </p>
                ) : (
                  <p key={x.c}>{x.c}: matches SE {seNumberShown} ({symOf(x.c)}{fmt2(x.left as number)} before VAT).</p>
                ),
              )}
            </div>
          )}

          {previewWarnings.length > 0 && (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <ul className="list-disc space-y-1 pl-4">
                {previewWarnings.map((w, i) => (<li key={i}>{w}</li>))}
              </ul>
            </div>
          )}

          <DialogFooter>
            {dialogStep === 1 ? (
              <>
                <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button onClick={handlePreview} disabled={isPreviewing}>
                  {isPreviewing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Preview invoices
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => { setDialogStep(1); setPreviews([]); }}>Back</Button>
                <Button
                  onClick={async () => {
                    if (seMismatch) {
                      const go = await confirmDialog({
                        title: "Invoice does not match the SE",
                        description: `${seRelevant
                          .filter((x) => Math.abs(x.previewed - (x.left as number)) >= 0.01)
                          .map((x) => `${x.c}: invoices ${symOf(x.c)}${fmt2(x.previewed)}, SE left ${symOf(x.c)}${fmt2(x.left as number)}`)
                          .join("; ")}. Create anyway?`,
                        confirmText: "Create anyway",
                      });
                      if (!go) return;
                    }
                    void handleCreateInvoices();
                  }}
                >Confirm & Create {previews.length} invoice{previews.length === 1 ? "" : "s"}</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!docToDelete} onOpenChange={(open) => !open && setDocToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>
              {docToDelete ? `This will permanently delete "${docToDelete.filename}". This action cannot be undone.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDeleteDoc}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <InvoiceProgressDialog
        state={progress.state}
        onClose={closeProgress}
        closeLabel={createdIds.length === 1 ? "Open invoice" : createdIds.length > 1 ? "View invoices" : "Close"}
      />
    </div>
  );
}