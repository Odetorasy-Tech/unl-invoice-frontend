// @ts-nocheck  (kept from the original; remove once the project type-checks cleanly)
//
// Serves BOTH routes:
//   /invoices/:id/edit  -> update the invoice
//   /invoices/:id/copy  -> pre-fill a NEW invoice from an existing one
//
// Register in your router:
//   <Route path="/invoices/:id/edit" component={InvoiceEditPage} />
//   <Route path="/invoices/:id/copy" component={InvoiceEditPage} />
import { errorDialog } from "@/components/feedback";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UPLOAD_ACCEPT, splitAllowed, NOT_ALLOWED_MESSAGE, isAllowedFile } from "@/lib/allowed-files";
import { MarkupSelect } from "@/components/markup-select";
import { useLocation, useRoute } from "wouter";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarIcon, Copy, Plus, Trash2, ArrowLeft, Loader2, Save, Paperclip, X, Wand2 } from "lucide-react";

import {
  useUpdateInvoice,
  useCreateInvoice,
  useGetInvoice,
  useListClients,
  useListInvoices,
  useListBankAccounts,
  useAddInvoiceDocument,
  getInvoice,
  listInvoiceDocuments,
  getListInvoicesQueryKey,
  getGetInvoiceQueryKey,
  getListInvoiceDocumentsQueryKey,
} from "@/api-client";
import type { InvoiceInput, BankAccount } from "@/api-client";
import { clientDefaultBank } from "@/api-client";
import { preparedByPayload } from "@/lib/prepared-by";
import { PreparedBySelect } from "@/components/prepared-by-select";

import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import {
  allocateInvoiceNumbers,
  buildInvoicePrefix,
  calcTotals,
  currencySymbol,
  fmtMoney,
  toDateInput,
  toNum,
} from "@/lib/invoice-utils";

const ESSO_WELLS = ["ERHA", "USAN"];
const isWellClient = (code: string) => code === "ESSO" || code === "REN" || code === "SNEPCO";

const lineItemSchema = z.object({
  serialNo: z.number().min(1),
  description: z.string().min(1, "Required"),
  qty: z.coerce.number().refine((v) => v !== 0, { message: "Cannot be zero" }),
  rate: z.coerce.number().refine((v) => v !== 0, { message: "Cannot be zero" }),
  amount: z.number(),
});

/** "" = follow the client's default (null); otherwise the invoice's own terms in days. */
function termsPayload(v: string | null | undefined): number | null {
  const t = String(v ?? "").trim();
  return t === "" ? null : Math.max(0, Math.round(Number(t)) || 0);
}

const invoiceSchema = z.object({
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
  description: z.string().optional().nullable(),
  lineItems: z.array(lineItemSchema).min(1, "At least one line item is required"),
  paymentMode: z.enum(["single", "split"]).default("single"),
  bankAccountId: z.coerce.number().optional().nullable(),
  splits: z
    .array(
      z.object({
        percent: z.coerce.number().min(0).max(100),
        payableIn: z.enum(["NGN", "USD"]),
        bankAccountId: z.coerce.number().min(1, "Choose a bank account"),
      }),
    )
    .optional(),
});

type FormValues = z.infer<typeof invoiceSchema>;

const EMPTY_VALUES: FormValues = {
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
};

/**
 * Maps an API invoice to form values.
 *
 * Why fields used to come out blank:
 *  - numeric columns arrive as strings ("10.00"), so <Select value="10.00"> matched no option
 *    and z.number() rejected `amount`;
 *  - the invoice's bank account was filtered out of the dropdown when it was inactive or in a
 *    different currency than the invoice;
 *  - Esso well names that differed in case from ERHA / USAN matched nothing;
 *  - `splits: []` was always forced, so split invoices opened in an empty "split" mode;
 *  - the form was initialised once per component instance, so switching invoices kept old values.
 */
function invoiceToFormValues(invoice: any, clients: any[], mode: "edit" | "copy", existingNumbers: string[]): FormValues {
  const today = format(new Date(), "yyyy-MM-dd");
  const client = clients.find((c) => c.id === invoice.clientId);
  const clientCode = client?.code ?? "";

  const invoiceDate = mode === "copy" ? today : toDateInput(invoice.invoiceDate, today);
  const invoiceNumber =
    mode === "copy"
      ? allocateInvoiceNumbers(buildInvoicePrefix(clientCode, invoiceDate), existingNumbers)[0]
      : invoice.invoiceNumber ?? "";

  let rigWellName = invoice.rigWellName ?? "";
  if (clientCode === "ESSO") {
    const match = ESSO_WELLS.find((w) => w === String(rigWellName).trim().toUpperCase());
    if (match) rigWellName = match;
  }

  return {
    ...EMPTY_VALUES,
    invoiceNumber,
    invoiceDate,
    clientId: invoice.clientId ?? 0,
    clientCode,
    invoiceType: invoice.invoiceType ?? "PO",
    poNumber: invoice.poNumber ?? "",
    seNumber: invoice.seNumber ?? "",
    nonPoRefNo: invoice.nonPoRefNo ?? "",
    rigWellName,
    period: invoice.period ?? "",
    contractNo: invoice.contractNo ?? "",
    paymentTermsDays: (invoice as any).paymentTermsDays != null ? String((invoice as any).paymentTermsDays) : "",
    // A copy is a new document: leave blank so it defaults to the current user.
    preparedBy: mode === "copy" ? "" : invoice.preparedBy ?? "",
    currency: invoice.currency ?? "NGN",
    markupPercent: toNum(invoice.markupPercent, 0),
    markupAmount: (invoice as any).markupAmount != null ? toNum((invoice as any).markupAmount) : null,
    applyVatOnSubtotal: !!invoice.applyVatOnSubtotal,
    description: invoice.description ?? "",
    lineItems: (invoice.lineItems?.length ? invoice.lineItems : EMPTY_VALUES.lineItems).map((li: any, idx: number) => {
      const qty = toNum(li.qty, 1);
      const rate = toNum(li.rate, 0);
      return { serialNo: idx + 1, description: li.description ?? "", qty, rate, amount: qty * rate };
    }),
    // A split invoice is one sibling of a batch: edit it against its own account.
    paymentMode: "single",
    bankAccountId: invoice.bankAccountId ? Number(invoice.bankAccountId) : undefined,
    splits: [],
  };
}

const listFrom = (x: any): any[] => (Array.isArray(x) ? x : x?.data || []);

export default function InvoiceEditPage() {
  const [, setLocation] = useLocation();
  const [isCopyRoute, copyParams] = useRoute("/invoices/:id/copy");
  const [, editParams] = useRoute("/invoices/:id/edit");
  const mode: "edit" | "copy" = isCopyRoute ? "copy" : "edit";
  const invoiceId = Number((copyParams ?? editParams)?.id) || 0;

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const progress = useProgressModal();

  const [files, setFiles] = useState<File[]>([]);
  const failedFilesRef = useRef<File[]>([]);
  const savedRef = useRef<{ ids: number[]; redirectId: number; attached: number; total: number | null } | null>(null);

  const { data: invoice, isLoading: invoiceLoading } = useGetInvoice(invoiceId);
  const { data: clientsData, isLoading: clientsLoading } = useListClients();
  const { data: bankAccountsData, isLoading: banksLoading } = useListBankAccounts();
  const { data: allInvoicesData, isLoading: listLoading } = useListInvoices(undefined, {
    query: { enabled: mode === "copy", queryKey: getListInvoicesQueryKey() },
  });

  const clients = useMemo(() => listFrom(clientsData), [clientsData]);
  const allBankAccounts: BankAccount[] = useMemo(() => listFrom(bankAccountsData), [bankAccountsData]);
  const existingNumbers: string[] = useMemo(
    () => listFrom(allInvoicesData).map((i: any) => i.invoiceNumber).filter(Boolean),
    [allInvoicesData],
  );

  const updateMutation = useUpdateInvoice();
  const createMutation = useCreateInvoice();
  const addDocument = useAddInvoiceDocument();

  const form = useForm<FormValues>({ resolver: zodResolver(invoiceSchema), defaultValues: EMPTY_VALUES });

  // ── Hydrate once per (mode, invoice), only when EVERYTHING the form depends on has loaded ──
  const initializedFor = useRef<string | null>(null);
  const ready = !!invoice && !clientsLoading && !banksLoading && !(mode === "copy" && listLoading);
  useEffect(() => {
    const key = `${mode}:${invoiceId}`;
    if (!ready || initializedFor.current === key) return;
    initializedFor.current = key;
    form.reset(invoiceToFormValues(invoice, clients, mode, existingNumbers));
    setFiles([]);
  }, [ready, mode, invoiceId, invoice, clients, existingNumbers, form]);

  const clientCode = form.watch("clientCode");
  const watchedCurrency = form.watch("currency");
  const watchedEssoPayee = form.watch("essoPayee");
  const invoiceType = form.watch("invoiceType");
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
  }, [watchedClientIdForBank, watchedCurrency, clients.length, allBankAccounts.length, paymentMode, JSON.stringify(watchedSplitsForBank.map((r: { payableIn?: string; bankAccountId?: number }) => [r?.payableIn, r?.bankAccountId]))]);
  const watchedSplits = form.watch("splits") || [];
  const lineItems = form.watch("lineItems");
  const markupPercent = form.watch("markupPercent");
  const markupAmount = form.watch("markupAmount") ?? null;
  const hasMarkup = toNum(markupPercent) > 0 || toNum(markupAmount) > 0;
  const applyVatOnSubtotal = form.watch("applyVatOnSubtotal");
  const watchedNumber = form.watch("invoiceNumber");
  const selectedBankId = Number(form.watch("bankAccountId")) || 0;

  // Esso payee constraints
  useEffect(() => {
    if (clientCode !== "ESSO") {
      if (watchedEssoPayee !== "UNL") form.setValue("essoPayee", "UNL");
      return;
    }
    if (watchedEssoPayee === "HELIX" && watchedCurrency !== "USD") {
      form.setValue("currency", "USD", { shouldDirty: true });
    }
  }, [clientCode, watchedEssoPayee, watchedCurrency, form]);

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "lineItems" });
  const { fields: splitFields, append: appendSplit, remove: removeSplit } = useFieldArray({ control: form.control, name: "splits" });

  const activeBanks = useMemo(() => allBankAccounts.filter((a) => a.active), [allBankAccounts]);

  // Include the invoice's CURRENT account even if it is inactive / another currency, so it never renders blank.
  const singleBankOptions = useMemo(() => {
    const base = activeBanks.filter((a) => a.currency === watchedCurrency);
    const selected = allBankAccounts.find((a) => a.id === selectedBankId);
    return selected && !base.some((a) => a.id === selected.id) ? [...base, selected] : base;
  }, [activeBanks, allBankAccounts, watchedCurrency, selectedBankId]);


  const wellOptions = useMemo(() => {
    const current = form.getValues("rigWellName");
    return current && !ESSO_WELLS.includes(current) ? [...ESSO_WELLS, current] : ESSO_WELLS;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientCode, ready]);

  const splitsPercentTotal = watchedSplits.reduce((s, x) => s + toNum(x?.percent), 0);
  const { subTotalA, serviceCharge, subTotalB, vat, total } = useMemo(
    () => calcTotals({ lineItems, markupPercent, markupAmount, applyVatOnSubtotal }),
    [lineItems, markupPercent, markupAmount, applyVatOnSubtotal],
  );
  const sym = currencySymbol(watchedCurrency);

  const numberTaken = mode === "copy" && !!watchedNumber && existingNumbers.includes(watchedNumber.trim());

  const autoNumber = useCallback(() => {
    const code = form.getValues("clientCode");
    const date = form.getValues("invoiceDate");
    if (!code || !date) return;
    form.setValue("invoiceNumber", allocateInvoiceNumbers(buildInvoicePrefix(code, date), existingNumbers)[0], {
      shouldDirty: true,
      shouldValidate: true,
    });
  }, [form, existingNumbers]);

  // ── File picking: append (not replace), de-dupe, allow re-picking the same file ──
  const addFiles = (picked: FileList | null) => {
    if (!picked) return;
    const { ok, rejected } = splitAllowed(Array.from(picked));
    if (rejected.length) errorDialog({ title: "Some files were not added", message: `${NOT_ALLOWED_MESSAGE}\n\nNot added: ${rejected.join(", ")}` });
    setFiles((prev) => {
      const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
      const seen = new Set(prev.map(key));
      return [...prev, ...ok.filter((f) => !seen.has(key(f)))];
    });
  };

  // ── Submit pipeline: details -> files -> final check -> done ──
  const runFilesPhase = async (ids: number[], toUpload: File[]) => {
    const plural = toUpload.length === 1 ? "file" : "files";
    progress.begin("files", `Uploading ${toUpload.length} ${plural} in parallel…`);
    const { uploaded, failed } = await uploadFilesConcurrently(toUpload, {
      onProgress: (p) => {
        progress.setFiles(p);
        progress.detail("files", `${p.filter((x) => x.status === "done").length} of ${p.length} uploaded`);
      },
    });

    if (uploaded.length > 0) {
      progress.detail("files", "Attaching documents…");
      await attachDocuments(ids, uploaded.map(toDocInput), (id, data) => addDocument.mutateAsync({ id, data }));
      if (savedRef.current) savedRef.current.attached += uploaded.length;
    }

    if (failed.length > 0) {
      failedFilesRef.current = failed.map((f) => f.file);
      progress.fail(
        `${failed.length} of ${toUpload.length} file(s) failed: ${failed.map((f) => f.file.name).join(", ")}. ` +
          `The invoice itself is saved.`,
      );
      return false;
    }
    failedFilesRef.current = [];
    progress.complete("files", `${toUpload.length} ${plural} attached`);
    return true;
  };

  const runFinalCheck = async () => {
    const saved = savedRef.current!;
    progress.begin("check", "Confirming everything was saved correctly…");
    try {
      const [fresh, docs] = await Promise.all([
        getInvoice(saved.redirectId),
        saved.attached > 0 ? listInvoiceDocuments(saved.redirectId) : Promise.resolve([]),
      ]);
      const problems: string[] = [];
      if (saved.total !== null && Math.abs(toNum(fresh.total) - saved.total) > 0.01) {
        problems.push(`Saved total ${fmtMoney(fresh.total)} differs from the form total ${fmtMoney(saved.total)}.`);
      }
      if (docs.length < saved.attached) {
        problems.push(`Only ${docs.length} of ${saved.attached} documents show on the invoice.`);
      }
      if (problems.length) {
        progress.fail(problems.join(" "));
        return false;
      }
    } catch (err: any) {
      progress.fail(`Could not verify the saved invoice: ${err?.message ?? "unknown error"}`);
      return false;
    }

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey() }),
      ...saved.ids.map((id) => queryClient.invalidateQueries({ queryKey: getGetInvoiceQueryKey(id) })),
      ...saved.ids.map((id) => queryClient.invalidateQueries({ queryKey: getListInvoiceDocumentsQueryKey(id) })),
    ]);
    progress.complete("check", "Totals and documents verified");
    return true;
  };

  const goToInvoice = () => {
    if (savedRef.current) setLocation(`/invoices/${savedRef.current.redirectId}`);
  };

  const finishFlow = async () => {
    const ok = await runFinalCheck();
    if (!ok) return;
    progress.finish(mode === "copy" ? "New invoice created. Opening it…" : "Invoice updated. Opening it…");
    toast({ title: mode === "copy" ? "Invoice copied successfully" : "Invoice updated successfully" });
    setTimeout(goToInvoice, 1200);
  };

  const retryFailedFiles = async () => {
    const saved = savedRef.current;
    if (!saved || failedFilesRef.current.length === 0) return;
    progress.clearError();
    try {
      if (await runFilesPhase(saved.ids, failedFilesRef.current)) await finishFlow();
    } catch (err: any) {
      progress.fail(err?.message || "Retry failed");
    }
  };

  const onSubmit = async (values: FormValues) => {
    const { applyVatOnSubtotal: vatFlag, essoPayee, clientCode: _cc, paymentMode: pm, bankAccountId: singleBank, splits: rawSplits, preparedBy, ...apiData } = values;

    if (numberTaken) {
      toast({ title: "Invoice number already exists", description: "Pick a new number or press Auto number.", variant: "destructive" });
      return;
    }

    let splits: InvoiceInput["splits"] | undefined;
    let bankAccountId: number;

    if ((invoice as any)?.isProforma) {
      bankAccountId = undefined as unknown as number; // pro forma: no bank (the server ignores it)
    } else if (pm === "split") {
      const clean = (rawSplits || []).filter((s) => s.bankAccountId);
      if (clean.length === 0) return toast({ title: "Add at least one payment split", variant: "destructive" });
      const sum = clean.reduce((a, s) => a + toNum(s.percent), 0);
      if (Math.round(sum * 100) / 100 !== 100) {
        return toast({ title: "Splits must total 100%", description: `Current total: ${sum}%.`, variant: "destructive" });
      }
      splits = clean;
      bankAccountId = clean[0].bankAccountId;
    } else {
      if (!singleBank) {
        return toast({ title: "Choose a bank account", description: "Select which account this invoice is paid into.", variant: "destructive" });
      }
      bankAccountId = singleBank as number;
    }

    const input: InvoiceInput = {
      ...apiData,
      bankAccountId,
      ...(splits ? { splits } : {}),
      ...({ paymentTermsDays: termsPayload(apiData.paymentTermsDays) } as any),
      rigWellName: apiData.rigWellName ?? "",
      applyVatOnSubtotal: vatFlag,
      ...preparedByPayload(preparedBy, invoice?.preparedBy, mode === "edit"),
      lineItems: apiData.lineItems.map((item, index) => ({ ...item, serialNo: index + 1, amount: toNum(item.qty) * toNum(item.rate) })),
    };

    savedRef.current = null;
    failedFilesRef.current = [];
    progress.start(mode === "copy" ? "Creating invoice copy" : "Updating invoice");

    try {
      progress.begin("details", mode === "copy" ? "Creating the new invoice…" : "Saving your changes…");
      let ids: number[];
      if (mode === "copy") {
        const res: any = await createMutation.mutateAsync({ data: input });
        ids = (Array.isArray(res) ? res : [res]).map((r) => r.id);
      } else {
        await updateMutation.mutateAsync({ id: invoiceId, data: input });
        ids = [invoiceId];
      }
      savedRef.current = { ids, redirectId: ids[0], attached: 0, total: splits ? null : total };
      progress.complete("details", ids.length > 1 ? `${ids.length} invoices saved` : "Invoice saved");

      if (files.length > 0) {
        if (!(await runFilesPhase(ids, files))) return; // modal stays open with Retry / Close
      } else {
        progress.skip("files", "No files to upload");
      }
      await finishFlow();
    } catch (err: any) {
      progress.fail(err?.message || "Something went wrong while saving the invoice.");
    }
  };

  if (!ready) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 pb-20 mt-10">
        <Skeleton className="h-8 w-[200px]" />
        <Skeleton className="h-[400px] w-full" />
      </div>
    );
  }

  const isBusy = progress.state.open;
  const backTo = `/invoices/${invoiceId}`;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20">
      <div className="flex items-center gap-4">
        <Button variant="outline" size="icon" onClick={() => setLocation(backTo)}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">
          {mode === "copy" ? `Copy Invoice #${invoice?.invoiceNumber}` : `Edit Invoice #${invoice?.invoiceNumber}`}
        </h1>
      </div>

      {mode === "copy" && (
        <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
          <Copy className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <p className="text-muted-foreground">
            Everything below is pre-filled from invoice <b className="text-foreground">#{invoice?.invoiceNumber}</b>. Change whatever
            you need, then create the new invoice. The original is not touched, and its attached documents are not copied.
          </p>
        </div>
      )}

      {mode === "edit" && invoice?.isSplit && (
        <div className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
          This invoice is one part of a split payment ({toNum(invoice.splitPercent)}% paid in {invoice.splitCurrency}). You are editing
          this part against its own bank account.
        </div>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader><CardTitle className="text-lg">Invoice Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <FormField control={form.control} name="invoiceNumber" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Invoice Number</FormLabel>
                    <div className="flex gap-2">
                      <FormControl><Input placeholder="Invoice Number" {...field} value={field.value || ""} /></FormControl>
                      {mode === "copy" && (
                        <Button type="button" variant="outline" onClick={autoNumber} className="shrink-0 gap-1.5">
                          <Wand2 className="h-4 w-4" /> Auto
                        </Button>
                      )}
                    </div>
                    {numberTaken && <p className="text-xs text-destructive">This number is already used by another invoice.</p>}
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="invoiceDate" render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel>Invoice Date</FormLabel>
                    <Popover>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button variant="outline" className={cn("w-full pl-3 text-left font-normal", !field.value && "text-muted-foreground")}>
                            {field.value ? format(new Date(field.value + "T00:00:00"), "MMM dd, yyyy") : <span>Pick a date</span>}
                            <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={field.value ? new Date(field.value + "T00:00:00") : undefined} onSelect={(d) => field.onChange(d ? format(d, "yyyy-MM-dd") : "")} initialFocus />
                      </PopoverContent>
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="clientId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Client</FormLabel>
                    <Select
                      onValueChange={(val) => {
                        const id = Number(val);
                        field.onChange(id);
                        const selected = clients.find((c) => c.id === id);
                        if (selected) form.setValue("clientCode", selected.code, { shouldValidate: true });
                      }}
                      value={field.value ? String(field.value) : ""}
                    >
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
                      <Select
                        onValueChange={(v) => {
                          field.onChange(v);
                          // a bank account in the old currency can no longer be valid for a single-account invoice
                          const acct = allBankAccounts.find((a) => a.id === (Number(form.getValues("bankAccountId")) || 0));
                          if (acct && acct.currency !== v) form.setValue("bankAccountId", undefined, { shouldDirty: true });
                        }}
                        value={field.value || ""}
                      >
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

                <FormField control={form.control} name="markupPercent" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Service Charge / Markup</FormLabel>
                    <FormControl>
                      <MarkupSelect
                        value={toNum(field.value)}
                        amount={markupAmount}
                        currencySymbol={sym}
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
                        <input type="checkbox" className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary mt-0.5 cursor-pointer" checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />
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
                    {isWellClient(clientCode) && (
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
                    <FormLabel>{isWellClient(clientCode) ? "Well Name" : "Rig/Well/Vessel Name"}</FormLabel>
                    {clientCode === "ESSO" ? (
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Select well" /></SelectTrigger></FormControl>
                        <SelectContent>
                          {wellOptions.map((w) => (<SelectItem key={w} value={w}>{w}</SelectItem>))}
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
                    <FormControl><Input placeholder="e.g. JULY 2026" {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="contractNo" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contract No (Optional)</FormLabel>
                    <FormControl><Input {...field} value={field.value || ""} /></FormControl>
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
                  <Input
                    type="file"
                    multiple
                    accept={UPLOAD_ACCEPT}
                    onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
                    className="text-sm text-muted-foreground file:bg-muted file:text-muted-foreground file:border-0 file:rounded-md file:px-4 file:py-1 hover:file:bg-muted/80 cursor-pointer"
                  />
                  <p className="text-[11px] text-muted-foreground">Pick as many as you like (PDF, PNG, JPG). They upload in parallel.</p>
                  {files.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs font-semibold text-foreground">Selected Files ({files.length}):</p>
                      <ul className="space-y-1 max-h-36 overflow-y-auto pr-1">
                        {files.map((f, i) => (
                          <li key={`${f.name}-${i}`} className="flex items-center justify-between bg-muted/50 px-2.5 py-1.5 rounded text-xs border">
                            <span className="truncate max-w-[220px] text-muted-foreground">{f.name}</span>
                            <button type="button" onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))} className="text-destructive hover:text-destructive/80 p-0.5"><X className="h-3.5 w-3.5" /></button>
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
              <div className="border rounded-md overflow-x-auto">
                <table className="block w-full text-sm md:table md:min-w-[640px]">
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
                            <FormItem className="space-y-0"><FormControl><Input {...field} className="bg-transparent focus-visible:ring-1 md:border-0" placeholder="Description" /></FormControl></FormItem>
                          )} />
                        </td>
                        <td className="md:table-cell md:p-2">
                          <span className="mb-1 block text-[11px] text-muted-foreground md:hidden">Qty</span>
                          <FormField control={form.control} name={`lineItems.${index}.qty`} render={({ field }) => (
                            <FormItem className="space-y-0"><FormControl><Input type="number" step="0.01" {...field} className="bg-transparent text-right focus-visible:ring-1 md:border-0" /></FormControl></FormItem>
                          )} />
                        </td>
                        <td className="md:table-cell md:p-2">
                          <span className="mb-1 block text-[11px] text-muted-foreground md:hidden">Rate</span>
                          <FormField control={form.control} name={`lineItems.${index}.rate`} render={({ field }) => (
                            <FormItem className="space-y-0"><FormControl><Input type="number" step="0.01" {...field} className="bg-transparent text-right focus-visible:ring-1 md:border-0" /></FormControl></FormItem>
                          )} />
                        </td>
                        <td className="rounded-md bg-muted/20 px-2 py-1 text-right text-sm font-medium md:table-cell md:rounded-none md:p-3">
                          <span className="mb-1 block text-left text-[11px] font-normal text-muted-foreground md:hidden">Amount</span>
                          {fmtMoney(toNum(lineItems[index]?.qty) * toNum(lineItems[index]?.rate))}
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
                  <div className="flex justify-between"><span className="text-muted-foreground">Sub Total A:</span><span className="font-medium">{sym}{fmtMoney(subTotalA)}</span></div>
                  {hasMarkup ? (
                    <>
                      <div className="flex justify-between"><span className="text-muted-foreground">{markupAmount ? "Service Charge" : `${toNum(markupPercent)}% Service Charge`}:</span><span className="font-medium">{sym}{fmtMoney(serviceCharge)}</span></div>
                      <div className="flex justify-between border-t pt-2"><span className="font-medium">Sub Total B:</span><span className="font-medium">{sym}{fmtMoney(subTotalB)}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">7.5% VAT (on service charge):</span><span className="font-medium">{sym}{fmtMoney(vat)}</span></div>
                    </>
                  ) : applyVatOnSubtotal ? (
                    <div className="flex justify-between"><span className="text-muted-foreground">7.5% VAT (on Subtotal A):</span><span className="font-medium">{sym}{fmtMoney(vat)}</span></div>
                  ) : null}
                  <div className="flex justify-between border-t border-primary/20 pt-3 text-base"><span className="font-bold">Total:</span><span className="font-bold">{sym}{fmtMoney(total)}</span></div>
                </div>
              </div>
            </CardContent>
          </Card>

          {(invoice as any)?.isProforma ? (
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
                        <SelectTrigger className="disabled:opacity-60"><SelectValue placeholder={singleBankOptions.length ? `Select a ${watchedCurrency} account` : `No ${watchedCurrency} bank account configured`} /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {singleBankOptions.map((a) => (
                          <SelectItem key={a.id} value={String(a.id)}>
                            {a.bankName} — {a.accountNumber}{!a.active ? " (inactive)" : a.currency !== watchedCurrency ? ` (${a.currency})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {defaultBankFor(watchedCurrency) ? (
                      <p className="text-xs text-muted-foreground">Starts on this client's default {watchedCurrency} account. Pick another one for this invoice if needed.</p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">Showing active {watchedCurrency} accounts{selectedBankId ? " plus the account currently on this invoice" : ""}.</p>
                    <FormMessage />
                  </FormItem>
                )} />
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">Percentages must total 100%.</p>
                    <Badge variant={splitsPercentTotal === 100 ? "default" : "secondary"}>{splitsPercentTotal}% of 100%</Badge>
                  </div>
                  {splitFields.map((field, index) => {
                    const rowPayableIn = watchedSplits[index]?.payableIn || "NGN";
                    const rowAccounts = activeBanks.filter((a) => a.currency === rowPayableIn);
                    const rowPercent = toNum(watchedSplits[index]?.percent);
                    const rowAmount = (total * rowPercent) / 100;
                    return (
                      <div key={field.id} className="p-3 border rounded-lg space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <FormField control={form.control} name={`splits.${index}.percent`} render={({ field: f }) => (
                            <FormItem><FormLabel className="text-xs">Percent</FormLabel><FormControl><Input type="number" step="0.01" {...f} /></FormControl></FormItem>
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
                                <FormControl><SelectTrigger className="disabled:opacity-60"><SelectValue placeholder="Select account" /></SelectTrigger></FormControl>
                                <SelectContent>{rowAccounts.map((a) => (<SelectItem key={a.id} value={String(a.id)}>{a.bankName} — {a.accountNumber}</SelectItem>))}</SelectContent>
                              </Select>
                            </FormItem>
                          )} />
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t">
                          <span>{rowPercent}% → {currencySymbol(rowPayableIn)}{fmtMoney(rowAmount)}</span>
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
            <Button type="button" variant="outline" onClick={() => setLocation(backTo)} disabled={isBusy}>Cancel</Button>
            <Button type="submit" disabled={isBusy}>
              {isBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : mode === "copy" ? <Copy className="mr-2 h-4 w-4" /> : <Save className="mr-2 h-4 w-4" />}
              {mode === "copy" ? "Create Invoice" : "Update Invoice"}
            </Button>
          </div>
        </form>
      </Form>

      <InvoiceProgressDialog
        state={progress.state}
        onClose={() => { progress.close(); goToInvoice(); }}
        closeLabel={savedRef.current ? "Open invoice" : "Close"}
        onRetry={failedFilesRef.current.length > 0 ? retryFailedFiles : undefined}
      />
    </div>
  );
}