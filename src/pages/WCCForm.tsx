import { apiUrl, useAddWccDocument, useCreateWcc, useGetLocation, useListClients, useListLocations, useCurrentUser, customFetch, useReconcileSe } from "@/api-client";
import { errorDialog } from "@/components/feedback";
import { UPLOAD_ACCEPT, splitAllowed, NOT_ALLOWED_MESSAGE, isAllowedFile } from "@/lib/allowed-files";
import WccPreviewTemplate from "@/components/WccPreviewTemplate";
import CateringAnalysisCalculator from "@/components/Cateringanalysiscalculator";
import { CATERING_LABELS } from "@/lib/generateCateringBreakdownPdf";
import RigRateAnalysisCalculator from "@/components/RigRateAnalysisCalculator";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WccCurrencyFields, wccCurrencyPayload, type WccCurrencyValue } from "@/components/wcc-currency-fields";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { generateWccPdfBlob } from "@/lib/generateWCCPdf";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ChevronLeft, Download, Eye, Loader2, Plus, Save, Trash2, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useLocation } from "wouter";
import * as z from "zod";
import { wccFileName } from "@/lib/wcc-file-name";

const MAX_WCC_DOCUMENTS = 8;

function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-2 ${className || ""}`}>
      <label className="text-sm font-medium leading-none">{label}</label>
      {children}
    </div>
  );
}

const wccSchema = z.object({
  clientId: z.coerce.number().min(1, "Client is required"),
  wccType: z.enum(["NORMAL", "CATERING", "RIG_RATE"]),
  vendorNumber: z.string().optional(),
  vendorName: z.string().optional(),
  agreementNo: z.string().optional(),
  poNumber: z.string().optional(),
  wellName: z.string().optional(),
  jobDescription: z.string().optional(),
  networkAct: z.string().optional(),
  serviceEntryNumber: z.string().optional(),
  remarks: z.string().optional(),
  preparedByName: z.string().optional(),
  preparedByTitle: z.string().optional(),
  lineItems: z.array(z.any()).min(1, "At least one item is required"),
});

type FormValues = z.infer<typeof wccSchema>;

function computeTotals(lineItems: any[]) {
  const totalUsdRaw = lineItems.reduce((sum, item) => sum + (Number(item?.amountUsd) || 0), 0);
  const totalNgn = lineItems.reduce((sum, item) => sum + (Number(item?.amountNgn) || 0), 0);
  // If there is no dollar value across any line item, Total US$ should be blank rather than 0.
  const totalUsd: number | "" = totalUsdRaw === 0 ? "" : totalUsdRaw;
  return { totalUsd, totalNgn };
}

function stripInternalFields(lineItems: any[]) {
  return lineItems.map(({ _rateId, _hoursWorked, _billableDays, ...rest }) => rest);
}

function round(n: number, dp: number) {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
}

function computeRigRateLine(
  rate: { id: number; name: string; usddailyRate: number; ngndailyRate: number, agreementNo:string },
  entry: { hoursWorked: string; billableDays: string; splitPercent?: string; splitExchangeRate?: string },
  companySharePercent: number
) {
  let actualQty = 0;
  const days = parseFloat(entry.billableDays || "");
  const hours = parseFloat(entry.hoursWorked || "");

  if (!isNaN(days) && days > 0) {
    actualQty = days;
  } else if (!isNaN(hours) && hours > 0) {
    actualQty = round(hours / 24, 3);
  }

  const effectiveQty = round(actualQty * (companySharePercent / 100), 3);

  // A rate is normally priced in both currencies (usddailyRate + ngndailyRate),
  // in which case each amount comes straight from its own rate — no split.
  // When a rate is only priced in ONE currency, the user can optionally carve
  // it into both: keep `splitPercent`% in the rate's native currency and
  // convert the remainder into the other currency at `splitExchangeRate`.
  // Only meaningful when exactly one of usddailyRate/ngndailyRate is set —
  // if both (or neither) are set, split inputs are ignored.
  const hasUsd = Number(rate.usddailyRate) > 0;
  const hasNgn = Number(rate.ngndailyRate) > 0;
  const splitPercent = parseFloat(entry.splitPercent || "");
  const exchangeRate = parseFloat(entry.splitExchangeRate || "");
  const splitRequested =
    hasUsd !== hasNgn &&
    !isNaN(splitPercent) && splitPercent > 0 && splitPercent <= 100 &&
    !isNaN(exchangeRate) && exchangeRate > 0;

  let amountUsd: number;
  let amountNgn: number;

  if (splitRequested && hasUsd) {
    const nativeAmount = round(effectiveQty * rate.usddailyRate, 2);
    amountUsd = round(nativeAmount * (splitPercent / 100), 2);
    amountNgn = round((nativeAmount - amountUsd) * exchangeRate, 2);
  } else if (splitRequested && hasNgn) {
    const nativeAmount = round(effectiveQty * rate.ngndailyRate, 2);
    amountNgn = round(nativeAmount * (splitPercent / 100), 2);
    amountUsd = round((nativeAmount - amountNgn) / exchangeRate, 2);
  } else {
    amountUsd = round(effectiveQty * (rate.usddailyRate || 0), 2);
    amountNgn = round(effectiveQty * (rate.ngndailyRate || 0), 2);
  }

  return {
    agreementServiceItemNumber: rate.agreementNo || "",
    description: rate.name,
    actualQty,
    uom: "Days",
    splitPercent: companySharePercent,
    effectiveQty,
    rateUsd: rate.usddailyRate,
    rateNgn: rate.ngndailyRate,
    amountUsd,
    amountNgn,
    _rateId: rate.id,
    _hoursWorked: hours,
    _billableDays: days,
  };
}

function computeCateringLine(
  price: { category: string; usddailyRate: number; ngndailyRate: number, agreementNo:string },
  quantity: number
) {
  const amountUsd = round(quantity * price.usddailyRate, 2);
  const amountNgn = round(quantity * price.ngndailyRate, 2);
  
  return {
    agreementServiceItemNumber: price.agreementNo || "",
    description: CATERING_LABELS[price.category] || price.category,
    quantity,
    rateUsd: price.usddailyRate,
    rateNgn: price.ngndailyRate,
    amountUsd,
    amountNgn,
  };
}

export default function WccForm() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [files, setFiles] = useState<File[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDownloadingPreviewPdf, setIsDownloadingPreviewPdf] = useState(false);

  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];

  const createMutation = useCreateWcc();
  const addDocument = useAddWccDocument();

  // "Create WCC from SE": the SE that has no WCC yet; the new WCC is linked to it on save
  const [fromSeId] = useState<number | null>(() => {
    const v = Number(new URLSearchParams(window.location.search).get("fromSe"));
    return v > 0 ? v : null;
  });
  const { data: fromSe } = useReconcileSe(fromSeId);

  const form = useForm<FormValues>({
    resolver: zodResolver(wccSchema as any),
    defaultValues: {
      wccType: "NORMAL",
      lineItems: [{}],
    },
  });

  const { fields, append, remove, replace } = useFieldArray({
    control: form.control,
    name: "lineItems",
  });

  const wccType = form.watch("wccType");
  const clientId = form.watch("clientId");

  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!fromSe || prefilled) return;
    if (fromSe.se.wccId) {
      errorDialog({ title: "This SE already has a WCC", message: `SE ${fromSe.se.seNumber} is already linked to a WCC, so a new one won't be linked to it.` });
    }
    if (fromSe.se.clientId) form.setValue("clientId", fromSe.se.clientId as any);
    if (fromSe.se.poNumber) form.setValue("poNumber", fromSe.se.poNumber);
    setPrefilled(true);
  }, [fromSe, prefilled, form]);
  const isRigRate = wccType === "RIG_RATE";
  const isCatering = wccType === "CATERING";
  const selectedClient = clients.find((c) => c.id === Number(clientId));

  const addFiles = (selected: File[]) => {
    const { ok: incoming, rejected } = splitAllowed(selected);
    if (rejected.length) toast({ title: NOT_ALLOWED_MESSAGE, description: rejected.join(", "), variant: "destructive" });
    setFiles((prev) => {
      const combined = [...prev, ...incoming];
      if (combined.length > MAX_WCC_DOCUMENTS) {
        toast({
          title: "Too many documents",
          description: `You can attach at most ${MAX_WCC_DOCUMENTS} documents. Only the first ${MAX_WCC_DOCUMENTS - prev.length} of your new selection were added.`,
          variant: "destructive",
        });
        return combined.slice(0, MAX_WCC_DOCUMENTS);
      }
      return combined;
    });
  };

  const handleCateringAnalysisApply = ({
    extraBreakfast,
    extraLunchDinner,
    personnelFullAccomm,
    pdfFile,
  }: {
    extraBreakfast: number;
    extraLunchDinner: number;
    personnelFullAccomm: number;
    pdfFile: File;
  }) => {
    setQtyByCategory((prev) => ({
      ...prev,
      EXTRA_BREAKFAST: String(extraBreakfast),
      EXTRA_LUNCH_DINNER: String(extraLunchDinner),
      FULL_ACCOMMODATION: String(personnelFullAccomm),
    }));
    addFiles([pdfFile]);
    toast({ title: "Catering analysis generated", description: "Quantities filled in and the PDF is queued for upload." });
  };

  // Mirrors handleCateringAnalysisApply: the calculator does the day-by-day
  // hours breakdown for this location's period and rolls it up to a
  // billable-days figure per active rate. We just drop those into the same
  // rateInputs state the manual "Billable Days" field writes to, so
  // computeRigRateLine takes over from there — and queue the generated PDF
  // for upload exactly like the catering analysis PDF.
  const handleRigRateAnalysisApply = ({
    billableDaysByRateId,
    splitConfigByRateId,
    pdfFile,
  }: {
    billableDaysByRateId: Record<number, number>;
    splitConfigByRateId?: Record<number, { percent: number; exchangeRate: number }>;
    pdfFile: File;
  }) => {
    setRateInputs((prev) => {
      const next = { ...prev };
      for (const [rateId, billableDays] of Object.entries(billableDaysByRateId)) {
        const id = Number(rateId);
        const split = splitConfigByRateId?.[id];
        next[id] = {
          hoursWorked: "",
          billableDays: String(billableDays),
          splitPercent: split ? String(split.percent) : undefined,
          splitExchangeRate: split ? String(split.exchangeRate) : undefined,
        };
      }
      return next;
    });
    addFiles([pdfFile]);
    toast({ title: "Rig rate analysis generated", description: "Billable days filled in and the PDF is queued for upload." });
  };

  const [selectedLocationId, setSelectedLocationId] = useState<number | null>(null);
  // every WCC belongs to a location; its value is in one currency, part may be paid in the other
  const [currencyValue, setCurrencyValue] = useState<WccCurrencyValue>({ valueCurrency: "USD", splitEnabled: false, splitPercent: "" });
  const [rateInputs, setRateInputs] = useState<Record<number, { hoursWorked: string; billableDays: string; splitPercent?: string; splitExchangeRate?: string }>>({});
  const [qtyByCategory, setQtyByCategory] = useState<Record<string, string>>({});
  const { data, isLoading } = useCurrentUser();

const user = data?.user ?? null;

  const { data: locationsData } = useListLocations(
    { clientId },
    { query: { queryKey: ["locations", clientId], enabled: !!clientId } }
  );
  const locations = Array.isArray(locationsData) 
    ? locationsData.filter((loc: any) => loc.active) 
    : [];

  const { data: locationDetail } = useGetLocation(selectedLocationId as number, {
    query: { queryKey: ["location", selectedLocationId], enabled: (isRigRate || isCatering) && !!selectedLocationId },
  });
  
  const activeRates = (locationDetail?.rates || []).filter((r: any) => r.active);
  const activeCateringPrices = locationDetail?.cateringPrices || [];

  useEffect(() => {
    setSelectedLocationId(null);
    setRateInputs({});
    setQtyByCategory({});
    if (wccType === "NORMAL") {
      replace([{}]);
    } else {
      replace([]);
    }
  }, [wccType, clientId, replace]);

  useEffect(() => {
    if (!clientId) return;
    const client = clients.find((c) => c.id === Number(clientId));
    if (!client || !client.usesWcc) return;
    form.setValue("vendorNumber", client.wccVendorNumber || "");
    form.setValue("vendorName", client.name || "");
    form.setValue("agreementNo", client.wccAgreementNo || "");
  }, [clientId, clients, form]);

  useEffect(() => {
    if ((!isRigRate && !isCatering) || !locationDetail) return;
    form.setValue("wellName", locationDetail.wccWellName || "");
    form.setValue("networkAct", locationDetail.wccNetworkAct || "");
  }, [isRigRate, isCatering, locationDetail, form]);

  useEffect(() => {
    if (!locationDetail) return;

    if (isRigRate) {
      const computed = activeRates
        .map((rate: any) => {
          const entry = rateInputs[rate.id] || { hoursWorked: "", billableDays: "" };
          if (!entry.hoursWorked && !entry.billableDays) return null;
          return computeRigRateLine(rate, entry, Number(locationDetail.companySharePercent));
        })
        .filter(Boolean);
      replace(computed as any[]);
    } 
    
    if (isCatering) {
      const computed = activeCateringPrices
        .map((price: any) => {
          const qty = parseInt(qtyByCategory[price.category] || "0", 10);
          if (isNaN(qty) || qty <= 0) return null;
          return computeCateringLine(price, qty);
        })
        .filter(Boolean);
      replace(computed as any[]);
    }
  }, [rateInputs, qtyByCategory, locationDetail, isRigRate, isCatering, replace]);

  const watchedLineItems = form.watch("lineItems");
  useEffect(() => {
    if (!watchedLineItems || wccType !== "NORMAL") return;

    let reimbursableTotalUsd = 0;
    let reimbursableTotalNgn = 0;

    watchedLineItems.forEach((item) => {
      if (item?.lineRole === "reimbursable") {
        const qty = Number(item.quantity) || 0;
        const rateUsd = item.rateUsd === null || item.rateUsd === undefined || item.rateUsd === "" ? null : Number(item.rateUsd);
        const rateNgn = item.rateNgn === null || item.rateNgn === undefined || item.rateNgn === "" ? null : Number(item.rateNgn);
        if (rateUsd !== null && Number.isFinite(rateUsd)) reimbursableTotalUsd += round(qty * rateUsd, 2);
        if (rateNgn !== null && Number.isFinite(rateNgn)) reimbursableTotalNgn += round(qty * rateNgn, 2);
      }
    });

    watchedLineItems.forEach((item, index) => {
      if (!item) return;

      if (item.lineRole === "markup") {
        const mkPercent = Number(item.markupPercent) || 0;
        const expectedDesc = `Markup(${mkPercent}%)`;
        const expectedQty = 1;
        const expectedRateUsd = reimbursableTotalUsd > 0 ? round(reimbursableTotalUsd * (mkPercent / 100), 2) : null;
        const expectedRateNgn = reimbursableTotalNgn > 0 ? round(reimbursableTotalNgn * (mkPercent / 100), 2) : null;
        const expectedUsd = expectedRateUsd === null ? null : round(expectedQty * expectedRateUsd, 2);
        const expectedNgn = expectedRateNgn === null ? null : round(expectedQty * expectedRateNgn, 2);

        if (item.description !== expectedDesc) form.setValue(`lineItems.${index}.description`, expectedDesc);
        if (Number(item.quantity) !== expectedQty) form.setValue(`lineItems.${index}.quantity`, expectedQty);
        if (Number(item.rateUsd) !== expectedRateUsd) form.setValue(`lineItems.${index}.rateUsd`, expectedRateUsd);
        if (Number(item.rateNgn) !== expectedRateNgn) form.setValue(`lineItems.${index}.rateNgn`, expectedRateNgn);
        if (Number(item.amountUsd) !== expectedUsd) form.setValue(`lineItems.${index}.amountUsd`, expectedUsd);
        if (Number(item.amountNgn) !== expectedNgn) form.setValue(`lineItems.${index}.amountNgn`, expectedNgn);
      } else {
        const qty = Number(item.quantity) || 0;
        const rateUsd = item.rateUsd === null || item.rateUsd === undefined || item.rateUsd === "" ? null : Number(item.rateUsd);
        const rateNgn = item.rateNgn === null || item.rateNgn === undefined || item.rateNgn === "" ? null : Number(item.rateNgn);
        const calcUsd = rateUsd === null || !Number.isFinite(rateUsd) ? null : round(qty * rateUsd, 2);
        const calcNgn = rateNgn === null || !Number.isFinite(rateNgn) ? null : round(qty * rateNgn, 2);

        if (item.amountUsd !== calcUsd) form.setValue(`lineItems.${index}.amountUsd`, calcUsd);
        if (item.amountNgn !== calcNgn) form.setValue(`lineItems.${index}.amountNgn`, calcNgn);
      }
    });
  }, [JSON.stringify(watchedLineItems), wccType, form]);

  const watchedValues = form.watch();
  const previewClient = clients.find((c) => c.id === Number(watchedValues.clientId));
  const { totalUsd: previewTotalUsd, totalNgn: previewTotalNgn } = computeTotals(watchedValues.lineItems || []);
  
  const previewData = {
    ...watchedValues,
    lineItems: stripInternalFields(watchedValues.lineItems || []),
    clientCode: previewClient?.code || "",
    clientName: previewClient?.name || "",
    totalUsd: previewTotalUsd,
    totalNgn: previewTotalNgn,
  };

  const handlePreview = async () => {
    setIsGenerating(true);
    try {
      if (isRigRate) {
        const hasConflict = Object.values(rateInputs).some(
          (entry) => parseFloat(entry.hoursWorked || "0") > 0 && parseFloat(entry.billableDays || "0") > 0
        );
        if (hasConflict) {
          toast({ 
            title: "Validation Error", 
            description: "Hours Worked and Billable Days cannot be submitted at the same time for a Rig Rate.", 
            variant: "destructive" 
          });
          return;
        }
      }

      const isValid = await form.trigger();
      if (!isValid) return;
      if (watchedValues.lineItems.length === 0) {
        toast({ title: "Cannot preview", description: "At least one valid line item is required.", variant: "destructive" });
        return;
      }
      setStep(2);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPreviewPdf = async () => {
    setIsDownloadingPreviewPdf(true);
    try {
      const client = clients.find((c) => c.id === Number(watchedValues.clientId));
      if (!client) {
        toast({ title: "Client details not found", variant: "destructive" });
        return;
      }
      const blob = await generateWccPdfBlob(previewData, client, user?.signature);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = wccFileName(previewData);
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast({ title: "Failed to generate PDF", variant: "destructive" });
    } finally {
      setIsDownloadingPreviewPdf(false);
    }
  };

  const onSubmit = async (values: FormValues) => {
    setIsSubmitting(true);
    try {
      const { totalUsd, totalNgn } = computeTotals(values.lineItems);
      const newWcc = await createMutation.mutateAsync({
        data: {
          ...values,
          locationId: selectedLocationId,
          ...wccCurrencyPayload(currencyValue),
          lineItems: stripInternalFields(values.lineItems),
          ...(fromSeId && fromSe && !fromSe.se.wccId ? { fromSeId } : {}),
          totalUsd: totalUsd === "" ? null : totalUsd,
          totalNgn: totalNgn === "" ? null : totalNgn,
        },
      });

      if (files.length > 0 && newWcc.id) {
        for (const file of files) {
          
          const shortUuid = Math.random().toString(36).substring(2, 10);
          const extension = file.name.split('.').pop();
          
          // 2. Define the new custom name
          const customFileName = newWcc?.id 
            ? `WCC-${newWcc.id}-${shortUuid}.${extension}` 
            : file.name;
          // customFetch already throws on !res.ok and returns the parsed
          // JSON body directly (not a Response) — so this is the request
          // payload, not something with .ok/.json() on it.
          const { uploadURL, objectPath } = (await customFetch(apiUrl("/api/storage/uploads/request-url"), {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: customFileName, size: file.size, contentType: file.type }),
          })) as { uploadURL: string; objectPath: string };

          const uploadRes = await fetch(uploadURL, {
            method: "PUT",
            headers: { "Content-Type": file.type, "x-ms-blob-type": "BlockBlob" },
            body: file,
          });

          if (uploadRes.ok) {
            await addDocument.mutateAsync({
              id: newWcc.id,
              data: { objectPath, filename: file.name, contentType: file.type },
            });
          }
        }
      }

      toast({ title: "WCC Created Successfully" });
      setLocation(`/wcc/${newWcc.id}`);
    } catch (error: any) {
      toast({ title: "Failed to save WCC", description: error.message, variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const stepMeta = [
    { n: 1, title: "Details", description: "Client, WCC and job information" },
    { n: 2, title: "Line Items", description: "Charges, rates and calculations" },
    { n: 3, title: "Documents", description: "Supporting documents" },
    { n: 4, title: "Review", description: "Review and confirm" },
  ];

  const goNext = () => setStep((prev) => Math.min(4, prev + 1) as 1 | 2 | 3 | 4);
  const goBack = () => setStep((prev) => Math.max(1, prev - 1) as 1 | 2 | 3 | 4);

  const validateAndNext = async () => {
    if (step === 1) {
      const ok = await form.trigger(["clientId", "wccType"]);
      if (!ok) return;
    }
    if (step === 2) {
      if (isRigRate) {
        const hasConflict = Object.values(rateInputs).some((entry) => parseFloat(entry.hoursWorked || "0") > 0 && parseFloat(entry.billableDays || "0") > 0);
        if (hasConflict) {
          toast({ title: "Validation Error", description: "Hours Worked and Billable Days cannot be submitted at the same time for a Rig Rate.", variant: "destructive" });
          return;
        }
      }
      const ok = await form.trigger("lineItems");
      if (!ok || (form.getValues("lineItems") || []).length === 0) {
        toast({ title: "Line items required", description: "Add at least one valid line item before continuing.", variant: "destructive" });
        return;
      }
      if (!selectedLocationId) {
        toast({ title: "Location required", description: "Pick the location this WCC is for.", variant: "destructive" });
        return;
      }
      const pct = Number(currencyValue.splitPercent) || 0;
      if (currencyValue.valueCurrency !== "BOTH" && currencyValue.splitEnabled && (pct <= 0 || pct >= 100)) {
        toast({ title: "Check the split", description: "The split must be more than 0% and less than 100%.", variant: "destructive" });
        return;
      }
    }
    goNext();
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-24">
      <div className="flex items-center gap-4">
        <Button variant="outline" size="icon" onClick={() => (step === 1 ? setLocation("/") : goBack())}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Create WCC</h1>
          <p className="text-sm text-muted-foreground">Complete the WCC in four simple steps.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stepMeta.map((item) => (
          <button key={item.n} type="button" onClick={() => item.n < step ? setStep(item.n as any) : undefined} className={`text-left rounded-lg border p-3 transition ${step === item.n ? "border-primary bg-primary/5" : item.n < step ? "hover:bg-muted" : "opacity-60"}`}>
            <div className="flex items-center gap-2">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${step >= item.n ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{item.n}</span>
              <span className="font-medium text-sm">{item.title}</span>
            </div>
            <p className="mt-1 hidden sm:block text-xs text-muted-foreground">{item.description}</p>
          </button>
        ))}
      </div>

      <Form {...form}>
        <form className="space-y-6" onSubmit={(e) => e.preventDefault()}>
          {step === 1 && (
            <div className="space-y-6">
              {fromSe && !fromSe.se.wccId && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm">
                  Creating the WCC for SE <b className="font-mono">{fromSe.se.seNumber}</b>. Client and PO are filled in from the SE.
                  {(["USD", "NGN"] as const).filter((c) => fromSe.se.balance[c].amount > 0).map((c) => (
                    <span key={c}> SE amount: {c} {fromSe.se.balance[c].amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}.</span>
                  ))}
                  {" "}On save, this WCC is linked to the SE.
                </div>
              )}
              <Card>
                <CardHeader><CardTitle>WCC Details</CardTitle></CardHeader>
                <CardContent className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <FormField control={form.control} name="clientId" render={({ field }) => (
                      <FormItem><FormLabel>Client</FormLabel><Select onValueChange={field.onChange} value={String(field.value || "")}><FormControl><SelectTrigger><SelectValue placeholder="Select Client" /></SelectTrigger></FormControl><SelectContent>{clients.filter((c) => c.usesWcc).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>
                    )}/>
                    <FormField control={form.control} name="wccType" render={({ field }) => (
                      <FormItem><FormLabel>WCC Type</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="NORMAL">Normal</SelectItem><SelectItem value="CATERING">Catering</SelectItem><SelectItem value="RIG_RATE">Rig Rate</SelectItem></SelectContent></Select></FormItem>
                    )}/>
                    <Field label="Vendor Number"><Input {...form.register("vendorNumber")} /></Field>
                    <Field label="Vendor Name"><Input {...form.register("vendorName")} /></Field>
                    <Field label="Uniterm Agreement No."><Input {...form.register("agreementNo")} /></Field>
                    <Field label="PO Number"><Input {...form.register("poNumber")} /></Field>
                    <Field label="Well Name">
                    <Input 
                      {...form.register("wellName")} 
                      readOnly={isRigRate || isCatering}
                      placeholder={isRigRate || isCatering ? "Auto-filled from location in Step 2" : ""} 
                    />
                  </Field>
                    <Field label="Network / Act. / Act. El."><Input {...form.register("networkAct")} /></Field>
                    <Field label="Service Entry #"><Input {...form.register("serviceEntryNumber")} /></Field>
                    <Field label="Prepared By — Name"><Input {...form.register("preparedByName")} /></Field>
                    <Field label="Prepared By — Title / REF Indicator"><Input {...form.register("preparedByTitle")} /></Field>
                  </div>
                  <Field label="Job Description"><Textarea rows={4} {...form.register("jobDescription")} /></Field>
                  <Field label="Remarks"><Textarea rows={3} {...form.register("remarks")} /></Field>
                </CardContent>
              </Card>
              <div className="flex justify-end"><Button type="button" onClick={validateAndNext}>Continue to Line Items</Button></div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              {wccType === "NORMAL" && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0"><div><CardTitle>Line Items</CardTitle><p className="text-sm text-muted-foreground mt-1">Enter each charge separately. Currency rates are independent.</p></div><Button type="button" variant="outline" onClick={() => append({})}><Plus className="mr-2 h-4 w-4"/>Add Line Item</Button></CardHeader>
                  <CardContent className="space-y-4">
                    {fields.length === 0 && <p className="text-sm text-muted-foreground">No line items yet.</p>}
                    {fields.map((field, index) => {
                      const role = form.watch(`lineItems.${index}.lineRole`);
                      return <div key={field.id} className="rounded-xl border bg-card p-4 space-y-4">
                        <div className="flex items-center justify-between"><div><p className="font-semibold">Line {index + 1}</p><p className="text-xs text-muted-foreground">{role === "markup" ? "Markup line" : role === "reimbursable" ? "Reimbursable line" : "General line"}</p></div><Button type="button" variant="ghost" size="icon" className="text-destructive" onClick={() => remove(index)} disabled={fields.length === 1}><Trash2 className="h-4 w-4"/></Button></div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                          <Field label="Agreement Item #"><Input {...form.register(`lineItems.${index}.agreementServiceItemNumber`)} /></Field>
                          <Field label="Description" className="lg:col-span-2"><Input {...form.register(`lineItems.${index}.description`)} readOnly={role === "markup"}/></Field>
                          <Field label="Role"><Select value={role || "none"} onValueChange={(v) => { form.setValue(`lineItems.${index}.lineRole`, v === "none" ? null : v); if (v === "markup") { form.setValue(`lineItems.${index}.quantity`, 1); } }}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">—</SelectItem><SelectItem value="reimbursable">Reimbursable</SelectItem><SelectItem value="markup">Markup</SelectItem></SelectContent></Select></Field>
                          {role === "markup" && <Field label="Markup %"><Input type="number" step="0.01" {...form.register(`lineItems.${index}.markupPercent`)} /></Field>}
                          <Field label="QTY"><Input type="number" step="0.0001" {...form.register(`lineItems.${index}.quantity`)} readOnly={role === "markup"}/></Field>
                          <Field label="Rate US$"><Input type="number" step="0.01" {...form.register(`lineItems.${index}.rateUsd`)} readOnly={role === "markup"} onChange={(e) => form.setValue(`lineItems.${index}.rateUsd`, e.target.value === "" ? null : e.target.value)}/></Field>
                          <Field label="Rate NGN"><Input type="number" step="0.01" {...form.register(`lineItems.${index}.rateNgn`)} readOnly={role === "markup"} onChange={(e) => form.setValue(`lineItems.${index}.rateNgn`, e.target.value === "" ? null : e.target.value)}/></Field>
                          <Field label="Amount US$"><Input type="number" step="0.01" {...form.register(`lineItems.${index}.amountUsd`)} readOnly /></Field>
                          <Field label="Amount NGN"><Input type="number" step="0.01" {...form.register(`lineItems.${index}.amountNgn`)} readOnly /></Field>
                          <Field label="PO Number"><Input {...form.register(`lineItems.${index}.poNumber`)} /></Field>
                          <Field label="Service Entry #"><Input {...form.register(`lineItems.${index}.serviceEntryNumber`)} /></Field>
                        </div>
                      </div>;
                    })}
                    <FormField control={form.control} name="lineItems" render={() => <FormItem><FormMessage/></FormItem>}/>
                  </CardContent>
                </Card>
              )}

              {(isRigRate || isCatering) && <Card><CardHeader><CardTitle>{isRigRate ? "Rig Rate" : "Catering"}</CardTitle><p className="text-sm text-muted-foreground">Select a location and enter the operational quantities.</p></CardHeader><CardContent className="space-y-5">
                {!clientId ? <p className="text-sm text-muted-foreground">Select a client in Step 1 first.</p> : <>
                  <Field label="Location"><Select onValueChange={(v) => {setSelectedLocationId(Number(v));setRateInputs({});setQtyByCategory({});}} value={selectedLocationId ? String(selectedLocationId) : ""}><SelectTrigger><SelectValue placeholder="Select Location"/></SelectTrigger><SelectContent>{locations.map((loc:any)=><SelectItem key={loc.id} value={String(loc.id)}>{loc.wccWellName || loc.name}</SelectItem>)}</SelectContent></Select></Field>
                  {selectedLocationId && locationDetail && isRigRate && (
                    <div className="space-y-4">
                      {selectedClient?.usesRigRateBreakdown ? (
                        <RigRateAnalysisCalculator
                          locationLabel={locationDetail?.name}
                          wellName={form.watch("wellName") || locationDetail?.wccWellName || ""}
                          companySharePercent={Number(locationDetail.companySharePercent)}
                          rates={activeRates.map((rate: any) => ({ ...rate, agreementNo: rate.agreementNo ?? undefined }))}
                          onApply={handleRigRateAnalysisApply}
                        />
                      ) : (
                        <>
                          <p className="text-sm text-muted-foreground">
                            Company share: {Number(locationDetail.companySharePercent)}%
                          </p>
                          {activeRates.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No active rates found.</p>
                          ) : (
                            activeRates.map((rate: any) => {
                              const entry = rateInputs[rate.id] || { hoursWorked: "", billableDays: "" };
                              const line = (entry.hoursWorked || entry.billableDays)
                                ? computeRigRateLine(rate, entry, Number(locationDetail.companySharePercent))
                                : null;
                              const hasUsd = Number(rate.usddailyRate) > 0;
                              const hasNgn = Number(rate.ngndailyRate) > 0;
                              const singleCurrency = hasUsd !== hasNgn;

                              return (
                                <div key={rate.id} className="rounded-xl border p-4 space-y-3">
                                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                    <span className="font-medium">{rate.name}</span>
                                    <div className="flex gap-2">
                                      <Input
                                        type="number"
                                        step="0.01"
                                        placeholder="Hours Worked"
                                        value={entry.hoursWorked}
                                        disabled={!!entry.billableDays}
                                        onChange={(e) =>
                                          setRateInputs({
                                            ...rateInputs,
                                            [rate.id]: { ...entry, hoursWorked: e.target.value, billableDays: "" },
                                          })
                                        }
                                      />
                                      <Input
                                        type="number"
                                        step="0.01"
                                        placeholder="Billable Days"
                                        value={entry.billableDays}
                                        disabled={!!entry.hoursWorked}
                                        onChange={(e) =>
                                          setRateInputs({
                                            ...rateInputs,
                                            [rate.id]: { ...entry, hoursWorked: "", billableDays: e.target.value },
                                          })
                                        }
                                      />
                                    </div>
                                  </div>
                                  {singleCurrency && (
                                    <div className="flex flex-col md:flex-row gap-2 items-start md:items-center text-sm">
                                      <span className="text-muted-foreground">
                                        This rate is only priced in {hasUsd ? "USD" : "NGN"}. Split it across both currencies (optional):
                                      </span>
                                      <Input
                                        type="number"
                                        max="100"
                                        step="0.01"
                                        placeholder={`% kept in ${hasUsd ? "USD" : "NGN"}`}
                                        className="w-40"
                                        value={entry.splitPercent || ""}
                                        onChange={(e) =>
                                          setRateInputs({
                                            ...rateInputs,
                                            [rate.id]: { ...entry, splitPercent: e.target.value },
                                          })
                                        }
                                      />
                                      <Input
                                        type="number"
                                        step="0.0001"
                                        placeholder="Exchange rate"
                                        className="w-40"
                                        value={entry.splitExchangeRate || ""}
                                        onChange={(e) =>
                                          setRateInputs({
                                            ...rateInputs,
                                            [rate.id]: { ...entry, splitExchangeRate: e.target.value },
                                          })
                                        }
                                      />
                                    </div>
                                  )}
                                  {line && (
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                                      <div>Actual QTY <b>{line.actualQty}</b></div>
                                      <div>Effective QTY <b>{line.effectiveQty}</b></div>
                                      <div>Amount US$ <b>{line.amountUsd.toLocaleString()}</b></div>
                                      <div>Amount NGN <b>{line.amountNgn.toLocaleString()}</b></div>
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {selectedLocationId && locationDetail && isCatering && <div className="space-y-4">{selectedClient?.usesCateringBreakdown&&<CateringAnalysisCalculator locationLabel={locationDetail?.wccWellName||locationDetail?.name} onApply={handleCateringAnalysisApply}/>} {activeCateringPrices.length===0?<p className="text-sm text-muted-foreground">No active catering prices found.</p>:activeCateringPrices.map((price:any)=>{const qty=qtyByCategory[price.category]||"";const line=qty&&parseInt(qty,10)>0?computeCateringLine(price,parseInt(qty,10)):null;return <div key={price.category} className="rounded-xl border p-4 space-y-3"><div className="flex items-center justify-between gap-3"><span className="font-medium">{CATERING_LABELS[price.category]||price.category}</span><Input type="number" placeholder="Quantity" className="w-32" value={qty} onChange={e=>setQtyByCategory({...qtyByCategory,[price.category]:e.target.value})}/></div>{line&&<div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm"><div>Rate US$ <b>{line.rateUsd}</b></div><div>Rate NGN <b>{line.rateNgn}</b></div><div>Amount US$ <b>{line.amountUsd.toLocaleString()}</b></div><div>Amount NGN <b>{line.amountNgn.toLocaleString()}</b></div></div>}</div>})}</div>}
                </>}
              </CardContent></Card>}

              <WccCurrencyFields
                locations={locations}
                locationId={selectedLocationId}
                onLocationChange={(id) => setSelectedLocationId(id)}
                showLocationPicker={!isRigRate && !isCatering}
                value={currencyValue}
                onChange={setCurrencyValue}
                totalUsd={Number(previewTotalUsd) || 0}
                totalNgn={Number(previewTotalNgn) || 0}
              />

              <div className="flex justify-between"><Button type="button" variant="outline" onClick={goBack}><ChevronLeft className="mr-2 h-4 w-4"/>Back</Button><Button type="button" onClick={validateAndNext}>Continue to Documents</Button></div>
            </div>
          )}

          {step === 3 && <div className="space-y-6"><Card><CardHeader><CardTitle>Supporting Documents</CardTitle><p className="text-sm text-muted-foreground">Attach PDFs or images that support this WCC. Maximum {MAX_WCC_DOCUMENTS} files.</p></CardHeader><CardContent className="space-y-4"><Input type="file" multiple accept={UPLOAD_ACCEPT} disabled={files.length>=MAX_WCC_DOCUMENTS} onChange={e=>{if(!e.target.files)return;addFiles(Array.from(e.target.files));e.target.value=""}} className="cursor-pointer"/><div className="text-sm text-muted-foreground">{files.length}/{MAX_WCC_DOCUMENTS} new files selected</div>{files.length>0&&<ul className="grid grid-cols-1 md:grid-cols-2 gap-2">{files.map((f,i)=><li key={i} className="flex items-center justify-between rounded-lg bg-muted p-3 text-sm"><span className="truncate">{f.name}</span><Button type="button" variant="ghost" size="icon" className="text-destructive" onClick={()=>setFiles(files.filter((_,idx)=>idx!==i))}><X className="h-4 w-4"/></Button></li>)}</ul>}</CardContent></Card><div className="flex justify-between"><Button type="button" variant="outline" onClick={goBack}><ChevronLeft className="mr-2 h-4 w-4"/>Back</Button><Button type="button" onClick={goNext}>Continue to Review</Button></div></div>}

          {step === 4 && <div className="space-y-6"><Card className="overflow-auto p-4 bg-gray-100"><WccPreviewTemplate data={{...previewData,signature:user?.signature}}/></Card><div className="flex flex-wrap justify-between gap-3"><Button type="button" variant="outline" onClick={goBack}><ChevronLeft className="mr-2 h-4 w-4"/>Back</Button><div className="flex flex-wrap gap-3"><Button type="button" variant="outline" onClick={handleDownloadPreviewPdf} disabled={isDownloadingPreviewPdf}>{isDownloadingPreviewPdf?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Download className="mr-2 h-4 w-4"/>}Download PDF</Button><Button type="button" onClick={form.handleSubmit(onSubmit)} disabled={isSubmitting}>{isSubmitting?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Save className="mr-2 h-4 w-4"/>}{isSubmitting?"Saving...":"Confirm & Save WCC"}</Button></div></div></div>}
        </form>
      </Form>
    </div>
  );
}
