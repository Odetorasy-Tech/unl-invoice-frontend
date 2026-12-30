// One invoice form for three jobs:
//   /invoices/new            new invoice   (?proforma=1 for a pro forma, ?fromWcc=1 from a WCC)
//   /invoices/:id/edit       change an invoice
//   /invoices/:id/copy       new invoice filled from an existing one
// Replaces invoice-create.tsx and invoice-edit.tsx, which had drifted apart (audit M1).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useRoute } from "wouter";
import { useForm } from "react-hook-form";
import { SapConfirmBox, type SapPicks } from "@/components/invoice-form/sap-confirm";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarIcon, Copy, Loader2, Save, Wand2 } from "lucide-react";

import {
  clientDefaultBank,
  findDuplicateInvoices,
  getInvoice,
  listInvoiceDocuments,
  refreshAfterChange,
  useAddInvoiceDocument,
  useCreateInvoice,
  useGetInvoice,
  useListBankAccounts,
  useListClients,
  useUpdateInvoice,
} from "@/api-client";
import type { BankAccount, InvoiceInput } from "@/api-client";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { AttachFiles, EMPTY_LINE, LineItems, PaymentSection, Section, TotalsBlock } from "@/components/invoice-form/sections";
import { MarkupSelect } from "@/components/markup-select";
import { PreparedBySelect } from "@/components/prepared-by-select";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { NOT_ALLOWED_MESSAGE, splitAllowed } from "@/lib/allowed-files";
import { clientProfile, companyNow, vatFraction } from "@/lib/business";
import { MONTHS, buildInvoicePrefix, buildProformaPrefix, calcTotals, fmtMoney, toDateInput, toNum } from "@/lib/invoice-utils";
import { isNumberTaken, nextNumbers, seqOf } from "@/lib/numbering";
import { preparedByPayload } from "@/lib/prepared-by";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { cn } from "@/lib/utils";

type Mode = "new" | "edit" | "copy";
type Cur = "NGN" | "USD";

const lineItemSchema = z.object({
  serialNo: z.number().min(1),
  description: z.string().min(1, "Required"),
  qty: z.coerce.number().refine((v) => v !== 0, { message: "Cannot be zero" }),
  rate: z.coerce.number().refine((v) => v !== 0, { message: "Cannot be zero" }),
  amount: z.number(),
});

const invoiceSchema = z.object({
  uiMonth: z.string().optional(),
  uiYear: z.string().optional(),
  uiSeq: z.string().optional(),
  invoiceNumber: z.string().min(1, "Required"),
  invoiceDate: z.string().min(1, "Required"),
  clientId: z.coerce.number().min(1, "Please select a client"),
  clientCode: z.string(),
  essoPayee: z.string().default("UNL"), // "UNL" or one of the client's alternative payees (Settings)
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

const emptyValues = (): FormValues => ({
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
  lineItems: [{ ...EMPTY_LINE }],
});

/** "" = follow the client's default (null); otherwise the invoice's own terms in days. */
function termsPayload(v: string | null | undefined): number | null {
  const t = String(v ?? "").trim();
  return t === "" ? null : Math.max(0, Math.round(Number(t)) || 0);
}

const listFrom = <T,>(x: unknown): T[] => (Array.isArray(x) ? x : ((x as { data?: T[] })?.data ?? []));

/** Maps a saved invoice onto the form. Numbers arrive as strings ("10.00"), so they are converted. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function invoiceToFormValues(invoice: any, client: any, mode: Mode): FormValues {
  const today = format(new Date(), "yyyy-MM-dd");
  let rigWellName = invoice.rigWellName ?? "";
  const match = clientProfile(client).sites.map((x) => x.name).find((w) => w === String(rigWellName).trim().toUpperCase());
  if (match) rigWellName = match;
  return {
    ...emptyValues(),
    invoiceNumber: mode === "copy" ? "" : invoice.invoiceNumber ?? "", // a copy gets the next free number
    invoiceDate: mode === "copy" ? today : toDateInput(invoice.invoiceDate, today),
    clientId: invoice.clientId ?? 0,
    clientCode: client?.code ?? "",
    invoiceType: invoice.invoiceType ?? "PO",
    poNumber: invoice.poNumber ?? "",
    seNumber: invoice.seNumber ?? "",
    nonPoRefNo: invoice.nonPoRefNo ?? "",
    rigWellName,
    period: invoice.period ?? "",
    contractNo: invoice.contractNo ?? "",
    paymentTermsDays: invoice.paymentTermsDays != null ? String(invoice.paymentTermsDays) : "",
    preparedBy: mode === "copy" ? "" : invoice.preparedBy ?? "", // a copy defaults to the current user
    currency: invoice.currency ?? "NGN",
    markupPercent: toNum(invoice.markupPercent, 0),
    markupAmount: invoice.markupAmount != null ? toNum(invoice.markupAmount) : null,
    applyVatOnSubtotal: !!invoice.applyVatOnSubtotal,
    description: invoice.description ?? "",
    lineItems: (invoice.lineItems?.length ? invoice.lineItems : [EMPTY_LINE]).map((li: { description?: string; qty?: unknown; rate?: unknown }, idx: number) => {
      const qty = toNum(li.qty, 1);
      const rate = toNum(li.rate, 0);
      return { serialNo: idx + 1, description: li.description ?? "", qty, rate, amount: qty * rate };
    }),
    // a split invoice is one part of a batch: it is edited against its own account
    paymentMode: "single",
    bankAccountId: invoice.bankAccountId ? Number(invoice.bankAccountId) : undefined,
    splits: [],
  };
}

// a fresh form per address, so going from one invoice (or mode) to another never keeps old values
export default function InvoiceFormPage() {
  const [location] = useLocation();
  return <InvoiceForm key={location} />;
}

function InvoiceForm() {
  const [, setLocation] = useLocation();
  const [isCopy, copyParams] = useRoute("/invoices/:id/copy");
  const [isEdit, editParams] = useRoute("/invoices/:id/edit");
  const mode: Mode = isCopy ? "copy" : isEdit ? "edit" : "new";
  const sourceId = Number((copyParams ?? editParams)?.id) || 0;
  const search = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();

  const { toast } = useToast();
  const qc = useQueryClient();
  const progress = useProgressModal();

  const { data: source, isLoading: sourceLoading } = useGetInvoice(sourceId, { query: { enabled: sourceId > 0 } } as never);
  const { data: clientsData, isLoading: clientsLoading } = useListClients();
  const { data: banksData, isLoading: banksLoading } = useListBankAccounts();
  const clients = useMemo(() => listFrom<{ id: number; code: string; name: string; paymentTermsDays?: number | null }>(clientsData), [clientsData]);
  const allBanks = useMemo(() => listFrom<BankAccount>(banksData), [banksData]);
  const activeBanks = useMemo(() => allBanks.filter((a) => a.active), [allBanks]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const src = source as any;
  const isProforma = mode === "new" ? search.get("proforma") === "1" : !!src?.isProforma;

  const createMutation = useCreateInvoice();
  const updateMutation = useUpdateInvoice();
  const addDocument = useAddInvoiceDocument();

  const form = useForm<FormValues>({ resolver: zodResolver(invoiceSchema as never), defaultValues: emptyValues() });

  const [files, setFiles] = useState<File[]>([]);
  const failedFilesRef = useRef<File[]>([]);
  const savedRef = useRef<{ ids: number[]; redirectId: number; attached: number; total: number | null } | null>(null);

  const ready = !clientsLoading && !banksLoading && (mode === "new" || (!!source && !sourceLoading));

  const prefixFor = useCallback(
    (code: string, isoDate: string) => {
      const client = clients.find((c) => c.code === code);
      return isProforma ? buildProformaPrefix(code, isoDate) : buildInvoicePrefix(code, isoDate, client);
    },
    [clients, isProforma],
  );

  // ── edit / copy: fill the form once everything it needs has loaded ──
  const filledFor = useRef<string | null>(null);
  useEffect(() => {
    const key = `${mode}:${sourceId}`;
    if (mode === "new" || !ready || filledFor.current === key) return;
    filledFor.current = key;
    const client = clients.find((c) => c.id === src.clientId);
    const values = invoiceToFormValues(src, client, mode);
    form.reset(values);
    setFiles([]);
    if (mode === "copy" && values.clientCode) {
      nextNumbers(prefixFor(values.clientCode, values.invoiceDate))
        .then(([n]) => n && form.setValue("invoiceNumber", n, { shouldValidate: true, shouldDirty: true }))
        .catch(() => { /* the user can press Auto or type one */ });
    }
  }, [ready, mode, sourceId, src, clients, form, prefixFor]);

  const clientId = form.watch("clientId");
  const clientCode = form.watch("clientCode");
  const selectedClient = useMemo(() => clients.find((c) => c.code === clientCode) ?? null, [clients, clientCode]);
  // this client's form defaults and layout (Settings -> Clients -> Invoice layout)
  const profile = useMemo(() => clientProfile(selectedClient), [selectedClient]);
  const uiMonth = form.watch("uiMonth");
  const uiYear = form.watch("uiYear");
  const currency = form.watch("currency") as Cur;
  const rigWellName = form.watch("rigWellName");
  const essoPayee = form.watch("essoPayee");
  const invoiceType = form.watch("invoiceType");
  const paymentMode = form.watch("paymentMode");

  // ── new: start on the default client ──
  useEffect(() => {
    if (mode !== "new" || clients.length === 0 || clientId) return;
    const first = clients.find((c) => c.code === companyNow().defaultClientCode) || clients[0];
    form.setValue("clientId", first.id, { shouldValidate: true });
    form.setValue("clientCode", first.code, { shouldValidate: true });
  }, [mode, clients, clientId, form]);

  // ── new: the client's defaults (currency, site, PO and contract numbers) ──
  const prev = useRef({ client: "", type: "PO", rig: "" as string | undefined });
  useEffect(() => {
    if (mode !== "new") return;
    const p = prev.current;
    const clientChanged = p.client !== clientCode;
    const typeChanged = p.type !== invoiceType;
    const rigChanged = p.rig !== rigWellName;
    if (!clientChanged && !typeChanged && !rigChanged) return;
    prev.current = { client: clientCode, type: invoiceType, rig: rigWellName };
    const set = (k: keyof FormValues, v: unknown) => form.setValue(k, v as never, { shouldValidate: true, shouldDirty: true });

    if (clientChanged) {
      for (const k of ["rigWellName", "poNumber", "contractNo", "seNumber"] as const) set(k, "");
      set("currency", profile.defaultCurrency || "NGN");
    }
    const typeCurrency = profile.currencyByType[invoiceType as "PO" | "NON_PO"];
    if (typeCurrency && (clientChanged || typeChanged)) set("currency", typeCurrency);
    if (profile.sites.length > 0 && (clientChanged || rigChanged)) {
      // a pick list of sites: each fills its own PO and contract number
      const names = profile.sites.map((x) => x.name);
      const target = names.includes(rigWellName || "") ? rigWellName! : profile.defaultRig || names[0];
      if (rigWellName !== target) set("rigWellName", target);
      const site = profile.sites.find((x) => x.name === target);
      if (site) {
        set("poNumber", site.poNumber);
        set("contractNo", site.contractNo);
      }
    } else if (clientChanged) {
      if (profile.defaultRig) set("rigWellName", profile.defaultRig);
      if (profile.defaultContractNo) set("contractNo", profile.defaultContractNo);
    }
  }, [mode, clientCode, invoiceType, rigWellName, form, profile]);

  // ── new: month and year give the period and the next free number ──
  useEffect(() => {
    if (mode !== "new" || !uiMonth || !uiYear || uiYear.length !== 4) return;
    if (profile.autoPeriod) {
      const name = MONTHS.find((m) => m.value === uiMonth)?.label.toUpperCase() ?? "";
      form.setValue("period", `${name} ${uiYear}`, { shouldValidate: true, shouldDirty: true });
    }
    if (!clientCode) return;
    const prefix = prefixFor(clientCode, `${uiYear}-${uiMonth}-01`);
    let cancelled = false;
    nextNumbers(prefix)
      .then(([n]) => {
        if (cancelled || !n) return;
        form.setValue("uiSeq", seqOf(prefix, n), { shouldValidate: true, shouldDirty: true });
        form.setValue("invoiceNumber", n, { shouldValidate: true, shouldDirty: true });
      })
      .catch(() => { /* offline for a moment: the user can type the number; saving checks it */ });
    return () => { cancelled = true; };
  }, [mode, uiMonth, uiYear, clientCode, form, profile, prefixFor]);

  // ── a payee with its own currency sets the invoice currency ──
  useEffect(() => {
    const payee = profile.altPayees.find((p) => p.code === essoPayee);
    if (!payee) {
      if (essoPayee !== "UNL") form.setValue("essoPayee", "UNL");
      return;
    }
    if (payee.currency && currency !== payee.currency) form.setValue("currency", payee.currency as Cur, { shouldDirty: true });
  }, [profile, essoPayee, currency, form]);

  // ── the client's default bank account per currency (Settings -> Clients) ──
  const clientRow = clients.find((c) => c.id === Number(clientId));
  const clientTermsDefault = clientRow?.paymentTermsDays ?? null;
  const defaultBankFor = useCallback((cur: Cur) => clientDefaultBank(clientRow as never, cur), [clientRow]);
  const splitsForBank = form.watch("splits") || [];
  const bankKeys = useRef<Record<string, string>>({});
  useEffect(() => {
    // the default fills the box when it is empty, or when the client or currency changes;
    // an account picked by hand is kept
    if (!ready) return;
    const key = (cur: string, i = -1) => `${clientId}|${cur}|${i}`;
    const seen = bankKeys.current;
    if (form.getValues("paymentMode") === "single") {
      const def = defaultBankFor(currency);
      const k = key(currency);
      const changed = seen.single !== undefined && seen.single !== k;
      seen.single = k;
      if (def && (!form.getValues("bankAccountId") || changed)) form.setValue("bankAccountId", def, { shouldDirty: true });
      return;
    }
    (form.getValues("splits") || []).forEach((row, i) => {
      const cur = (row?.payableIn || "NGN") as Cur;
      const def = defaultBankFor(cur);
      const k = key(cur, i);
      const changed = seen[`split${i}`] !== undefined && seen[`split${i}`] !== k;
      seen[`split${i}`] = k;
      if (def && (!row?.bankAccountId || changed)) form.setValue(`splits.${i}.bankAccountId`, def, { shouldDirty: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, clientId, currency, clients.length, allBanks.length, paymentMode, JSON.stringify(splitsForBank.map((r) => [r?.payableIn, r?.bankAccountId]))]);

  // ── WCC "Convert to invoice": one queued prefill per new invoice ──
  const [wccRemaining, setWccRemaining] = useState(0);
  const countWccQueue = () => {
    try {
      const raw = sessionStorage.getItem("wccConversionQueue");
      setWccRemaining(raw ? (JSON.parse(raw) as unknown[]).length : 0);
    } catch {
      setWccRemaining(0);
    }
  };
  const applyNextWccPrefill = () => {
    setSapPicks(null); // each invoice gets its own SAP confirmation
    if (mode !== "new") return false;
    const raw = sessionStorage.getItem("wccConversionQueue");
    if (!raw) return false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let queue: any[] = [];
    try { queue = JSON.parse(raw); } catch { queue = []; }
    if (!Array.isArray(queue) || queue.length === 0) {
      sessionStorage.removeItem("wccConversionQueue");
      return false;
    }
    const [next, ...rest] = queue;
    if (rest.length > 0) sessionStorage.setItem("wccConversionQueue", JSON.stringify(rest));
    else sessionStorage.removeItem("wccConversionQueue");
    const set = (k: keyof FormValues, v: unknown) => form.setValue(k, v as never, { shouldValidate: true, shouldDirty: true });
    set("clientId", next.clientId);
    set("clientCode", next.clientCode);
    set("invoiceType", "PO");
    set("rigWellName", next.rigWellName);
    set("currency", next.currency);
    set("description", next.description);
    set("lineItems", next.lineItems?.length > 0 ? next.lineItems : [{ ...EMPTY_LINE }]);
    // after the client-defaults effect has run off the client change, which would replace these
    setTimeout(() => {
      set("poNumber", next.poNumber);
      set("seNumber", next.seNumber);
      set("markupPercent", 0);
      set("applyVatOnSubtotal", next.applyVatOnSubtotal);
    }, 0);
    toast({ title: `Filled from the WCC: ${next.applyVatOnSubtotal ? "markup (VAT applies)" : "reimbursable (no VAT)"}` });
    return true;
  };
  useEffect(() => {
    if (mode !== "new" || search.get("fromWcc") !== "1") return;
    applyNextWccPrefill();
    countWccQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── totals ──
  const lineItems = form.watch("lineItems");
  // new invoices: SAP choices must be confirmed before saving (pro formas never go to SAP)
  const needsSapConfirm = mode !== "edit" && !isProforma;
  const [sapPicks, setSapPicks] = useState<SapPicks | null>(null);
  const lineDescriptions = useMemo(
    () => (lineItems ?? []).map((li) => (li?.description ?? "").trim()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify((lineItems ?? []).map((li) => li?.description ?? ""))],
  );
  const markupPercent = form.watch("markupPercent");
  const markupAmount = form.watch("markupAmount") ?? null;
  const applyVatOnSubtotal = form.watch("applyVatOnSubtotal");
  const hasMarkup = toNum(markupPercent) > 0 || toNum(markupAmount) > 0;
  // a saved invoice keeps the VAT rate it was raised with; new invoices and copies use today's rate
  const invoiceVatRate = mode === "edit" ? src?.vatRate : null;
  const totals = calcTotals({ lineItems, markupPercent, markupAmount, applyVatOnSubtotal, vatRate: invoiceVatRate });
  const vatPct = Math.round(vatFraction(companyNow(), invoiceVatRate) * 10000) / 100;

  const autoNumber = async () => {
    const code = form.getValues("clientCode");
    const date = form.getValues("invoiceDate");
    if (!code || !date) return;
    try {
      const [n] = await nextNumbers(prefixFor(code, date));
      if (n) form.setValue("invoiceNumber", n, { shouldDirty: true, shouldValidate: true });
    } catch {
      toast({ title: "Could not get the next number", description: "Check the connection and try again.", variant: "destructive" });
    }
  };

  const addFiles = (picked: FileList | null) => {
    if (!picked) return;
    const { ok, rejected } = splitAllowed(Array.from(picked));
    if (rejected.length) errorDialog({ title: "Some files were not added", message: `${NOT_ALLOWED_MESSAGE}\n\nNot added: ${rejected.join(", ")}` });
    setFiles((prevFiles) => {
      const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
      const seen = new Set(prevFiles.map(key));
      return [...prevFiles, ...ok.filter((f) => !seen.has(key(f)))];
    });
  };

  // ── saving: details -> files -> check -> done ──
  const runFilesPhase = async (ids: number[], toUpload: File[]) => {
    const plural = toUpload.length === 1 ? "file" : "files";
    progress.begin("files", `Uploading ${toUpload.length} ${plural}…`);
    const { uploaded, failed } = await uploadFilesConcurrently(toUpload, {
      onProgress: (p) => {
        progress.setFiles(p);
        progress.detail("files", `${p.filter((x) => x.status === "done").length} of ${p.length} uploaded`);
      },
    });
    if (uploaded.length > 0) {
      progress.detail("files", "Attaching documents…");
      // each file is uploaded once, then attached to every invoice saved (split parts)
      await attachDocuments(ids, uploaded.map(toDocInput), (id, data) => addDocument.mutateAsync({ id, data }));
      if (savedRef.current) savedRef.current.attached += uploaded.length;
    }
    if (failed.length > 0) {
      failedFilesRef.current = failed.map((f) => f.file);
      progress.fail(`${failed.length} of ${toUpload.length} file(s) failed: ${failed.map((f) => f.file.name).join(", ")}. The invoice itself is saved. Press Retry, or add them later on the invoice page.`);
      return false;
    }
    failedFilesRef.current = [];
    progress.complete("files", `${toUpload.length} ${plural} attached`);
    return true;
  };

  const runFinalCheck = async () => {
    const saved = savedRef.current!;
    progress.begin("check", "Checking the saved invoice against the form…");
    try {
      const [fresh, docs] = await Promise.all([
        getInvoice(saved.redirectId),
        saved.attached > 0 ? listInvoiceDocuments(saved.redirectId) : Promise.resolve([]),
      ]);
      const problems: string[] = [];
      if (saved.total !== null && Math.abs(toNum(fresh.total) - saved.total) > 0.01) {
        problems.push(`Saved total ${fmtMoney(fresh.total)} differs from the form total ${fmtMoney(saved.total)}. The invoice is saved: please review it.`);
      }
      if (docs.length < saved.attached) problems.push(`Only ${docs.length} of ${saved.attached} documents show on the invoice.`);
      if (problems.length) {
        progress.fail(problems.join(" "));
        return false;
      }
    } catch (err) {
      progress.fail(`Could not check the saved invoice: ${err instanceof Error ? err.message : "unknown error"}`);
      return false;
    }
    await refreshAfterChange(qc);
    progress.complete("check", "Totals and documents match");
    return true;
  };

  const goToSaved = () => {
    if (savedRef.current) setLocation(`/invoices/${savedRef.current.redirectId}`);
  };

  const finishFlow = async () => {
    if (!(await runFinalCheck())) return;
    if (applyNextWccPrefill()) {
      setFiles([]);
      countWccQueue();
      savedRef.current = null;
      progress.close();
      toast({ title: "Invoice created. Now the next invoice from the WCC." });
      return;
    }
    const done = mode === "edit" ? "Invoice updated" : isProforma ? "Pro forma created" : "Invoice created";
    progress.finish(`${done}. Opening it…`);
    toast({ title: done });
    setTimeout(goToSaved, 1200);
  };

  const retryFailedFiles = async () => {
    const saved = savedRef.current;
    if (!saved || failedFilesRef.current.length === 0) return;
    progress.clearError();
    try {
      if (await runFilesPhase(saved.ids, failedFilesRef.current)) await finishFlow();
    } catch (err) {
      progress.fail(err instanceof Error ? err.message : "Retry failed");
    }
  };

  const onSubmit = async (values: FormValues) => {
    const { uiMonth: _m, uiYear: _y, uiSeq: _s, applyVatOnSubtotal: vatFlag, essoPayee: _p, clientCode: code, paymentMode: pm, bankAccountId: singleBank, splits: rawSplits, preparedBy, ...apiData } = values;

    let splits: InvoiceInput["splits"] | undefined;
    let bankAccountId: number | undefined;
    if (isProforma) {
      bankAccountId = undefined; // no bank details on a pro forma
    } else if (pm === "split") {
      const clean = (rawSplits || []).filter((s) => s.bankAccountId);
      if (clean.length === 0) { toast({ title: "Add at least one payment part", variant: "destructive" }); return; }
      const sum = clean.reduce((a, s) => a + toNum(s.percent), 0);
      if (Math.round(sum * 100) / 100 !== 100) { toast({ title: "Parts must add up to 100%", description: `Now: ${sum}%.`, variant: "destructive" }); return; }
      splits = clean;
      bankAccountId = clean[0].bankAccountId;
    } else {
      if (!singleBank) { toast({ title: "Choose a bank account", description: "Pick the account this invoice is paid into.", variant: "destructive" }); return; }
      bankAccountId = singleBank;
    }

    if (needsSapConfirm && !sapPicks) {
      toast({ title: "Confirm the SAP choices first", description: "Check the sales unit and products under SAP posting, then press Confirm.", variant: "destructive" });
      document.getElementById("sap-confirm")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const lines = apiData.lineItems.map((item, index) => ({ ...item, serialNo: index + 1, amount: toNum(item.qty) * toNum(item.rate) }));
    const input = {
      ...apiData,
      ...(bankAccountId ? { bankAccountId } : {}),
      ...(splits ? { splits } : {}),
      ...(isProforma && mode !== "edit" ? { isProforma: true } : {}),
      paymentTermsDays: termsPayload(apiData.paymentTermsDays),
      rigWellName: apiData.rigWellName ?? "",
      markupAmount: apiData.markupAmount ?? null,
      applyVatOnSubtotal: vatFlag,
      lineItems: lines,
      ...preparedByPayload(preparedBy, src?.preparedBy, mode === "edit"),
      ...(needsSapConfirm && sapPicks
        ? { sapSalesUnit: sapPicks.salesUnit || null, sapMarkupProduct: sapPicks.markupProduct || null, sapLineProducts: sapPicks.lineProducts.map((p) => p || null) }
        : {}),
    } as unknown as InvoiceInput;

    // a possible duplicate (same period + total, PO + period or amount, SE already invoiced, same number)?
    if (mode !== "edit" && !isProforma) {
      try {
        const dups = await findDuplicateInvoices({ clientId: apiData.clientId, period: apiData.period, total: totals.total, poNumber: apiData.poNumber, currency: apiData.currency, seNumber: apiData.seNumber, invoiceNumber: apiData.invoiceNumber });
        if (dups.length > 0) {
          const ok = await confirmDialog({
            title: "This may be a duplicate",
            description:
              "These invoices look the same:\n\n" +
              dups.map((d) => `• ${d.invoiceNumber} (${d.invoiceDate}), ${d.currency} ${fmtMoney(d.total)}: ${d.reason}`).join("\n") +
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

    savedRef.current = null;
    failedFilesRef.current = [];
    progress.start(mode === "edit" ? "Updating invoice" : mode === "copy" ? "Creating the copy" : isProforma ? "Creating pro forma" : "Creating invoice");
    try {
      progress.begin("details", mode === "edit" ? "Saving your changes…" : "Saving…");
      let ids: number[];
      if (mode === "edit") {
        await updateMutation.mutateAsync({ id: sourceId, data: input });
        ids = [sourceId];
      } else {
        // the API checks the number across all invoice tables; if someone took it meanwhile,
        // take the next free one and tell the user (a quoted number must match what was saved)
        const prefix = prefixFor(code, mode === "new" ? `${values.uiYear}-${values.uiMonth}-01` : values.invoiceDate);
        let attempt = input;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let res: any = null;
        for (let i = 0; i < 5 && !res; i++) {
          try {
            res = await createMutation.mutateAsync({ data: attempt });
          } catch (err) {
            if (!isNumberTaken(err) || !attempt.invoiceNumber.startsWith(prefix)) throw err;
            const [n] = await nextNumbers(prefix);
            attempt = { ...attempt, invoiceNumber: n };
          }
        }
        if (!res) throw new Error("Could not find a free invoice number after several tries. Refresh and try again.");
        if (attempt.invoiceNumber !== input.invoiceNumber) {
          toast({ title: "Invoice number changed", description: `${input.invoiceNumber} was already used, so this was saved as ${attempt.invoiceNumber}.` });
        }
        ids = (Array.isArray(res) ? res : [res]).map((r: { id: number }) => r.id);
      }
      savedRef.current = { ids, redirectId: ids[0], attached: 0, total: splits ? null : totals.total };
      progress.complete("details", ids.length > 1 ? `${ids.length} invoices saved` : "Saved");
      if (files.length > 0) {
        if (!(await runFilesPhase(ids, files))) return; // the dialog stays open with Retry
      } else {
        progress.skip("files", "No files to upload");
      }
      await finishFlow();
    } catch (err) {
      progress.fail(err instanceof Error ? err.message : "Something went wrong while saving the invoice.");
    }
  };

  if (!ready) {
    return (
      <div className="mx-auto mt-6 max-w-6xl space-y-5 pb-20">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-[420px] w-full rounded-[1.25rem]" />
      </div>
    );
  }

  const busy = progress.state.open || createMutation.isPending || updateMutation.isPending;
  const backTo = mode === "new" ? "/invoices" : `/invoices/${sourceId}`;
  const noun = isProforma ? "pro forma" : "invoice";
  const titleWord = mode === "edit" ? "Edit" : mode === "copy" ? "Copy" : "New";
  const siteNames = profile.sites.map((x) => x.name);
  const siteOptions = rigWellName && !siteNames.includes(rigWellName) ? [...siteNames, rigWellName] : siteNames;
  const showPayees = profile.altPayees.some((p) => !p.currency || p.currency === currency);

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-24">
      <header className="flex flex-wrap items-center gap-3">
        <Button aria-label="Back" variant="outline" size="icon" onClick={() => setLocation(backTo)}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-heading font-semibold">
            {titleWord} <span className="font-accent text-primary">{noun}</span>
            {mode !== "new" && src?.invoiceNumber && <span className="ml-2 text-base font-normal text-muted-foreground">from {src.invoiceNumber}</span>}
          </h1>
        </div>
      </header>

      {mode === "copy" && (
        <div className="flex items-start gap-3 rounded-2xl border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
          <Copy className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Filled from <b className="text-foreground">{src?.invoiceNumber}</b>. Change what you need, then save the new {noun}. The original is not touched, and its documents are not copied.</p>
        </div>
      )}
      {mode === "edit" && src?.isSplit && (
        <div className="rounded-2xl border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
          This invoice is one part of a split payment ({toNum(src.splitPercent)}% paid in {src.splitCurrency}). You are editing this part against its own bank account.
        </div>
      )}
      {wccRemaining > 0 && (
        <div className="rounded-2xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm text-primary">
          Filled from a WCC. {wccRemaining} more invoice{wccRemaining === 1 ? "" : "s"} will follow after you save this one.
        </div>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit as never)} className="grid-12 gap-5">
          <div className="space-y-5 lg:col-span-8">
            <Section title="Who and when">
              <div className="grid gap-4 sm:grid-cols-2">
                {mode === "new" && (
                  <div className="grid grid-cols-[1.6fr_1fr_1fr] gap-2 rounded-xl border border-border bg-muted/30 p-3 sm:col-span-2">
                    <FormField control={form.control} name="uiMonth" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground">Month</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || ""}>
                          <FormControl><SelectTrigger><SelectValue placeholder="Month" /></SelectTrigger></FormControl>
                          <SelectContent>{MONTHS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
                        </Select>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="uiYear" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground">Year</FormLabel>
                        <FormControl><Input placeholder="YYYY" maxLength={4} {...field} value={field.value || ""} /></FormControl>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="uiSeq" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground">Sequence</FormLabel>
                        <FormControl><Input readOnly placeholder="Auto" className="bg-muted font-mono" {...field} value={field.value || ""} /></FormControl>
                      </FormItem>
                    )} />
                  </div>
                )}

                <FormField control={form.control} name="invoiceNumber" render={({ field }) => (
                  <FormItem>
                    <FormLabel>{isProforma ? "Pro forma number" : "Invoice number"}</FormLabel>
                    <div className="flex gap-2">
                      <FormControl><Input className="font-mono" placeholder="Filled in for you, or type one" {...field} value={field.value || ""} /></FormControl>
                      {mode === "copy" && (
                        <Button type="button" variant="outline" onClick={autoNumber} className="shrink-0"><Wand2 className="h-4 w-4" /> Auto</Button>
                      )}
                    </div>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="invoiceDate" render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel>Date</FormLabel>
                    <Popover>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button variant="outline" className={cn("h-10 w-full justify-start rounded-xl pl-3 font-normal", !field.value && "text-muted-foreground")}>
                            {field.value ? format(new Date(field.value + "T00:00:00"), "MMM dd, yyyy") : "Pick a date"}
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
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Client</FormLabel>
                    <Select
                      value={field.value ? String(field.value) : ""}
                      onValueChange={(v) => {
                        const id = Number(v);
                        field.onChange(id);
                        const c = clients.find((x) => x.id === id);
                        if (c) form.setValue("clientCode", c.code, { shouldValidate: true });
                      }}
                    >
                      <FormControl><SelectTrigger><SelectValue placeholder="Choose client" /></SelectTrigger></FormControl>
                      <SelectContent>{clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.code} · {c.name}</SelectItem>)}</SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="invoiceType" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Type</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || ""}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="PO">PO</SelectItem>
                        <SelectItem value="NON_PO">Non PO</SelectItem>
                        <SelectItem value="NONE">None</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="currency" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Currency</FormLabel>
                    <Select
                      value={field.value || ""}
                      onValueChange={(v) => {
                        field.onChange(v);
                        // an account in the old currency is no longer valid for a one-account invoice
                        const acct = allBanks.find((a) => a.id === (Number(form.getValues("bankAccountId")) || 0));
                        if (acct && acct.currency !== v) form.setValue("bankAccountId", undefined, { shouldDirty: true });
                      }}
                    >
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="NGN">NGN (₦)</SelectItem>
                        <SelectItem value="USD">USD ($)</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />

                {showPayees && (
                  <FormField control={form.control} name="essoPayee" render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>Paid to</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="UNL">{companyNow().legalName}</SelectItem>
                          {profile.altPayees.map((p) => <SelectItem key={p.code} value={p.code}>{p.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                )}

                {invoiceType === "PO" ? (
                  <>
                    <FormField control={form.control} name="poNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel>PO number</FormLabel>
                        <FormControl><Input placeholder="e.g. P228406" {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="seNumber" render={({ field }) => (
                        <FormItem>
                          <FormLabel>{profile.seFieldLabel}</FormLabel>
                          <FormControl><Input placeholder="e.g. 1005058051" {...field} value={field.value || ""} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                  </>
                ) : (
                  <>
                    <FormField control={form.control} name="nonPoRefNo" render={({ field }) => (
                      <FormItem className={profile.showSeField || form.watch("seNumber") ? "" : "sm:col-span-2"}>
                        <FormLabel>Non PO reference</FormLabel>
                        <FormControl><Input placeholder="e.g. BORR/UNL/HR/OSP/003" {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    {/* Non-PO: the SE box shows when the client asks for it, or the invoice already has an SE */}
                    {(profile.showSeField || !!form.watch("seNumber")) && (
                      <FormField control={form.control} name="seNumber" render={({ field }) => (
                        <FormItem>
                          <FormLabel>{profile.seFieldLabel}</FormLabel>
                          <FormControl><Input placeholder="e.g. 1005058051" {...field} value={field.value || ""} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    )}
                  </>
                )}
              </div>
            </Section>

            <Section title="Job details">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField control={form.control} name="rigWellName" render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {profile.rigFieldLabel}
                      {profile.rigOptional && <span className="font-normal text-muted-foreground"> (optional)</span>}
                    </FormLabel>
                    {siteOptions.length > 0 ? (
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Choose site" /></SelectTrigger></FormControl>
                        <SelectContent>{siteOptions.map((w) => <SelectItem key={w} value={w}>{w}</SelectItem>)}</SelectContent>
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
                    <FormControl><Input placeholder={profile.periodPlaceholder} {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="contractNo" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contract number <span className="font-normal text-muted-foreground">(optional)</span></FormLabel>
                    <FormControl><Input {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="paymentTermsDays" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment terms (days)</FormLabel>
                    <FormControl>
                      <Input type="number" inputMode="numeric" min={0} placeholder={clientTermsDefault != null ? String(clientTermsDefault) : ""} {...field} value={field.value ?? ""} />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      {clientTermsDefault != null ? `Empty = client default (${clientTermsDefault} days). ` : "Empty = client default. "}Due date = sent date (or invoice date) + these days.
                    </p>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="description" render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Description</FormLabel>
                    <FormControl><Input placeholder="A short description of the invoice" {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="preparedBy" render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <PreparedBySelect value={field.value || ""} onChange={field.onChange} />
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </Section>

            <Section title="Line items">
              <LineItems />
            </Section>

            <Section title="Payment" hint={isProforma ? undefined : "Where the client pays this invoice."}>
              {isProforma ? (
                <p className="text-sm text-muted-foreground">A pro forma has no bank details. They are added when you turn it into an invoice.</p>
              ) : (
                <PaymentSection activeBanks={activeBanks} allBanks={allBanks} total={totals.total} defaultBankFor={defaultBankFor} />
              )}
            </Section>
          </div>

          <aside className="space-y-5 lg:sticky lg:top-4 lg:col-span-4 lg:self-start">
            <Section title="Charges and total">
              <div className="space-y-4">
                <FormField control={form.control} name="markupPercent" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Service charge / markup</FormLabel>
                    <FormControl>
                      <MarkupSelect
                        value={toNum(field.value)}
                        amount={markupAmount}
                        currencySymbol={currency === "USD" ? "$" : "₦"}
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
                    <FormItem className="flex flex-row items-start gap-3 space-y-0 rounded-xl border border-border bg-muted/20 p-3">
                      <FormControl>
                        <input type="checkbox" className="mt-0.5 h-4 w-4 cursor-pointer accent-primary" checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="cursor-pointer text-sm">Add {vatPct}% VAT on sub total A</FormLabel>
                        <p className="text-xs text-muted-foreground">No service charge. Tick if VAT is due on the sub total itself.</p>
                      </div>
                    </FormItem>
                  )} />
                )}
                <TotalsBlock
                  totals={totals}
                  currency={currency}
                  vatPct={vatPct}
                  hasMarkup={hasMarkup}
                  vatOnSubtotal={!!applyVatOnSubtotal}
                  markupLabel={toNum(markupAmount) > 0 ? "Service charge" : `${toNum(markupPercent)}% service charge`}
                />
              </div>
            </Section>

            {needsSapConfirm && (
              <SapConfirmBox
                clientId={Number(clientId) || 0}
                description={form.watch("description") ?? ""}
                markupPercent={toNum(markupPercent)}
                markupAmount={markupAmount != null ? toNum(markupAmount) : null}
                lineDescriptions={lineDescriptions}
                confirmed={sapPicks}
                onConfirm={setSapPicks}
              />
            )}

            <Section title="Documents" hint={mode === "edit" ? "New files are added to the ones already on the invoice." : undefined}>
              <AttachFiles files={files} onAdd={addFiles} onRemove={(i) => setFiles((f) => f.filter((_, idx) => idx !== i))} />
            </Section>

            <div className="flex gap-2.5">
              <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setLocation(backTo)} disabled={busy}>Cancel</Button>
              <Button type="submit" className="h-11 flex-[2] bg-brand text-brand-foreground hover:bg-brand/90" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "copy" ? <Copy className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                {mode === "edit" ? "Save changes" : `Save ${noun}`}
              </Button>
            </div>
          </aside>
        </form>
      </Form>

      <InvoiceProgressDialog
        state={progress.state}
        onClose={() => { progress.close(); goToSaved(); }}
        closeLabel={savedRef.current ? `Open ${noun}` : "Close"}
        onRetry={failedFilesRef.current.length > 0 ? retryFailedFiles : undefined}
      />
    </div>
  );
}
