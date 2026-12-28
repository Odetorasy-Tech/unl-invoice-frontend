import { nextNumbers } from "@/lib/numbering";
import { apiUrl, getInvoice } from "@/api-client";
import { useState, useEffect, useMemo, useRef } from "react";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { allocateInvoiceNumbers, buildInvoicePrefix, toNum } from "@/lib/invoice-utils";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { format } from "date-fns";
import {
  CalendarIcon,
  ArrowLeft,
  Loader2,
  Save,
  Paperclip,
  X,
  Eye,
} from "lucide-react";

import {
  useCreateInvoice,
  useDeleteInvoice,
  useListInvoices,
  useListClients,
  useListBankAccounts,
  useAddInvoiceDocument,
  customFetch
} from "@/api-client";
import type { InvoiceInput, BankAccount } from "@/api-client";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { preparedByPayload } from "@/lib/prepared-by";
import { PreparedBySelect } from "@/components/prepared-by-select";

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

const reimbursableFormSchema = z.object({
  uiMonth: z.string().min(1, "Select month"),
  uiYear: z.string().min(4, "Enter year").max(4),
  invoiceDate: z.string().min(1, "Required"),
  clientId: z.coerce.number().min(1, "Please select a client"),
  clientCode: z.string(),
  currency: z.enum(["NGN", "USD"]).default("NGN"),
  bankAccountId: z.coerce.number().min(1, "Select a bank account"),
  rigWellName: z.string().optional(),
  preparedBy: z.string().optional(),
  period: z.string().min(1, "Required"),
  customMatter: z.string().min(1, "Required (e.g. Waste Management)"),

  reimbursablePrice: z.coerce.number().min(0.01, "Must be > 0"),
  reimPoNumber: z.string().optional().nullable(),
  reimSeNumber: z.string().optional().nullable(),

  markupPercent: z.coerce.number().min(0, "Must be >= 0"),
  markupPoNumber: z.string().optional().nullable(),
  markupSeNumber: z.string().optional().nullable(),
});

type FormValues = z.input<typeof reimbursableFormSchema>;

interface PreviewState {
  type: "Reimbursable" | "Markup";
  invoiceNumber: string;
  amount: number;
  vat: number;
  total: number;
}

export default function ReimbursableForm() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [previews, setPreviews] = useState<PreviewState[]>([]);
  const [reimFiles, setReimFiles] = useState<File[]>([]);
  const [markupFiles, setMarkupFiles] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const progress = useProgressModal();
  const doneRef = useRef(false);

  const { data: invoices, refetch: refetchInvoices } = useListInvoices();
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];
  const { data: bankAccountsData } = useListBankAccounts();
  const bankAccounts = useMemo(() => Array.isArray(bankAccountsData) ? bankAccountsData : [], [bankAccountsData]);

  const createMutation = useCreateInvoice();
  const deleteMutation = useDeleteInvoice();
  const addDocument = useAddInvoiceDocument();

  const form = useForm<FormValues, unknown, z.output<typeof reimbursableFormSchema>>({
    resolver: zodResolver(reimbursableFormSchema),
    defaultValues: {
      uiMonth: format(new Date(), "MM"),
      uiYear: format(new Date(), "yyyy"),
      invoiceDate: format(new Date(), "yyyy-MM-dd"),
      clientId: 0,
      clientCode: "",
      currency: "NGN",
      bankAccountId: 0,
      rigWellName: "",
      preparedBy: "",
      period: "",
      customMatter: "",
      reimbursablePrice: 0,
      reimPoNumber: "",
      reimSeNumber: "",
      markupPercent: 10,
      markupPoNumber: "",
      markupSeNumber: "",
    },
  });

  const uiMonth = form.watch("uiMonth");
  const uiYear = form.watch("uiYear");
  const clientId = form.watch("clientId");
  const clientCode = form.watch("clientCode");
  const currency = form.watch("currency");
  const customMatter = form.watch("customMatter");
  const reimbursablePrice = Number(form.watch("reimbursablePrice")) || 0;
  const markupPercent = Number(form.watch("markupPercent")) || 0;

  const calculatedMarkup = reimbursablePrice * (markupPercent / 100);
  const currencySymbol = currency === "NGN" ? "₦" : "$";

  const eligibleBankAccounts = useMemo(() => 
    bankAccounts.filter((b) => b.currency === currency && b.active),
  [bankAccounts, currency]);
  
  const bankAccountId = Number(form.watch("bankAccountId")) || 0;
  const selectedBankAccount = bankAccounts.find((b) => b.id === bankAccountId);

  useEffect(() => {
    if (uiMonth && uiYear && uiYear.length === 4) {
      const monthObj = MONTHS.find((m) => m.value === uiMonth);
      if (monthObj) {
        form.setValue("period", `${monthObj.label.toUpperCase()} ${uiYear}`, {
          shouldValidate: true,
          shouldDirty: true,
        });
      }
    }
  }, [uiMonth, uiYear, form]);

  useEffect(() => {
    const current = form.getValues("bankAccountId");
    if (current && !eligibleBankAccounts.some((b) => b.id === current)) {
      form.setValue("bankAccountId", 0, { shouldValidate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency, bankAccounts.length]);

  const handleGeneratePreviews = async () => {
    const isValid = await form.trigger();
    if (!isValid) return;

    const values = form.getValues();
    const freshInvoices = await refetchInvoices();
    const currentList = freshInvoices.data ?? invoices ?? [];

    const prefix = buildInvoicePrefix(values.clientCode, `${values.uiYear}-${values.uiMonth}-01`, clients.find((c: any) => c.code === values.clientCode));
    const [reimInvoiceNo, markupInvoiceNo] = await nextNumbers(prefix, 2); // free across all invoice tables

    setPreviews([
      {
        type: "Reimbursable",
        invoiceNumber: reimInvoiceNo,
        amount: Number(values.reimbursablePrice),
        vat: 0,
        total: Number(values.reimbursablePrice),
      },
      {
        type: "Markup",
        invoiceNumber: markupInvoiceNo,
        amount: calculatedMarkup,
        vat: calculatedMarkup * 0.075,
        total: calculatedMarkup * 1.075,
      },
    ]);

    setStep(2);
  };

  const updatePreviewNumber = (index: number, newNumber: string) => {
    const updated = [...previews];
    updated[index].invoiceNumber = newNumber;
    setPreviews(updated);
  };

  const attachFn = (id: number, data: { objectPath: string; filename: string; contentType: string }) =>
    addDocument.mutateAsync({ id, data });

  const onSubmit = async () => {
    setIsSubmitting(true);
    doneRef.current = false;
    const values = form.getValues();
    const created: number[] = [];

    // Both invoices stand or fall together.
    const rollback = async () => {
      await Promise.allSettled(created.map((id) => deleteMutation.mutateAsync({ id })));
      created.length = 0;
    };

    progress.start("Creating reimbursable & markup invoices");
    try {
      const clientRecord = clients.find((c) => c.code === values.clientCode);
      if (!clientRecord?.id) throw new Error(`Client record not found for code "${values.clientCode}".`);
      const clientId = clientRecord.id;
      const reimAmount = Number(values.reimbursablePrice);

      const base = {
        clientId,
        invoiceDate: values.invoiceDate,
        invoiceType: "PO" as const,
        bankAccountId: values.bankAccountId,
        currency: values.currency,
        rigWellName: values.rigWellName || "",
        period: values.period,
        markupPercent: 0,
        ...preparedByPayload(values.preparedBy),
      };

      // 1 ── details
      progress.begin("details", "Creating reimbursable invoice (1 of 2)…");
      const reimData = await createMutation.mutateAsync({
        data: {
          ...base,
          invoiceNumber: previews[0].invoiceNumber,
          poNumber: values.reimPoNumber,
          seNumber: values.reimSeNumber,
          applyVatOnSubtotal: false,
          lineItems: [{ serialNo: 1, description: `Reimbursement for ${values.customMatter}`, qty: 1, rate: reimAmount, amount: reimAmount }],
        } as InvoiceInput,
      });
      created.push(reimData.id);

      progress.detail("details", "Creating markup invoice (2 of 2)…");
      const markupData = await createMutation.mutateAsync({
        data: {
          ...base,
          invoiceNumber: previews[1].invoiceNumber,
          poNumber: values.markupPoNumber,
          seNumber: values.markupSeNumber,
          applyVatOnSubtotal: true,
          lineItems: [{ serialNo: 1, description: `Markup on Reimbursement for ${values.customMatter}`, qty: 1, rate: calculatedMarkup, amount: calculatedMarkup }],
        } as InvoiceInput,
      });
      created.push(markupData.id);
      progress.complete("details", "Both invoices created");

      // 2 ── files: every file for BOTH invoices uploads in one parallel batch
      const allFiles = [...reimFiles, ...markupFiles];
      if (allFiles.length > 0) {
        progress.begin("files", `Uploading ${allFiles.length} file(s) in parallel…`);
        const { uploaded, failed } = await uploadFilesConcurrently(allFiles, {
          onProgress: (p) => {
            progress.setFiles(p);
            progress.detail("files", `${p.filter((x) => x.status === "done").length} of ${p.length} uploaded`);
          },
        });
        if (failed.length) throw new Error(`Failed to upload ${failed.map((f) => f.file.name).join(", ")}.`);

        const byFile = new Map(uploaded.map((u) => [u.file, u]));
        await Promise.all([
          attachDocuments([reimData.id], reimFiles.map((f) => toDocInput(byFile.get(f)!)), attachFn),
          attachDocuments([markupData.id], markupFiles.map((f) => toDocInput(byFile.get(f)!)), attachFn),
        ]);
        progress.complete("files", `${allFiles.length} file(s) attached`);
      } else {
        progress.skip("files", "No files to upload");
      }

      // 3 ── final check: what was saved must equal what the preview showed
      progress.begin("check", "Comparing saved totals with your preview…");
      const [reimSaved, markupSaved] = await Promise.all([getInvoice(reimData.id), getInvoice(markupData.id)]);
      const problems: string[] = [];
      if (Math.abs(toNum(reimSaved.total) - reimAmount) > 0.01) problems.push(`Reimbursable total is ${toNum(reimSaved.total)} (expected ${reimAmount})`);
      const expectedMarkup = calculatedMarkup * 1.075;
      if (Math.abs(toNum(markupSaved.total) - expectedMarkup) > 0.01) problems.push(`Markup total is ${toNum(markupSaved.total)} (expected ${expectedMarkup.toFixed(2)})`);
      if (problems.length) {
        doneRef.current = true; // invoices exist; let the user leave and inspect them
        progress.fail(`${problems.join(". ")}. Both invoices are saved — please review them.`);
        return;
      }
      progress.complete("check", "Totals match the preview");

      // 4 ── done
      doneRef.current = true;
      progress.finish("Both invoices are ready");
      toast({ title: "Success", description: "Successfully generated Reimbursable and Markup invoices." });
      setTimeout(() => setLocation("/invoices"), 1400);
    } catch (err: any) {
      const hadCreated = created.length > 0;
      if (hadCreated) await rollback();
      progress.fail(`${err?.message || "An error occurred generating the two invoices."}${hadCreated ? " Nothing was kept: any invoice created in this attempt was rolled back." : ""}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20">
      <div className="flex items-center gap-4">
        {step === 2 ? (
          <Button aria-label="Back" variant="outline" size="icon" onClick={() => setStep(1)} disabled={isSubmitting}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
        ) : (
          <Button aria-label="Back" variant="outline" size="icon" onClick={() => setLocation("/invoices")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">New reimbursable <span className="font-accent text-primary">batch</span></h1>
          <p className="text-sm text-muted-foreground">Automatically generates paired Reimbursable and Markup invoices.</p>
        </div>
      </div>

      {step === 1 && (
        <Form {...form}>
          <form className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
            
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Target Details</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 bg-muted/30 p-3 rounded-md border">
                    <FormField control={form.control} name="uiMonth" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground">Month</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {MONTHS.map((m) => (<SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>))}
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="uiYear" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground">Year</FormLabel>
                        <FormControl><Input className="h-8 text-sm" maxLength={4} {...field} /></FormControl>
                      </FormItem>
                    )} />
                  </div>

                  <FormField
                    control={form.control}
                    name="invoiceDate"
                    render={({ field }) => (
                      <FormItem className="flex flex-col">
                        <FormLabel>Invoice Date</FormLabel>
                        <Popover>
                          <PopoverTrigger asChild>
                            <FormControl>
                              <Button
                                variant={"outline"}
                                className={cn(
                                  "w-full pl-3 text-left font-normal",
                                  !field.value && "text-muted-foreground",
                                )}
                              >
                                {field.value ? (
                                  format(new Date(field.value + "T00:00:00"), "MMM dd, yyyy")
                                ) : (
                                  <span>Pick a date</span>
                                )}
                                <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                              </Button>
                            </FormControl>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={field.value ? new Date(field.value + "T00:00:00") : undefined}
                              onSelect={(date) => field.onChange(date ? format(date, "yyyy-MM-dd") : "")}
                              initialFocus
                            />
                          </PopoverContent>
                        </Popover>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField control={form.control} name="clientId" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Client</FormLabel>
                      <Select onValueChange={(val) => {
                        const numId = Number(val);
                        field.onChange(numId);
                        const selected = clients.find(c => c.id === numId);
                        if (selected) form.setValue("clientCode", selected.code, { shouldValidate: true });
                      }} value={field.value ? String(field.value) : ""}>
                        <FormControl>
                          <SelectTrigger><SelectValue placeholder="Select client" /></SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {clients.map((c) => (
                            <SelectItem key={c.id} value={String(c.id)}>{c.code} – {c.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="currency" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Currency</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="NGN">NGN (₦)</SelectItem>
                          <SelectItem value="USD">USD ($)</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="bankAccountId" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Bank Account ({currency})</FormLabel>
                      <Select
                        onValueChange={(v) => field.onChange(Number(v))}
                        value={field.value ? String(field.value) : ""}
                        disabled={eligibleBankAccounts.length === 0}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={
                              eligibleBankAccounts.length === 0
                                ? `No ${currency} account configured`
                                : "Select bank account"
                            } />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {eligibleBankAccounts.map((b) => (
                            <SelectItem key={b.id} value={String(b.id)}>
                              {b.bankName} — ****{b.accountNumber.slice(-4)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {eligibleBankAccounts.length === 0 && (
                        <p className="text-xs text-destructive">
                          No {currency} bank account is configured. Add one in Settings before creating this invoice.
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                <div className="space-y-4">
                  <FormField control={form.control} name="customMatter" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Custom Matter Description</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Waste Management, Community LTO..." {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="period" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Period</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. JULY 2026" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="rigWellName" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Well Name (Optional)</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. NATT" {...field} />
                      </FormControl>
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="preparedBy" render={({ field }) => (
                    <FormItem>
                      <PreparedBySelect value={field.value ?? ""} onChange={field.onChange} />
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Invoice 1: Reimbursable Config */}
              <Card className="border-blue-200">
                <CardHeader className="bg-blue-50/50 dark:bg-blue-500/10">
                  <CardTitle className="text-lg text-blue-900">Invoice 1: Reimbursable</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 pt-4">
                  <FormField control={form.control} name="reimbursablePrice" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Total Reimbursable Price ({currencySymbol})</FormLabel>
                      <FormControl>
                        <Input type="number" step="0.01" {...field} value={String(field.value ?? "")} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />

                  <div className="grid grid-cols-2 gap-4">
                    <FormField control={form.control} name="reimPoNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel>PO Number</FormLabel>
                        <FormControl><Input {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="reimSeNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel>SE Number</FormLabel>
                        <FormControl><Input {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>

                  <div className="space-y-2 pt-2 border-t">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <Paperclip className="h-4 w-4" /> SE Documents (Reimbursable)
                    </label>
                    <Input 
                      type="file" multiple accept=".pdf,image/jpeg,image/png"
                      onChange={(e) => { if (e.target.files) setReimFiles(Array.from(e.target.files)); }}
                      className="text-sm cursor-pointer"
                    />
                    {reimFiles.length > 0 && (
                      <ul className="space-y-1 mt-2">
                        {reimFiles.map((f, i) => (
                          <li key={i} className="flex items-center justify-between bg-muted px-2 py-1 rounded text-xs">
                            <span className="truncate">{f.name}</span>
                            <button type="button" onClick={() => setReimFiles(reimFiles.filter((_, idx) => idx !== i))} className="text-red-500">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Invoice 2: Markup Config */}
              <Card className="border-amber-200">
                <CardHeader className="bg-amber-50/50 dark:bg-amber-500/10">
                  <CardTitle className="text-lg text-amber-900">Invoice 2: Markup</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 pt-4">
                  <div className="grid grid-cols-2 gap-4">
                    <FormField control={form.control} name="markupPercent" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Markup Percent (%)</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.1" {...field} value={typeof field.value === "number" || typeof field.value === "string" ? field.value : ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Calculated Amount</label>
                      <div className="h-9 px-3 py-1 flex items-center bg-muted/50 rounded-md border font-medium">
                        {currencySymbol}
                        {calculatedMarkup.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <FormField control={form.control} name="markupPoNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel>PO Number</FormLabel>
                        <FormControl><Input {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="markupSeNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel>SE Number</FormLabel>
                        <FormControl><Input {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>

                  <div className="space-y-2 pt-2 border-t">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <Paperclip className="h-4 w-4" /> SE Documents (Markup)
                    </label>
                    <Input 
                      type="file" multiple accept=".pdf,image/jpeg,image/png"
                      onChange={(e) => { if (e.target.files) setMarkupFiles(Array.from(e.target.files)); }}
                      className="text-sm cursor-pointer"
                    />
                    {markupFiles.length > 0 && (
                      <ul className="space-y-1 mt-2">
                        {markupFiles.map((f, i) => (
                          <li key={i} className="flex items-center justify-between bg-muted px-2 py-1 rounded text-xs">
                            <span className="truncate">{f.name}</span>
                            <button type="button" onClick={() => setMarkupFiles(markupFiles.filter((_, idx) => idx !== i))} className="text-red-500">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </CardContent>
              </Card>

            </div>

            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => setLocation("/invoices")}>Cancel</Button>
              <Button
                type="button"
                onClick={handleGeneratePreviews}
                disabled={eligibleBankAccounts.length === 0}
              >
                <Eye className="mr-2 h-4 w-4" /> Next: Preview & Verify
              </Button>
            </div>
          </form>
        </Form>
      )}

      {step === 2 && (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Review Pending Invoices</CardTitle>
              <CardDescription>
                Verify the calculated financial details and adjust the auto-assigned invoice numbers if required before committing.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {selectedBankAccount && (
                <p className="text-sm text-muted-foreground">
                  Both invoices will be paid into{" "}
                  <span className="font-medium text-foreground">
                    {selectedBankAccount.bankName} — ****{selectedBankAccount.accountNumber.slice(-4)}
                  </span>{" "}
                  ({currency}).
                </p>
              )}
              {previews.map((preview, index) => (
                <div key={index} className={`p-4 border rounded-lg space-y-3 ${preview.type === "Reimbursable" ? "bg-blue-50/30 border-blue-100 dark:bg-blue-500/10 dark:border-blue-500/30" : "bg-amber-50/30 border-amber-100 dark:bg-amber-500/10 dark:border-amber-500/30"}`}>
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="font-semibold text-lg">{preview.type} Invoice</span>
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs mb-1 block">Assigned Invoice Number</Label>
                      <Input 
                        value={preview.invoiceNumber} 
                        onChange={(e) => updatePreviewNumber(index, e.target.value)}
                        className="font-mono text-sm"
                        required
                      />
                    </div>
                    <div>
                      <Label className="text-xs mb-1 block">Calculated Data</Label>
                      <div className="text-sm border rounded-md p-2 bg-card space-y-1">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground text-xs">Amount:</span>
                          <span className="font-semibold">{currencySymbol}{preview.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground text-xs">7.5% VAT:</span>
                          <span className="font-medium text-xs">{currencySymbol}{preview.vat.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between border-t pt-1 mt-1">
                          <span className="text-muted-foreground text-xs font-bold">Total:</span>
                          <span className="font-bold text-xs">{currencySymbol}{preview.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setStep(1)} disabled={isSubmitting}>
              Back to Edit Data
            </Button>
            <Button type="button" onClick={onSubmit} disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {isSubmitting ? "Generating..." : "Submit Both Invoices"}
            </Button>
          </div>
        </div>
      )}
      <InvoiceProgressDialog
        state={progress.state}
        onClose={() => {
          progress.close();
          if (doneRef.current) setLocation("/invoices");
        }}
        closeLabel={doneRef.current ? "View invoices" : "Close"}
      />
    </div>
  );
}