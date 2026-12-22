import { confirmDialog, errorDialog } from "@/components/feedback";
import { apiUrl, getInvoice } from "@/api-client";
import { UPLOAD_ACCEPT, splitAllowed, NOT_ALLOWED_MESSAGE, isAllowedFile } from "@/lib/allowed-files";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { allocateInvoiceNumbers, buildInvoicePrefix, buildProformaPrefix, calcTotals, toNum } from "@/lib/invoice-utils";
import { useState, useEffect, useRef, useMemo } from "react";
import { MarkupSelect } from "@/components/markup-select";
import { useLocation } from "wouter";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { format } from "date-fns";
import {
  CalendarIcon,
  Plus,
  Trash2,
  ArrowLeft,
  Loader2,
  Save,
  Paperclip,
  X,
} from "lucide-react";

import {
  useCreateInvoice,
  useDeleteInvoice,
  useListInvoices,
  useProformas,
  findDuplicateInvoices,
  useListClients,
  useListBankAccounts,
  useAddInvoiceDocument,
  customFetch,
  useListLocationInvoices,
} from "@/api-client";
import type { InvoiceInput, BankAccount } from "@/api-client";
import { clientDefaultBank } from "@/api-client";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { preparedByPayload } from "@/lib/prepared-by";
import { PreparedBySelect } from "@/components/prepared-by-select";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

const MONTHS = [
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
];

const lineItemSchema = z.object({
  serialNo: z.number().min(1),
  description: z.string().min(1, "Required"),
 qty: z.coerce.number().refine((val) => val !== 0, { message: "Cannot be zero" }),
  rate: z.coerce.number().refine((val) => val !== 0, { message: "Cannot be zero" }),
  amount: z.number(),
});

const ESSO_LOCATION_DEFAULTS: Record<"ERHA" | "USAN", { poNumber: string; contractNo: string }> = {
  ERHA: { poNumber: "4501839449/1", contractNo: "A4028034/4600074025" },
  USAN: { poNumber: "45018394450/1", contractNo: "A4026531/4600074024" },
};

function getInvoiceCodePrefix(clientCode: string, currency: string = "NGN"): string {
  return "UNL" + clientCode;
}

function computeNextSeq(prefix: string, Invoices: any[], locInvoices: any[], offset = 0): string {
  const numbers = [...Invoices, ...locInvoices].map((inv) => inv.invoiceNumber);
  return allocateInvoiceNumbers(prefix, numbers, offset + 1)[offset].slice(prefix.length);
}

/** "" = follow the client's default (null); otherwise the invoice's own terms in days. */
function termsPayload(v: string | null | undefined): number | null {
  const t = String(v ?? "").trim();
  return t === "" ? null : Math.max(0, Math.round(Number(t)) || 0);
}

const invoiceSchema = z.object({
  uiMonth: z.string().min(1, "Select month"),
  uiYear: z.string().min(4, "Enter year").max(4),
  uiSeq: z.string().min(1, "Required"),
  invoiceNumber: z.string().min(1, "Required"),
  invoiceDate: z.string().min(1, "Required"),
  clientId: z.coerce.number().min(1, "Please select a client"),
  clientCode: z.string(),
  essoPayee: z.enum(["UNL", "HELIX"]).default("UNL"),
  invoiceType: z.enum(["PO", "NON_PO", "NONE"]),
  poNumber: z.string().optional().nullable(),
  seNumber: z.string().optional().nullable(),
  nonPoRefNo: z.string().optional().nullable(),
  rigWellName: z.string().optional(),
  period: z.string().min(1, "Required"),
  contractNo: z.string().optional().nullable(),
  paymentTermsDays: z.string().optional().nullable(),
  preparedBy: z.string().optional().nullable(),
  currency: z.enum(["NGN", "USD"]),
  markupPercent: z.number(),
  markupAmount: z.number().nullable().optional(),
  applyVatOnSubtotal: z.boolean().default(false),
  description: z.string().optional(),
  lineItems: z.array(lineItemSchema).min(1, "At least one line item is required"),
  paymentMode: z.enum(["single", "split"]).default("single"),
  bankAccountId: z.coerce.number().optional().nullable(),
  splits: z.array(
      z.object({
        percent: z.coerce.number().min(0).max(100),
        payableIn: z.enum(["NGN", "USD"]),
        bankAccountId: z.coerce.number().min(1, "Choose a bank account"),
      })
    ).optional(),
});

type FormValues = z.infer<typeof invoiceSchema>;

export default function InvoiceCreatePage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const progress = useProgressModal();
  const savedIdRef = useRef<number | null>(null);

  const [files, setFiles] = useState<File[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const addDocument = useAddInvoiceDocument();

  // ?proforma=1: a pro forma invoice (own PF numbering, no bank details)
  const isProforma = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("proforma") === "1";
  const { data: realInvoices, refetch: refetchRealInvoices } = useListInvoices();
  const { data: proformas, refetch: refetchProformas } = useProformas();
  const invoices = isProforma ? proformas : realInvoices;
  const refetchInvoices = isProforma ? refetchProformas : refetchRealInvoices;
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];

  const createMutation = useCreateInvoice();
  const deleteMutation = useDeleteInvoice();

  const form = useForm<FormValues>({
    resolver: zodResolver(invoiceSchema as any),
    defaultValues: {
      uiMonth: format(new Date(), "MM"),
      uiYear: format(new Date(), "yyyy"),
      uiSeq: "",
      invoiceNumber: "",
      invoiceDate: format(new Date(), "yyyy-MM-dd"),
      clientId: 0,
      clientCode: "",
      essoPayee: "UNL",
      invoiceType: "PO",
      poNumber: "",
      seNumber: "",
      nonPoRefNo: "",
      rigWellName: "",
      period: "",
      contractNo: "",
      paymentTermsDays: "",
      preparedBy: "",
      currency: "NGN",
      markupPercent: 10,
      markupAmount: null,
      applyVatOnSubtotal: false,
      description: "",
      paymentMode: "single",
      bankAccountId: undefined,
      splits: [],
      lineItems: [{ serialNo: 1, description: "", qty: 1, rate: 0, amount: 0 }],
    },
  });

  const uiMonth = form.watch("uiMonth");
  const uiYear = form.watch("uiYear");
  const clientId = form.watch("clientId");
  const clientCode = form.watch("clientCode");
  const watchedCurrency = form.watch("currency");
  const watchedRigWellName = form.watch("rigWellName");
  const watchedEssoPayee = form.watch("essoPayee");
  const invoiceType = form.watch("invoiceType");

  const previousClientCode = useRef<string>("");
  const previousInvoiceType = useRef<string>("PO");
  const previousRigWellName = useRef<string | undefined>("");

  // 1. INITIALIZE NEW INVOICE DEFAULT CLIENT
  useEffect(() => {
    if (clients.length > 0 && clientId === 0) {
      const defaultClient = clients.find((c) => c.code === "BORR") || clients[0];
      if (defaultClient) {
        form.setValue("clientId", defaultClient.id, { shouldValidate: true });
        form.setValue("clientCode", defaultClient.code, { shouldValidate: true });
      }
    }
  }, [clients, clientId, form]);

  const { data: locInvoicesResponse } = useListLocationInvoices();
  const locInvoices = Array.isArray(locInvoicesResponse) ? locInvoicesResponse : (locInvoicesResponse as any)?.data || [];

  // 2. AUTO-DEFAULTING (Creates)
  useEffect(() => {
    const isClientChanged = previousClientCode.current !== clientCode;
    const isTypeChanged = previousInvoiceType.current !== invoiceType;
    const isRigChanged = previousRigWellName.current !== watchedRigWellName;

    if (!isClientChanged && !isTypeChanged && !isRigChanged) return;

    previousClientCode.current = clientCode;
    previousInvoiceType.current = invoiceType;
    previousRigWellName.current = watchedRigWellName;

    if (isClientChanged) {
      form.setValue("rigWellName", "", { shouldValidate: true, shouldDirty: true });
      form.setValue("poNumber", "", { shouldValidate: true, shouldDirty: true });
      form.setValue("contractNo", "", { shouldValidate: true, shouldDirty: true });
      form.setValue("seNumber", "", { shouldValidate: true, shouldDirty: true });
      form.setValue("currency", "NGN", { shouldValidate: true, shouldDirty: true });
    }

    if (clientCode === "HELIX" && isClientChanged) {
      form.setValue("rigWellName", "Q7000", { shouldValidate: true, shouldDirty: true });
      form.setValue("currency", "USD", { shouldValidate: true, shouldDirty: true });
    } else if (clientCode === "ESSO" && (isClientChanged || isRigChanged)) {
      const targetWell = watchedRigWellName === "ERHA" || watchedRigWellName === "USAN" ? watchedRigWellName : "ERHA";
      if (watchedRigWellName !== targetWell) {
        form.setValue("rigWellName", targetWell, { shouldValidate: true, shouldDirty: true });
      }
      const defaults = ESSO_LOCATION_DEFAULTS[targetWell as "ERHA" | "USAN"];
      if (defaults) {
        form.setValue("poNumber", defaults.poNumber, { shouldValidate: true, shouldDirty: true });
        form.setValue("contractNo", defaults.contractNo, { shouldValidate: true, shouldDirty: true });
      }
    } else if (clientCode === "BD") {
      if (isClientChanged || isTypeChanged) {
        form.setValue("currency", invoiceType === "PO" ? "NGN" : "USD", { shouldValidate: true, shouldDirty: true });
      }
      if (isClientChanged) {
        form.setValue("rigWellName", "NATT", { shouldValidate: true, shouldDirty: true });
      }
    } else if ((clientCode === "REN" || clientCode === "SNEPCO") && isClientChanged) {
      form.setValue("currency", "NGN", { shouldValidate: true, shouldDirty: true });
      form.setValue("rigWellName", "", { shouldValidate: true, shouldDirty: true });
      if (clientCode === "SNEPCO") {
        form.setValue("contractNo", "CW346208", { shouldValidate: true, shouldDirty: true });
      }
    }
  }, [clientCode, invoiceType, watchedRigWellName, form]);

  // Esso Payee constraint
  useEffect(() => {
    if (clientCode !== "ESSO") {
      if (watchedEssoPayee !== "UNL") form.setValue("essoPayee", "UNL");
      return;
    }
    if (watchedEssoPayee === "HELIX" && watchedCurrency !== "USD") {
      form.setValue("currency", "USD", { shouldDirty: true });
    }
  }, [clientCode, watchedEssoPayee, watchedCurrency, form]);

  // 3. Auto-Generate Period, Seq & Invoice Number
  useEffect(() => {
    if (uiMonth && uiYear && uiYear.length === 4) {
      if (clientCode !== "ESSO") {
        const monthObj = MONTHS.find((m) => m.value === uiMonth);
        const monthName = monthObj ? monthObj.label.toUpperCase() : "";
        form.setValue("period", `${monthName} ${uiYear}`, { shouldValidate: true, shouldDirty: true });
      }

      if (invoices && clientCode) {
        const yy = uiYear.slice(-2);
        const codePrefix = getInvoiceCodePrefix(clientCode, watchedCurrency);
        const prefix = isProforma
          ? `${codePrefix}PF${yy}${uiMonth}`
          : clientCode === "SNEPCO" ? `${codePrefix}${yy}${uiMonth}` : `${codePrefix}INV${yy}${uiMonth}`;
        const nextSeqStr = computeNextSeq(prefix, invoices, isProforma ? [] : locInvoices);

        form.setValue("uiSeq", nextSeqStr, { shouldValidate: true, shouldDirty: true });
        form.setValue("invoiceNumber", `${prefix}${nextSeqStr}`, { shouldValidate: true, shouldDirty: true });
      }
    }
  }, [uiMonth, uiYear, clientCode, watchedCurrency, invoices, form]);

  // Consumes one queued prefill entry (written by WCCDetail.tsx's "Convert to Invoice" flow)
  // and applies it to the form. Returns true if there was one to apply, false if the queue
  // is empty/absent. A short setTimeout re-asserts poNumber/markupPercent/applyVatOnSubtotal
  // after the client-specific auto-defaulting effect (effect #2 above) has had a chance to run
  // off the clientCode change, since that effect would otherwise stomp these WCC-sourced values.
  const applyNextWccPrefill = () => {
    const raw = sessionStorage.getItem("wccConversionQueue");
    if (!raw) return false;
    let queue: any[] = [];
    try {
      queue = JSON.parse(raw);
    } catch {
      queue = [];
    }
    if (!Array.isArray(queue) || queue.length === 0) {
      sessionStorage.removeItem("wccConversionQueue");
      return false;
    }

    const [next, ...rest] = queue;
    if (rest.length > 0) sessionStorage.setItem("wccConversionQueue", JSON.stringify(rest));
    else sessionStorage.removeItem("wccConversionQueue");

    form.setValue("clientId", next.clientId, { shouldValidate: true, shouldDirty: true });
    form.setValue("clientCode", next.clientCode, { shouldValidate: true, shouldDirty: true });
    form.setValue("invoiceType", "PO", { shouldValidate: true, shouldDirty: true });
    form.setValue("rigWellName", next.rigWellName, { shouldValidate: true, shouldDirty: true });
    form.setValue("currency", next.currency, { shouldValidate: true, shouldDirty: true });
    form.setValue("description", next.description, { shouldValidate: true, shouldDirty: true });
    form.setValue(
      "lineItems",
      next.lineItems?.length > 0 ? next.lineItems : [{ serialNo: 1, description: "", qty: 1, rate: 0, amount: 0 }],
      { shouldValidate: true, shouldDirty: true }
    );

    setTimeout(() => {
      form.setValue("poNumber", next.poNumber, { shouldValidate: true, shouldDirty: true });
      form.setValue("seNumber", next.seNumber, { shouldValidate: true, shouldDirty: true });
      form.setValue("markupPercent", 0, { shouldValidate: true, shouldDirty: true });
      form.setValue("applyVatOnSubtotal", next.applyVatOnSubtotal, { shouldValidate: true, shouldDirty: true });
    }, 0);

    toast({
      title: `Prefilled from WCC — ${next.applyVatOnSubtotal ? "Markup (VAT applies)" : "Reimbursable (no VAT)"}`,
    });
    return true;
  };

  const [wccQueueRemaining, setWccQueueRemaining] = useState(0);

  useEffect(() => {
    if (!window.location.search.includes("fromWcc=1")) return;
    applyNextWccPrefill();
    try {
      const raw = sessionStorage.getItem("wccConversionQueue");
      setWccQueueRemaining(raw ? (JSON.parse(raw) as any[]).length : 0);
    } catch {
      setWccQueueRemaining(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "lineItems" });
  const { fields: splitFields, append: appendSplit, remove: removeSplit } = useFieldArray({ control: form.control, name: "splits" });

  const { data: bankAccountsData } = useListBankAccounts();
  const bankAccounts: BankAccount[] = Array.isArray(bankAccountsData) ? bankAccountsData.filter((a) => a.active) : [];

  const paymentMode = form.watch("paymentMode");

  // Each client can have a default bank account per currency (Settings → Clients).
  // When it has one, that account is filled in to start with;
  // the client's default account fills the box; another one can be picked for this invoice.
  const watchedClientIdForBank = form.watch("clientId");
  const clientTermsDefault = (clients.find((c) => c.id === Number(watchedClientIdForBank)) as any)?.paymentTermsDays ?? null;
  const defaultBankFor = (currency: "NGN" | "USD") =>
    clientDefaultBank(clients.find((c) => c.id === Number(watchedClientIdForBank)), currency);
  const watchedSplitsForBank = form.watch("splits") || [];
  const bankKeysRef = useRef<Record<string, string>>({});
  useEffect(() => {
    // the client's default fills the box only when it is empty, or when the client or currency changes;
    // a different account picked by hand is kept
    const key = (cur: string, i = -1) => `${watchedClientIdForBank}|${cur}|${i}`;
    const seen = bankKeysRef.current;
    if (form.getValues("paymentMode") === "single") {
      const def = defaultBankFor(watchedCurrency);
      const k = key(watchedCurrency);
      const changed = seen.single !== undefined && seen.single !== k;
      seen.single = k;
      if (def && (!form.getValues("bankAccountId") || changed)) form.setValue("bankAccountId", def, { shouldDirty: true });
      return;
    }
    (form.getValues("splits") || []).forEach((row: { payableIn?: string; bankAccountId?: number }, i: number) => {
      const cur = (row?.payableIn || "NGN") as "NGN" | "USD";
      const def = defaultBankFor(cur);
      const k = key(cur, i);
      const changed = seen[`split${i}`] !== undefined && seen[`split${i}`] !== k;
      seen[`split${i}`] = k;
      if (def && (!row?.bankAccountId || changed)) form.setValue(`splits.${i}.bankAccountId` as any, def as any, { shouldDirty: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedClientIdForBank, watchedCurrency, clients.length, bankAccounts.length, paymentMode, JSON.stringify(watchedSplitsForBank.map((r: { payableIn?: string; bankAccountId?: number }) => [r?.payableIn, r?.bankAccountId]))]);
  const watchedSplits = form.watch("splits") || [];
  const accountsForInvoiceCurrency = bankAccounts.filter((a) => a.currency === watchedCurrency);
  const splitsPercentTotal = watchedSplits.reduce((sum, s) => sum + (Number(s.percent) || 0), 0);

  const lineItems = form.watch("lineItems");
  const markupPercent = form.watch("markupPercent");
  const markupAmount = form.watch("markupAmount") ?? null;
  const applyVatOnSubtotal = form.watch("applyVatOnSubtotal");
  const hasMarkup = markupPercent > 0 || (markupAmount ?? 0) > 0;

  const subTotalA = lineItems.reduce((sum, item) => sum + (item.qty || 0) * (item.rate || 0), 0);
  const serviceCharge = (markupAmount ?? 0) > 0 ? (markupAmount as number) : subTotalA * ((markupPercent || 0) / 100);
  const subTotalB = subTotalA + serviceCharge;

  let vat = 0;
  if (serviceCharge > 0) vat = serviceCharge * 0.075;
  else if (serviceCharge === 0 && applyVatOnSubtotal) vat = subTotalA * 0.075;

  const total = subTotalB + vat;
  const currencySymbol = watchedCurrency === "NGN" ? "₦" : "$";

  const onSubmit = async (values: FormValues) => {
    const { uiMonth, uiYear, uiSeq, applyVatOnSubtotal, essoPayee, clientCode, paymentMode: mode, bankAccountId: singleBankAccountId, splits: rawSplits, preparedBy, ...apiData } = values;

    if (!isProforma && mode === "single" && !singleBankAccountId) {
      toast({ title: "Choose a bank account", description: "Select which account this invoice is paid into.", variant: "destructive" });
      return;
    }

    let splits: InvoiceInput["splits"] | undefined;
    let bankAccountId: number;

    if (isProforma) {
      bankAccountId = undefined as unknown as number; // no bank details on a pro forma
    } else if (mode === "split") {
      const cleanSplits = (rawSplits || []).filter((s) => s.bankAccountId);
      if (cleanSplits.length === 0) {
        toast({ title: "Add at least one payment split", variant: "destructive" });
        return;
      }
      const sum = cleanSplits.reduce((acc, s) => acc + (Number(s.percent) || 0), 0);
      if (Math.round(sum * 100) / 100 !== 100) {
        toast({ title: "Splits must total 100%", description: `Current total: ${sum}%.`, variant: "destructive" });
        return;
      }
      splits = cleanSplits;
      bankAccountId = cleanSplits[0].bankAccountId;
    } else {
      bankAccountId = singleBankAccountId as number;
    }

    const totalLineItems = apiData.lineItems.map((item, index) => ({
      ...item,
      serialNo: index + 1,
      amount: item.qty * item.rate,
    }));

    const input: InvoiceInput = {
      ...apiData,
      ...(isProforma ? ({ isProforma: true } as any) : { bankAccountId }),
      ...(splits && !isProforma ? { splits } : {}),
      ...({ paymentTermsDays: termsPayload(apiData.paymentTermsDays) } as any),
      rigWellName: apiData.rigWellName ?? "",
      markupPercent: apiData.markupPercent,
      ...({ markupAmount: apiData.markupAmount ?? null } as any),
      lineItems: totalLineItems,
      applyVatOnSubtotal,
      ...preparedByPayload(preparedBy),
    };

    // Possible duplicate? (same client + period + total, or same client + PO + period)
    if (!isProforma) {
      try {
        const total = calcTotals({ lineItems: totalLineItems, markupPercent: apiData.markupPercent, markupAmount: apiData.markupAmount, applyVatOnSubtotal }).total;
        const dups = await findDuplicateInvoices({
          clientId: apiData.clientId, period: apiData.period, total, poNumber: apiData.poNumber, currency: apiData.currency,
        });
        if (dups.length > 0) {
          const ok = await confirmDialog({
            title: "This may be a duplicate",
            description:
              "These invoices look the same:\n\n" +
              dups.map((d) => `• ${d.invoiceNumber} (${d.invoiceDate}) — ${d.currency} ${d.total.toLocaleString(undefined, { minimumFractionDigits: 2 })} — ${d.reason}`).join("\n") +
              "\n\nSave this invoice anyway?",
            confirmText: "Save anyway",
            cancelText: "Go back",
          });
          if (!ok) return;
        }
      } catch {
        // the check is a help, not a gate: if it fails, carry on
      }
    }

    savedIdRef.current = null;
    setIsUploading(true);
    try {
      progress.start("Creating invoice");
      progress.begin("details", "Checking the invoice number is still free…");
      const fresh = await refetchInvoices();
      const currentList = fresh.data ?? invoices ?? [];
      // (the old prefix ignored SNEPCO's no-"INV" format, so retries could pick a wrong number)
      const prefix = (isProforma ? buildProformaPrefix : buildInvoicePrefix)(values.clientCode, `${uiYear}-${uiMonth}-01`);

      const usedNumbers = new Set(currentList.map((inv) => inv.invoiceNumber).filter((n): n is string => !!n));

      let attemptInput = input;
      if (usedNumbers.has(attemptInput.invoiceNumber)) {
        const bumpedSeq = computeNextSeq(prefix, Array.from(usedNumbers).map((n) => ({ invoiceNumber: n })), locInvoices);
        attemptInput = { ...attemptInput, invoiceNumber: `${prefix}${bumpedSeq}` };
      }

      let data;
      let attempts = 0;
      while (attempts < 5) {
        try {
          data = await createMutation.mutateAsync({ data: attemptInput });
          break;
        } catch (createErr: any) {
          const msg = String(createErr?.message || "");
          if (!/already used|duplicate key/i.test(msg)) throw createErr;
          
          usedNumbers.add(attemptInput.invoiceNumber);
          const bumpedSeq = computeNextSeq(prefix, Array.from(usedNumbers).map((n) => ({ invoiceNumber: n })), locInvoices);
          attemptInput = { ...attemptInput, invoiceNumber: `${prefix}${bumpedSeq}` };
          attempts++;
        }
      }

      if (!data) throw new Error("Could not find an available invoice number after several attempts. Please refresh and try again.");
      
      const createdInvoiceIds = Array.isArray(data) ? data.map((inv: any) => inv.id) : [data.id];
      const targetId = createdInvoiceIds[0];

savedIdRef.current = targetId;
      progress.complete("details", createdInvoiceIds.length > 1 ? `${createdInvoiceIds.length} invoices saved` : "Invoice saved");

      if (files.length > 0) {
        progress.begin("files", `Uploading ${files.length} file(s) in parallel…`);
        // each file is uploaded ONCE, then attached to every invoice created (splits used to re-upload per invoice)
        const { uploaded, failed } = await uploadFilesConcurrently(files, {
          onProgress: (p) => {
            progress.setFiles(p);
            progress.detail("files", `${p.filter((x) => x.status === "done").length} of ${p.length} uploaded`);
          },
        });
        try {
          if (failed.length) throw new Error(`Failed to upload ${failed.map((f) => f.file.name).join(", ")}`);
          await attachDocuments(createdInvoiceIds, uploaded.map(toDocInput), (id, data) => addDocument.mutateAsync({ id, data }));
        } catch (uploadErr: any) {
          await Promise.allSettled(createdInvoiceIds.map((id: number) => deleteMutation.mutateAsync({ id })));
          savedIdRef.current = null;
          throw new Error(`Invoice was rolled back because attaching files failed: ${uploadErr?.message || "unknown error"}.`);
        }
        progress.complete("files", `${uploaded.length} file(s) attached`);
      } else {
        progress.skip("files", "No files to upload");
      }

      progress.begin("check", "Comparing the saved invoice with the form…");
      if (!splits) {
        const saved = await getInvoice(targetId);
        if (Math.abs(toNum(saved.total) - total) > 0.01) {
          progress.fail(`Saved total is ${toNum(saved.total).toLocaleString()} but the form showed ${total.toLocaleString()}. The invoice is saved — please review it.`);
          return;
        }
      }
      progress.complete("check", "Totals match");

      const hasNextWccInvoice = applyNextWccPrefill();
      if (hasNextWccInvoice) {
        setFiles([]);
        try {
          const raw = sessionStorage.getItem("wccConversionQueue");
          setWccQueueRemaining(raw ? (JSON.parse(raw) as any[]).length : 0);
        } catch {
          setWccQueueRemaining(0);
        }
        savedIdRef.current = null;
        progress.close();
        toast({ title: "Invoice created — continuing to the next WCC-linked invoice" });
      } else {
        progress.finish("Invoice created. Opening it…");
        toast({ title: "Invoice created successfully" });
        setTimeout(() => setLocation(`/invoices/${targetId}`), 1200);
      }
    } catch (err: any) {
      progress.fail(err?.message || "Failed to save invoice");
    } finally {
      setIsUploading(false);
    }
  };

  if (clients.length === 0) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 pb-20 mt-10">
        <Skeleton className="h-8 w-[200px]" />
        <Skeleton className="h-[400px] w-full" />
      </div>
    );
  }

  const isSubmitting = createMutation.isPending || isUploading;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20">
      <div className="flex items-center gap-4">
        <Button variant="outline" size="icon" onClick={() => setLocation("/invoices")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">{isProforma ? "New Pro Forma Invoice" : "New Invoice"}</h1>
      </div>

      {wccQueueRemaining > 0 && (
        <div className="rounded-md border border-primary/30 bg-primary/5 px-4 py-2 text-sm text-primary">
          Prefilled from a WCC conversion. {wccQueueRemaining} more invoice{wccQueueRemaining === 1 ? "" : "s"} will
          follow after you save this one (split by reimbursable/markup).
        </div>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit as any)} className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader><CardTitle className="text-lg">Invoice Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-[1.6fr_1fr_1fr] gap-2 sm:gap-3 bg-muted/30 p-3 rounded-md border">
                  <FormField control={form.control} name="uiMonth" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs text-muted-foreground">Month</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger className="h-8 text-sm"><SelectValue placeholder="Month" /></SelectTrigger></FormControl>
                        <SelectContent>{MONTHS.map((m) => (<SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>))}</SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="uiYear" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs text-muted-foreground">Year</FormLabel>
                      <FormControl><Input className="h-8 text-sm" placeholder="YYYY" maxLength={4} {...field} /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="uiSeq" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs text-muted-foreground">Sequence No</FormLabel>
                      <FormControl><Input className="h-8 text-sm bg-muted font-mono" readOnly placeholder="Auto" {...field} /></FormControl>
                    </FormItem>
                  )} />
                </div>

                <FormField control={form.control} name="invoiceNumber" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Invoice Number</FormLabel>
                    <FormControl><Input placeholder="Auto-generated or enter manually" {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="invoiceDate" render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel>Invoice Date</FormLabel>
                    <Popover>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button variant={"outline"} className={cn("w-full pl-3 text-left font-normal", !field.value && "text-muted-foreground")}>
                            {field.value ? format(new Date(field.value + "T00:00:00"), "MMM dd, yyyy") : <span>Pick a date</span>}
                            <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={field.value ? new Date(field.value + "T00:00:00") : undefined} onSelect={(date) => field.onChange(date ? format(date, "yyyy-MM-dd") : "")} initialFocus />
                      </PopoverContent>
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="clientId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Client</FormLabel>
                    <Select onValueChange={(val) => {
                      const numId = Number(val);
                      field.onChange(numId);
                      const selected = clients.find(c => c.id === numId);
                      if (selected) form.setValue("clientCode", selected.code, { shouldValidate: true });
                    }} value={field.value ? String(field.value) : ""}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger></FormControl>
                      <SelectContent>
                        {clients.map((c) => (<SelectItem key={c.id} value={String(c.id)}>{c.code} – {c.name}</SelectItem>))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />

                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="invoiceType" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Type</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="PO">PO</SelectItem>
                          <SelectItem value="NON_PO">NON PO</SelectItem>
                          <SelectItem value="NONE">NONE</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="currency" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Currency</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Select currency" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="NGN">NGN (₦)</SelectItem>
                          <SelectItem value="USD">USD ($)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                {clientCode === "ESSO" && watchedCurrency === "USD" && (
                  <FormField control={form.control} name="essoPayee" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Payment To</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Select payee" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="UNL">Uniterm Nigeria Limited (UNLES)</SelectItem>
                          <SelectItem value="HELIX">Helix Energy Solutions (HEGES, USD only)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                )}

                <FormField control={form.control} name="markupPercent" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Service Charge / Markup</FormLabel>
                    <FormControl>
                      <MarkupSelect
                        value={field.value}
                        amount={form.watch("markupAmount") ?? null}
                        currencySymbol={currencySymbol}
                        onChange={({ percent, amount }) => {
                          field.onChange(percent);
                          form.setValue("markupAmount", amount);
                          if (percent > 0 || amount) form.setValue("applyVatOnSubtotal", false);
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                {!hasMarkup && (
                  <FormField control={form.control} name="applyVatOnSubtotal" render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-3 bg-muted/20">
                      <FormControl>
                        <input type="checkbox" className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary mt-0.5 cursor-pointer" checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="cursor-pointer text-sm font-medium">Calculate 7.5% VAT on Subtotal A</FormLabel>
                        <p className="text-xs text-muted-foreground">No service charge applied. Check this option if VAT is required directly on Subtotal A.</p>
                      </div>
                    </FormItem>
                  )} />
                )}

                {invoiceType === "PO" ? (
                  <>
                    <FormField control={form.control} name="poNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel>PO Number</FormLabel>
                        <FormControl><Input placeholder="e.g. P228406" {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    {(clientCode === "ESSO" || clientCode === "REN" || clientCode === "SNEPCO") && (
                      <FormField control={form.control} name="seNumber" render={({ field }) => (
                        <FormItem>
                          <FormLabel>{clientCode === "ESSO" ? "SE Number" : "Service Entry"}</FormLabel>
                          <FormControl><Input placeholder="e.g. 1005058051" {...field} value={field.value || ""} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    )}
                  </>
                ) : (
                  <FormField control={form.control} name="nonPoRefNo" render={({ field }) => (
                    <FormItem>
                      <FormLabel>NON PO REF NO</FormLabel>
                      <FormControl><Input placeholder="e.g. BORR/UNL/HR/OSP/003" {...field} value={field.value || ""} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-lg">Project Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <FormField control={form.control} name="rigWellName" render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {clientCode === "ESSO" || clientCode === "REN" || clientCode === "SNEPCO" ? "Well Name" : "Rig/Well/Vessel Name"}
                      {clientCode === "SNEPCO" && <span className="text-muted-foreground font-normal"> (Optional)</span>}
                    </FormLabel>
                    {clientCode === "ESSO" ? (
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Select well" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="ERHA">ERHA</SelectItem>
                          <SelectItem value="USAN">USAN</SelectItem>
                        </SelectContent>
                      </Select>
                    ) : (
                      <FormControl><Input placeholder="e.g. NATT" {...field} value={field.value || ""} /></FormControl>
                    )}
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="period" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Period</FormLabel>
                    <FormControl><Input placeholder={clientCode === "ESSO" ? "e.g. 14.11.2024 - 27.11.2024" : "e.g. JULY 2026"} {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="contractNo" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contract No (Optional)</FormLabel>
                    <FormControl><Input placeholder="" {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="paymentTermsDays" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment terms (days)</FormLabel>
                    <FormControl>
                      <Input type="number" min={0} placeholder={clientTermsDefault != null ? String(clientTermsDefault) : ""} {...field} value={field.value ?? ""} />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      {clientTermsDefault != null ? `Default: ${clientTermsDefault} days (client setting). ` : ""}Leave empty to use the default, or type this invoice's own terms. Due date = sent date (or invoice date) + these days.
                    </p>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="preparedBy" render={({ field }) => (
                  <FormItem>
                    <PreparedBySelect value={field.value || ""} onChange={field.onChange} />
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="description" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Invoice Description</FormLabel>
                    <FormControl><Input placeholder="Brief description of the invoice..." {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <div className="space-y-2 pt-2 border-t mt-4">
                  <label className="flex items-center gap-2 text-sm font-medium"><Paperclip className="h-4 w-4" />Attach Documents</label>
                  <Input type="file" multiple accept={UPLOAD_ACCEPT} onChange={(e) => { if (e.target.files) { const { ok, rejected } = splitAllowed(Array.from(e.target.files)); if (rejected.length) errorDialog({ title: "Some files were not added", message: `${NOT_ALLOWED_MESSAGE}\n\nNot added: ${rejected.join(", ")}` }); setFiles(ok); } }} className="text-sm text-muted-foreground file:bg-muted file:text-muted-foreground file:border-0 file:rounded-md file:px-4 file:py-1 hover:file:bg-muted/80 cursor-pointer" />
                  <p className="text-[11px] text-muted-foreground">You can select and attach multiple files simultaneously (PDF, PNG, JPG).</p>
                  {files.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs font-semibold text-foreground">Selected Files ({files.length}):</p>
                      <ul className="space-y-1 max-h-36 overflow-y-auto pr-1">
                        {files.map((f, i) => (
                          <li key={i} className="flex items-center justify-between bg-muted/50 px-2.5 py-1.5 rounded text-xs border">
                            <span className="truncate max-w-[220px] text-muted-foreground">{f.name}</span>
                            <button type="button" onClick={() => setFiles(files.filter((_, idx) => idx !== i))} className="text-destructive hover:text-destructive/80 p-0.5"><X className="h-3.5 w-3.5" /></button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-lg">Line Items</CardTitle></CardHeader>
            <CardContent>
              <div className="border rounded-md overflow-hidden">
                <table className="block w-full text-sm md:table">
                  <thead className="hidden bg-muted/50 font-medium md:table-header-group">
                    <tr>
                      <th className="p-3 text-left w-12">S/N</th>
                      <th className="p-3 text-left">Description</th>
                      <th className="p-3 text-right w-20">Qty</th>
                      <th className="p-3 text-right w-32">Rate</th>
                      <th className="p-3 text-right w-32">Amount</th>
                      <th className="p-3 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="block divide-y md:table-row-group">
                    {fields.map((field, index) => (
                      <tr key={field.id} className="grid grid-cols-3 gap-x-2 gap-y-2 p-3 md:table-row md:p-0">
                        <td className="col-span-2 row-start-1 self-center text-sm font-medium text-muted-foreground md:table-cell md:p-3 md:font-normal"><span className="md:hidden">Item </span>{index + 1}</td>
                        <td className="col-span-3 md:table-cell md:p-2">
                          <FormField control={form.control} name={`lineItems.${index}.description`} render={({ field }) => (
                            <FormItem className="space-y-0">
                              <FormControl><Input {...field} className="bg-transparent focus-visible:ring-1 md:border-0" placeholder="Description" /></FormControl>
                            </FormItem>
                          )} />
                        </td>
                        <td className="md:table-cell md:p-2">
                          <span className="mb-1 block text-[11px] text-muted-foreground md:hidden">Qty</span>
                          <FormField control={form.control} name={`lineItems.${index}.qty`} render={({ field }) => (
                            <FormItem className="space-y-0">
                              <FormControl><Input type="number" step="0.01" {...field} className="bg-transparent text-right focus-visible:ring-1 md:border-0" /></FormControl>
                            </FormItem>
                          )} />
                        </td>
                        <td className="md:table-cell md:p-2">
                          <span className="mb-1 block text-[11px] text-muted-foreground md:hidden">Rate</span>
                          <FormField control={form.control} name={`lineItems.${index}.rate`} render={({ field }) => (
                            <FormItem className="space-y-0">
                              <FormControl><Input type="number" step="0.01" {...field} className="bg-transparent text-right focus-visible:ring-1 md:border-0" /></FormControl>
                            </FormItem>
                          )} />
                        </td>
                        <td className="rounded-md bg-muted/20 px-2 py-1 text-right text-sm font-medium md:table-cell md:rounded-none md:p-3">
                          <span className="mb-1 block text-left text-[11px] font-normal text-muted-foreground md:hidden">Amount</span>
                          {((lineItems[index]?.qty || 0) * (lineItems[index]?.rate || 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="col-start-3 row-start-1 justify-self-end md:table-cell md:p-2 md:text-center">
                          <Button type="button" variant="ghost" size="icon" className="text-destructive hover:text-destructive hover:bg-destructive/10 h-8 w-8" onClick={() => remove(index)} disabled={fields.length === 1}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="block md:table-footer-group">
                    <tr className="block md:table-row">
                      <td colSpan={6} className="block border-t bg-muted/10 p-3 md:table-cell">
                        <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => append({ serialNo: fields.length + 1, description: "", qty: 1, rate: 0, amount: 0 })}>
                          <Plus className="mr-2 h-4 w-4" /> Add Line Item
                        </Button>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="mt-6 flex justify-end">
                <div className="w-full sm:w-80 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Sub Total A:</span>
                    <span className="font-medium">{currencySymbol}{subTotalA.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>

                  {hasMarkup ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{markupAmount ? "Service Charge" : `${markupPercent}% Service Charge`}:</span>
                        <span className="font-medium">{currencySymbol}{serviceCharge.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                      <div className="flex justify-between border-t pt-2">
                        <span className="font-medium">Sub Total B:</span>
                        <span className="font-medium">{currencySymbol}{subTotalB.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">7.5% VAT (on service charge):</span>
                        <span className="font-medium">{currencySymbol}{vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                    </>
                  ) : applyVatOnSubtotal ? (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">7.5% VAT (on Subtotal A):</span>
                      <span className="font-medium">{currencySymbol}{vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  ) : null}

                  <div className="flex justify-between border-t border-primary/20 pt-3 text-base">
                    <span className="font-bold">Total:</span>
                    <span className="font-bold">{currencySymbol}{total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {isProforma ? (
            <Card>
              <CardHeader><CardTitle>Payment</CardTitle></CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                A pro forma has no bank details. They are added when you convert it to an invoice.
              </CardContent>
            </Card>
          ) : (
          <Card>
            <CardHeader><CardTitle>Payment</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Button type="button" variant={paymentMode === "single" ? "default" : "outline"} size="sm" onClick={() => form.setValue("paymentMode", "single", { shouldDirty: true })}>Single bank account</Button>
                <Button type="button" variant={paymentMode === "split" ? "default" : "outline"} size="sm" onClick={() => form.setValue("paymentMode", "split", { shouldDirty: true })}>Split across accounts</Button>
              </div>

              {paymentMode === "single" ? (
                <FormField control={form.control} name="bankAccountId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Bank Account</FormLabel>
                    <Select onValueChange={(v) => field.onChange(Number(v))} value={field.value ? String(field.value) : ""}>
                      <FormControl>
                        <SelectTrigger className="disabled:opacity-60"><SelectValue placeholder={accountsForInvoiceCurrency.length ? `Select a ${watchedCurrency} account` : `No ${watchedCurrency} bank account configured`} /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {accountsForInvoiceCurrency.map((a) => (<SelectItem key={a.id} value={String(a.id)}>{a.bankName} — {a.accountNumber}</SelectItem>))}
                      </SelectContent>
                    </Select>
                    {defaultBankFor(watchedCurrency) ? (
                      <p className="text-xs text-muted-foreground">Starts on this client's default {watchedCurrency} account. Pick another one for this invoice if needed.</p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">Only accounts in {watchedCurrency} are shown — the invoice's currency and the paying account must match.</p>
                    <FormMessage />
                  </FormItem>
                )} />
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">Percentages must total 100%. Each split's payable currency can differ from the invoice's own currency ({watchedCurrency}).</p>
                    <Badge variant={splitsPercentTotal === 100 ? "default" : "secondary"}>{splitsPercentTotal}% of 100%</Badge>
                  </div>
                  {splitFields.map((field, index) => {
                    const rowPayableIn = watchedSplits[index]?.payableIn || "NGN";
                    const rowAccounts = bankAccounts.filter((a) => a.currency === rowPayableIn);
                    const rowPercent = Number(watchedSplits[index]?.percent) || 0;
                    const rowAmount = (total * rowPercent) / 100;
                    return (
                      <div key={field.id} className="p-3 border rounded-lg space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <FormField control={form.control} name={`splits.${index}.percent`} render={({ field: f }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Percent</FormLabel>
                              <FormControl><Input type="number" step="0.01" {...f} /></FormControl>
                            </FormItem>
                          )} />
                          <FormField control={form.control} name={`splits.${index}.payableIn`} render={({ field: f }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Payable In</FormLabel>
                              <Select onValueChange={(v) => { f.onChange(v); form.setValue(`splits.${index}.bankAccountId`, (defaultBankFor(v as "NGN" | "USD") ?? undefined) as any, { shouldDirty: true }); }} value={f.value}>
                                <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                                <SelectContent><SelectItem value="NGN">NGN</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent>
                              </Select>
                            </FormItem>
                          )} />
                          <FormField control={form.control} name={`splits.${index}.bankAccountId`} render={({ field: f }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Bank Account{defaultBankFor(rowPayableIn as "NGN" | "USD") ? " (client default)" : ""}</FormLabel>
                              <Select onValueChange={(v) => f.onChange(Number(v))} value={f.value ? String(f.value) : ""}>
                                <FormControl><SelectTrigger className="disabled:opacity-60"><SelectValue placeholder={rowAccounts.length ? "Select account" : `No ${rowPayableIn} account`} /></SelectTrigger></FormControl>
                                <SelectContent>{rowAccounts.map((a) => (<SelectItem key={a.id} value={String(a.id)}>{a.bankName} — {a.accountNumber}</SelectItem>))}</SelectContent>
                              </Select>
                            </FormItem>
                          )} />
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t">
                          <span>{rowPercent}% → {rowPayableIn === "USD" ? "$" : "₦"}{rowAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          <button type="button" onClick={() => removeSplit(index)} className="text-destructive hover:text-destructive/80"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                    );
                  })}
                  <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => appendSplit({ percent: 0, payableIn: watchedCurrency, bankAccountId: (defaultBankFor(watchedCurrency) ?? undefined) as any })}>
                    <Plus className="mr-2 h-4 w-4" /> Add Split
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
          )}

          <div className="flex justify-end gap-4">
            <Button type="button" variant="outline" onClick={() => setLocation("/")}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {isUploading ? "Saving..." : isProforma ? "Save Pro Forma" : "Save Invoice"}
            </Button>
          </div>
        </form>
      </Form>
      <InvoiceProgressDialog
        state={progress.state}
        onClose={() => {
          progress.close();
          if (savedIdRef.current) setLocation(`/invoices/${savedIdRef.current}`);
        }}
        closeLabel={savedIdRef.current ? "Open invoice" : "Close"}
      />
    </div>
  );
}