import { PdfPreview } from "@/components/pdf-preview";
import { wccLabel } from "@/lib/wcc-label";
import { wccFileName } from "@/lib/wcc-file-name";
import { UPLOAD_ACCEPT, splitAllowed, NOT_ALLOWED_MESSAGE, isAllowedFile } from "@/lib/allowed-files";
import { apiUrl, useGetWcc, useListClients, useUpdateWcc, useDeleteWcc, useAddWccDocument, useCurrentUser, useGetLocation, useListLocations, customFetch } from "@/api-client";
import CateringAnalysisCalculator from "@/components/Cateringanalysiscalculator";
import { CATERING_LABELS } from "@/lib/generateCateringBreakdownPdf";
import RigRateAnalysisCalculator from "@/components/RigRateAnalysisCalculator";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WccCurrencyFields, wccCurrencyPayload, type WccCurrencyValue } from "@/components/wcc-currency-fields";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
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
import { generateWccPdfBlob } from "@/lib/generateWCCPdf";
import { ArrowLeft, ChevronLeft, Download, Eye, Loader2, Plus, Save, Trash2, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";

const MAX_WCC_DOCUMENTS = 8;

function computeTotals(lineItems: any[]) {
  const totalUsdRaw = lineItems.reduce((sum, item) => sum + (Number(item?.amountUsd) || 0), 0);
  const totalNgnRaw = lineItems.reduce((sum, item) => sum + (Number(item?.amountNgn) || 0), 0);
  // If there is no dollar value across any line item, Total US$ should be blank rather than 0.
  const totalUsd: number | "" = totalUsdRaw === 0 ? "" : totalUsdRaw;
  const totalNgn: number | "" = totalNgnRaw === 0 ? "" : totalNgnRaw;
  return { totalUsd, totalNgn };
}

function stripInternalFields(lineItems: any[]) {
  return lineItems.map(({ _rateId, _hoursWorked, _billableDays, ...rest }) => rest);
}

function round(n: number, dp: number) {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
}

const emptyNormalLine = () => ({
  agreementServiceItemNumber: "",
  description: "",
  quantity: "",
  rateUsd: "",
  rateNgn: "",
  amountUsd: "",
  amountNgn: "",
  lineRole: null as string | null,
  poNumber: "",
  serviceEntryNumber: "",
  markupPercent: "",
});

function computeRigRateLine(
  rate: { id: number; name: string; usddailyRate: number; ngndailyRate: number; agreementNo: string },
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

  // See WccForm.tsx's computeRigRateLine for the rationale: a rate priced in
  // only one currency can optionally be split, keeping splitPercent% in its
  // native currency and converting the remainder at splitExchangeRate.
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
  price: { category: string; usddailyRate: number; ngndailyRate: number; agreementNo: string },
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

const emptyRigRateLine = () => ({
  agreementServiceItemNumber: "",
  description: "",
  hoursWorked: "",
  billableDays: "",
  actualQty: "",
  uom: "Days",
  splitPercent: "",
  effectiveQty: "",
  rateUsd: "",
  rateNgn: "",
  amountUsd: "",
  amountNgn: "",
});

export default function WccEdit() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const id = Number(params.id);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [clientId, setClientId] = useState<number | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [isDownloadingPreviewPdf, setIsDownloadingPreviewPdf] = useState(false);

  const { data: wcc, isLoading } = useGetWcc(id, {
    query: { queryKey: id ? ["wcc", id] : ["wcc"], enabled: !!id },
  });
  const { data: clientsData } = useListClients();

  const clients = Array.isArray(clientsData) ? clientsData : [];
  
  const { data } = useCurrentUser();

  const user = data?.user ?? null;

  const updateWcc = useUpdateWcc();
  const deleteWcc = useDeleteWcc();
  const addDocument = useAddWccDocument();

  const [header, setHeader] = useState({
    vendorNumber: "",
    vendorName: "",
    agreementNo: "",
    poNumber: "",
    wellName: "",
    jobDescription: "",
    serviceEntryNumber: "",
    networkAct: "",
    remarks: "",
    preparedByName: "",
    preparedByTitle: "",
  });
  const [lineItems, setLineItems] = useState<any[]>([]);
  const isRigRate = wcc?.wccType === "RIG_RATE";
  const isNormal = wcc?.wccType === "NORMAL";
  const isCatering = wcc?.wccType === "CATERING";

  // Location/rate picker state — mirrors WccForm's create-time flow, used to
  // recompute rig-rate / catering line items from a client's location & rates.
  const [selectedLocationId, setSelectedLocationId] = useState<number | null>(null);
  const [rateInputs, setRateInputs] = useState<Record<number, { hoursWorked: string; billableDays: string; splitPercent?: string; splitExchangeRate?: string }>>({});
  const [qtyByCategory, setQtyByCategory] = useState<Record<string, string>>({});
  // the WCC's own location (every WCC has one) and its currency split
  const [wccLocationId, setWccLocationId] = useState<number | null>(null);
  const [currencyValue, setCurrencyValue] = useState<WccCurrencyValue>({ valueCurrency: "USD", splitEnabled: false, splitPercent: "" });
  const [useCurrentRate, setUseCurrentRate] = useState(false);

  const { data: locationsData } = useListLocations(
    { clientId: clientId ?? undefined },
    { query: { queryKey: ["locations", clientId], enabled: !!clientId } }
  );
  const locations = Array.isArray(locationsData) ? locationsData.filter((loc: any) => loc.active) : [];

  const { data: locationDetail } = useGetLocation(selectedLocationId as number, {
    query: { queryKey: ["location", selectedLocationId], enabled: (isRigRate || isCatering) && !!selectedLocationId },
  });

  const activeRates = (locationDetail?.rates || [])
    .filter((r: any) => r.active)
    .map((r: any) => ({
      ...r,
      agreementNo: r.agreementNo ?? "",
    }));
  const activeCateringPrices = locationDetail?.cateringPrices || [];

  useEffect(() => {
    if ((!isRigRate && !isCatering) || !locationDetail) return;
    setHeader((prev) => ({
      ...prev,
      wellName: locationDetail.wccWellName || prev.wellName,
      networkAct: locationDetail.wccNetworkAct || prev.networkAct,
    }));
  }, [isRigRate, isCatering, locationDetail]);

  // Only recompute/replace lineItems from the picker once the user has actively
  // selected a location — never wipe the WCC's existing saved items on load.
  useEffect(() => {
    if (!selectedLocationId || !locationDetail) return;

    if (isRigRate) {
      const computed = activeRates
        .map((rate: any) => {
          const entry = rateInputs[rate.id] || { hoursWorked: "", billableDays: "" };
          if (!entry.hoursWorked && !entry.billableDays) return null;
          return computeRigRateLine(rate, entry, Number(locationDetail.companySharePercent));
        })
        .filter(Boolean);
      setLineItems(computed as any[]);
    }

    if (isCatering) {
      const computed = activeCateringPrices
        .map((price: any) => {
          const qty = parseInt(qtyByCategory[price.category] || "0", 10);
          if (isNaN(qty) || qty <= 0) return null;
          return computeCateringLine(price, qty);
        })
        .filter(Boolean);
      setLineItems(computed as any[]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateInputs, qtyByCategory, locationDetail, selectedLocationId, isRigRate, isCatering]);

  useEffect(() => {
    if (!wcc) return;
    const w = wcc as any;
    setWccLocationId(w.locationId ?? null);
    setCurrencyValue({
      valueCurrency: w.valueCurrency === "BOTH" || (Number(w.totalUsd) > 0 && Number(w.totalNgn) > 0) ? "BOTH"
        : w.valueCurrency === "NGN" ? "NGN" : w.valueCurrency === "USD" ? "USD" : Number(w.totalUsd) > 0 || !Number(w.totalNgn) ? "USD" : "NGN",
      splitEnabled: !!w.splitEnabled,
      splitPercent: w.splitPercent != null ? String(Number(w.splitPercent)) : "",
    });
    setUseCurrentRate(false);
    setClientId(wcc.clientId || null);
    setHeader({
      vendorNumber: wcc.vendorNumber || "",
      vendorName: wcc.vendorName || "",
      agreementNo: wcc.agreementNo || "",
      poNumber: wcc.poNumber || "",
      wellName: wcc.wellName || "",
      jobDescription: wcc.jobDescription || "",
      serviceEntryNumber: wcc.serviceEntryNumber || "",
      networkAct: wcc.networkAct || "",
      remarks: wcc.remarks || "",
      preparedByName: wcc.preparedByName || "",
      preparedByTitle: wcc.preparedByTitle || "",
    });
    setLineItems(
      wcc.lineItems && wcc.lineItems.length > 0
        ? wcc.lineItems
        : [wcc.wccType === "RIG_RATE" ? emptyRigRateLine() : emptyNormalLine()]
    );
  }, [wcc?.id]);

  const handleClientChange = (newClientId: string) => {
    const numericId = Number(newClientId);
    setClientId(numericId);
    const selectedClient = clients.find((c) => c.id === numericId);
    if (selectedClient && selectedClient.usesWcc) {
      setHeader((prev) => ({
        ...prev,
        vendorNumber: selectedClient.wccVendorNumber || prev.vendorNumber,
        vendorName: selectedClient.name || prev.vendorName,
        agreementNo: selectedClient.wccAgreementNo || prev.agreementNo,
      }));
    }
    setSelectedLocationId(null);
    setRateInputs({});
    setQtyByCategory({});
  };

  useEffect(() => {
    if (lineItems.length === 0) return;

    let reimbursableUsd = 0;
    let reimbursableNgn = 0;

    if (!isRigRate) {
      lineItems.forEach((item) => {
        if (item.lineRole === "reimbursable") {
          const qty = Number(item.quantity) || 0;
          const rateUsd = item.rateUsd === null || item.rateUsd === undefined || item.rateUsd === "" ? null : Number(item.rateUsd);
          const rateNgn = item.rateNgn === null || item.rateNgn === undefined || item.rateNgn === "" ? null : Number(item.rateNgn);
          if (rateUsd !== null && Number.isFinite(rateUsd)) reimbursableUsd += round(qty * rateUsd, 2);
          if (rateNgn !== null && Number.isFinite(rateNgn)) reimbursableNgn += round(qty * rateNgn, 2);
        }
      });
    }

    let hasChanges = false;
    const updated = lineItems.map((item) => {
      if (isRigRate) {
        const hw = Number(item.hoursWorked) || 0;
        const bd = Number(item.billableDays) || 0;
        
        const computedActualQty = bd > 0 ? bd : hw > 0 ? round(hw / 24, 3) : Number(item.actualQty) || 0;
        const sp = Number(item.splitPercent) || 0;
        const effectiveQty = round(computedActualQty * (sp / 100), 3);
        const rateUsd = Number(item.rateUsd) || 0;
        const rateNgn = Number(item.rateNgn) || 0;
        
        const calcUsd = round(effectiveQty * rateUsd, 2);
        const calcNgn = round(effectiveQty * rateNgn, 2);

        if (
          Number(item.actualQty) !== computedActualQty ||
          Number(item.effectiveQty) !== effectiveQty ||
          Number(item.amountUsd) !== calcUsd ||
          Number(item.amountNgn) !== calcNgn
        ) {
          hasChanges = true;
          return { ...item, actualQty: computedActualQty, effectiveQty, amountUsd: calcUsd, amountNgn: calcNgn };
        }
      } else if (item.lineRole === "markup") {
        const mkPercent = Number(item.markupPercent) || 0;
        const expectedDesc = `Markup(${mkPercent}%)`;
        const expectedQty = 1;
        const expectedRateUsd = reimbursableUsd > 0 ? round(reimbursableUsd * (mkPercent / 100), 2) : null;
        const expectedRateNgn = reimbursableNgn > 0 ? round(reimbursableNgn * (mkPercent / 100), 2) : null;
        const expectedUsd = expectedRateUsd === null ? null : round(expectedQty * expectedRateUsd, 2);
        const expectedNgn = expectedRateNgn === null ? null : round(expectedQty * expectedRateNgn, 2);

        if (
          item.description !== expectedDesc ||
          Number(item.quantity) !== expectedQty ||
          item.rateUsd !== expectedRateUsd ||
          item.rateNgn !== expectedRateNgn ||
          item.amountUsd !== expectedUsd ||
          item.amountNgn !== expectedNgn
        ) {
          hasChanges = true;
          return {
            ...item,
            description: expectedDesc,
            quantity: expectedQty,
            rateUsd: expectedRateUsd,
            rateNgn: expectedRateNgn,
            amountUsd: expectedUsd,
            amountNgn: expectedNgn,
          };
        }
      } else {
        const qty = Number(item.quantity) || 0;
        const rateUsd = item.rateUsd === null || item.rateUsd === undefined || item.rateUsd === "" ? null : Number(item.rateUsd);
        const rateNgn = item.rateNgn === null || item.rateNgn === undefined || item.rateNgn === "" ? null : Number(item.rateNgn);
        const calcUsd = rateUsd === null || !Number.isFinite(rateUsd) ? null : round(qty * rateUsd, 2);
        const calcNgn = rateNgn === null || !Number.isFinite(rateNgn) ? null : round(qty * rateNgn, 2);

        if (item.amountUsd !== calcUsd || item.amountNgn !== calcNgn) {
          hasChanges = true;
          return { ...item, amountUsd: calcUsd, amountNgn: calcNgn };
        }
      }
      return item;
    });

    if (hasChanges) {
      setLineItems(updated);
    }
  }, [lineItems, isRigRate]);

  const existingDocCount = wcc?.documents?.length || 0;
  const remainingDocSlots = Math.max(0, MAX_WCC_DOCUMENTS - existingDocCount - files.length);

  const addFiles = (selected: File[]) => {
    const { ok: incoming, rejected } = splitAllowed(selected);
    if (rejected.length) toast({ title: NOT_ALLOWED_MESSAGE, description: rejected.join(", "), variant: "destructive" });
    setFiles((prev) => {
      const allowed = MAX_WCC_DOCUMENTS - existingDocCount;
      const combined = [...prev, ...incoming];
      if (combined.length > allowed) {
        toast({
          title: "Too many documents",
          description: `This WCC can have at most ${MAX_WCC_DOCUMENTS} documents total (${existingDocCount} already attached).`,
          variant: "destructive",
        });
        return combined.slice(0, Math.max(0, allowed));
      }
      return combined;
    });
  };

  const applyCateringAnalysis = ({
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

  // Mirrors applyCateringAnalysis. Writes into the same rateInputs state the
  // manual per-rate inputs use, so the existing recompute effect above
  // (rateInputs -> computeRigRateLine -> setLineItems) does the rest.
  const applyRigRateAnalysis = ({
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

  const updateLine = (index: number, field: string, value: string | null) => {
    setLineItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;

        // Match WccForm behavior when a normal line is changed to Markup.
        // Markup is represented as one unit whose rate is the calculated markup value.
        if (field === "lineRole" && value === "markup") {
          return {
            ...item,
            lineRole: "markup",
            quantity: 1,
            markupPercent: item.markupPercent ?? "",
          };
        }

        return { ...item, [field]: value };
      })
    );
  };

  const addLine = () => {
    setLineItems((prev) => [...prev, isRigRate ? emptyRigRateLine() : emptyNormalLine()]);
  };

  const removeLine = (index: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== index));
  };

  const { totalUsd, totalNgn } = computeTotals(lineItems);
  const client = clients.find((c) => c.id === clientId);

  const previewData = {
    ...header,
    clientId,
    wccType: wcc?.wccType,
    wccNumber: wcc?.wccNumber,
    lineItems,
    clientCode: client?.code || "",
    clientName: client?.name || "",
    totalUsd,
    totalNgn,
  };

  
  const handleDelete = async () => {
    try {
      await deleteWcc.mutateAsync({id});
      toast({ title: "WCC deleted successfully" });
      setLocation("/");
    } catch (err: any) {
      toast({ title: "Failed to delete WCC", description: err.message, variant: "destructive" });
    }
  };

  const handleDownloadPreviewPdf = async () => {
    setIsDownloadingPreviewPdf(true);
    try {
      const client = clients.find((c) => c.id === clientId);
      if (!client) {
        toast({ title: "Client details not found", variant: "destructive" });
        return;
      }
      const blob = await generateWccPdfBlob(previewData, client, user?.signature );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;

      a.download = wccFileName({ ...header, lineItems });
      
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast({ title: "Failed to generate PDF", variant: "destructive" });
    } finally {
      setIsDownloadingPreviewPdf(false);
    }
  };

  const handlePreview = () => {
    if (isRigRate) {
      const hasConflict = lineItems.some(
        (item) => Number(item.hoursWorked) > 0 && Number(item.billableDays) > 0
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
    setStep(2);
  };

  const handleSave = async () => {
    if (!clientId) {
      toast({ title: "WCC client is missing", variant: "destructive" });
      return;
    }

    if (isRigRate) {
      const hasConflict = lineItems.some(
        (item) => Number(item.hoursWorked) > 0 && Number(item.billableDays) > 0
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

    const validLines = lineItems.filter((l) => l.description && l.description.trim());
    if (validLines.length === 0) {
      toast({ title: "At least one line item with a description is required", variant: "destructive" });
      return;
    }
    
    try {
      await updateWcc.mutateAsync({
        id,
        data: { ...header, clientId, wccType: wcc?.wccType || 'NORMAL', lineItems: stripInternalFields(validLines), totalUsd: typeof totalUsd === "number" ? totalUsd : null, totalNgn: typeof totalNgn === "number" ? totalNgn : null, locationId: wccLocationId, ...wccCurrencyPayload(currencyValue), refreshRate: useCurrentRate } as any,
      });
      
      if (files.length > 0) {
        for (const file of files) {
          const shortUuid = Math.random().toString(36).substring(2, 10);
          const extension = file.name.split('.').pop();
          
          // 2. Define the new custom name
          const customFileName = wcc?.id 
            ? `WCC-${wcc.id}-${shortUuid}.${extension}` 
            : file.name;
          // customFetch already throws on !res.ok and returns the parsed
          // JSON body directly (not a Response) — so this is the request
          // payload, not something with .ok/.json() on it.
          const { uploadURL, objectPath } = await customFetch(apiUrl("/api/storage/uploads/request-url"), {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: customFileName, size: file.size, contentType: file.type }),
          }) as { uploadURL: string; objectPath: string };

          const uploadRes = await fetch(uploadURL, {
            method: "PUT",
            headers: { "Content-Type": file.type, "x-ms-blob-type": "BlockBlob" },
            body: file,
          });

          if (uploadRes.ok) {
            await addDocument.mutateAsync({
              id,
              data: { objectPath, filename: file.name, contentType: file.type },
            });
          }
        }
      }
      
      toast({ title: "WCC updated successfully" });
      setLocation(`/wcc/${id}`);
    } catch (err) {
      toast({ title: "Failed to save WCC", description: "Please try again.", variant: "destructive" });
    }
  };

  if (isLoading || !wcc) {
  return <div className="p-6">Loading...</div>;
}

const stepMeta = [
  { n: 1, title: "Details", description: "Client, WCC and job information" },
  { n: 2, title: "Line Items", description: "Charges, rates and calculations" },
  { n: 3, title: "Documents", description: "Supporting documents" },
  { n: 4, title: "Review", description: "Review and save" },
];

const goNext = () =>
  setStep((prev) => Math.min(4, prev + 1) as 1 | 2 | 3 | 4);

const goBack = () =>
  setStep((prev) => Math.max(1, prev - 1) as 1 | 2 | 3 | 4);

  const validateAndNext = () => {
  if (step === 2 && !wccLocationId) {
    toast({ title: "Location required", description: "Pick the location this WCC is for.", variant: "destructive" });
    return;
  }
  if (step === 2 && currencyValue.valueCurrency !== "BOTH" && currencyValue.splitEnabled && ((Number(currencyValue.splitPercent) || 0) <= 0 || (Number(currencyValue.splitPercent) || 0) >= 100)) {
    toast({ title: "Check the split", description: "The split must be more than 0% and less than 100%.", variant: "destructive" });
    return;
  }
  if (step === 2 && isRigRate) {
    const hasConflict = lineItems.some(
      (item) =>
        Number(item.hoursWorked) > 0 &&
        Number(item.billableDays) > 0
    );

    if (hasConflict) {
      toast({
        title: "Validation Error",
        description:
          "Hours Worked and Billable Days cannot be submitted at the same time for a Rig Rate.",
        variant: "destructive",
      });
      return;
    }
  }

  if (
    step === 2 &&
    !lineItems.some(
      (l) => l.description && String(l.description).trim()
    )
  ) {
    toast({
      title: "Line items required",
      description:
        "At least one line item with a description is required.",
      variant: "destructive",
    });
    return;
  }

  goNext();
};
  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-24">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3"><Link href={`/wcc/${id}`}><Button aria-label="Back" variant="outline" size="icon"><ArrowLeft className="h-4 w-4"/></Button></Link><div><h1 className="text-2xl font-bold tracking-tight">Edit {wccLabel(wcc as any)}</h1><p className="text-sm text-muted-foreground">{client?.name} · {isRigRate ? "Rig rate" : isCatering ? "Catering" : "Normal"} WCC</p></div></div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" disabled={deleteWcc.isPending} className="gap-2"><Trash2 className="h-4 w-4"/>Delete</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this WCC?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete {wccLabel(wcc as any)}. This action cannot be undone.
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

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stepMeta.map((item) => <button key={item.n} type="button" onClick={() => item.n < step ? setStep(item.n as any) : undefined} className={`text-left rounded-lg border p-3 transition ${step===item.n?"border-primary bg-primary/5":item.n<step?"hover:bg-muted":"opacity-60"}`}><div className="flex items-center gap-2"><span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${step>=item.n?"bg-primary text-primary-foreground":"bg-muted"}`}>{item.n}</span><span className="font-medium text-sm">{item.title}</span></div><p className="mt-1 hidden sm:block text-xs text-muted-foreground">{item.description}</p></button>)}
      </div>

      {step === 1 && <div className="space-y-6"><Card><CardHeader><CardTitle>WCC Details</CardTitle></CardHeader><CardContent className="space-y-6"><div className="grid grid-cols-1 md:grid-cols-2 gap-5"><div className="space-y-2"><label className="text-sm font-medium">Client</label><Select value={clientId?String(clientId):""} onValueChange={handleClientChange}><SelectTrigger><SelectValue placeholder="Select Client"/></SelectTrigger><SelectContent>{clients.filter(c=>c.usesWcc).map(c=><SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><label className="text-sm font-medium">WCC Type</label><Input value={isRigRate?"Rig Rate":isCatering?"Catering":"Normal"} readOnly/></div><div className="space-y-2"><label className="text-sm font-medium">Vendor Number</label><Input value={header.vendorNumber} onChange={e=>setHeader({...header,vendorNumber:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Vendor Name</label><Input value={header.vendorName} onChange={e=>setHeader({...header,vendorName:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Uniterm Agreement No.</label><Input value={header.agreementNo} onChange={e=>setHeader({...header,agreementNo:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">PO Number</label><Input value={header.poNumber} onChange={e=>setHeader({...header,poNumber:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Well Name</label><Input value={header.wellName} onChange={e=>setHeader({...header,wellName:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Network / Act. / Act. El.</label><Input value={header.networkAct} onChange={e=>setHeader({...header,networkAct:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Service Entry #</label><Input value={header.serviceEntryNumber} onChange={e=>setHeader({...header,serviceEntryNumber:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Prepared By — Name</label><Input value={header.preparedByName} onChange={e=>setHeader({...header,preparedByName:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Prepared By — Title / REF Indicator</label><Input value={header.preparedByTitle} onChange={e=>setHeader({...header,preparedByTitle:e.target.value})}/></div></div><div className="space-y-2"><label className="text-sm font-medium">Job Description</label><Textarea rows={4} value={header.jobDescription} onChange={e=>setHeader({...header,jobDescription:e.target.value})}/></div><div className="space-y-2"><label className="text-sm font-medium">Remarks</label><Textarea rows={3} value={header.remarks} onChange={e=>setHeader({...header,remarks:e.target.value})}/></div></CardContent></Card><div className="flex justify-end"><Button type="button" onClick={goNext}>Continue to Line Items</Button></div></div>}

      {step === 2 && <div className="space-y-6">{isCatering && client?.usesCateringBreakdown && <CateringAnalysisCalculator locationLabel={header.wellName} onApply={applyCateringAnalysis}/>}{isRigRate && client?.usesRigRateBreakdown && <RigRateAnalysisCalculator locationLabel={locationDetail?.name} wellName={header.wellName} companySharePercent={Number(locationDetail?.companySharePercent||0)} rates={activeRates} onApply={applyRigRateAnalysis}/>}<Card><CardHeader className="flex flex-row items-center justify-between space-y-0"><div><CardTitle>{isNormal ? "Line Items" : isRigRate ? "Rig Rate" : "Catering"}</CardTitle><p className="text-sm text-muted-foreground">{isNormal?"Enter charges and assign each line a role.":"Review or adjust the operational lines."}</p></div><Button variant="outline" size="sm" onClick={addLine}><Plus className="h-4 w-4 mr-2"/>Add line</Button></CardHeader><CardContent className="space-y-4">{lineItems.map((item,index)=>{const role=item.lineRole;return <div key={index} className="rounded-xl border p-4 space-y-4"><div className="flex items-center justify-between"><div><p className="font-semibold">Line {index+1}</p><p className="text-xs text-muted-foreground">{role==="markup"?"Markup line":role==="reimbursable"?"Reimbursable line":"General line"}</p></div><Button aria-label="Delete" variant="ghost" size="icon" className="text-destructive" onClick={()=>removeLine(index)} disabled={lineItems.length===1}><Trash2 className="h-4 w-4"/></Button></div><div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4"><div className="space-y-2"><label className="text-sm font-medium">Agreement Item #</label><Input value={item.agreementServiceItemNumber||""} onChange={e=>updateLine(index,"agreementServiceItemNumber",e.target.value)}/></div><div className="space-y-2 lg:col-span-2"><label className="text-sm font-medium">Description</label><Input value={item.description||""} readOnly={role==="markup"} onChange={e=>updateLine(index,"description",e.target.value)}/></div>{isNormal&&<div className="space-y-2"><label className="text-sm font-medium">Role</label><Select value={role||"none"} onValueChange={v=>updateLine(index,"lineRole",v==="none"?null:v)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="none">—</SelectItem><SelectItem value="reimbursable">Reimbursable</SelectItem><SelectItem value="markup">Markup</SelectItem></SelectContent></Select></div>}{isNormal&&role==="markup"&&<div className="space-y-2"><label className="text-sm font-medium">Markup %</label><Input type="number" step="0.01" value={item.markupPercent??""} onChange={e=>updateLine(index,"markupPercent",e.target.value)}/></div>}{!isRigRate?<div className="space-y-2"><label className="text-sm font-medium">QTY</label><Input type="number" step="0.0001" value={item.quantity??""} readOnly={role==="markup"} onChange={e=>updateLine(index,"quantity",e.target.value)}/></div>:<><div className="space-y-2"><label className="text-sm font-medium">Hours Worked</label><Input type="number" step="0.01" value={item.hoursWorked??""} disabled={!!item.billableDays} onChange={e=>updateLine(index,"hoursWorked",e.target.value)}/></div><div className="space-y-2"><label className="text-sm font-medium">Billable Days</label><Input type="number" step="0.01" value={item.billableDays??""} disabled={!!item.hoursWorked} onChange={e=>updateLine(index,"billableDays",e.target.value)}/></div><div className="space-y-2"><label className="text-sm font-medium">Split %</label><Input type="number" step="0.01" value={item.splitPercent??""} onChange={e=>updateLine(index,"splitPercent",e.target.value)}/></div><div className="space-y-2"><label className="text-sm font-medium">Effective QTY</label><Input value={item.effectiveQty??""} readOnly/></div></>}
<div className="space-y-2"><label className="text-sm font-medium">Rate US$</label><Input type="number" step="0.01" value={item.rateUsd??""} readOnly={role==="markup"} onChange={e=>updateLine(index,"rateUsd",e.target.value)}/></div><div className="space-y-2"><label className="text-sm font-medium">Rate NGN</label><Input type="number" step="0.01" value={item.rateNgn??""} readOnly={role==="markup"} onChange={e=>updateLine(index,"rateNgn",e.target.value)}/></div><div className="space-y-2"><label className="text-sm font-medium">Amount US$</label><Input value={item.amountUsd??""} readOnly/></div><div className="space-y-2"><label className="text-sm font-medium">Amount NGN</label><Input value={item.amountNgn??""} readOnly/></div>{isNormal&&<><div className="space-y-2"><label className="text-sm font-medium">PO Number</label><Input value={item.poNumber||""} onChange={e=>updateLine(index,"poNumber",e.target.value)}/></div><div className="space-y-2"><label className="text-sm font-medium">Service Entry #</label><Input value={item.serviceEntryNumber||""} onChange={e=>updateLine(index,"serviceEntryNumber",e.target.value)}/></div></>}</div></div>})}<div className="flex justify-end gap-8 border-t pt-4 font-semibold"><div>Total US$: {typeof totalUsd === "number" ? totalUsd.toLocaleString(undefined,{minimumFractionDigits:2}) : "—"}</div><div>Total NGN: {typeof totalNgn === "number" ? totalNgn.toLocaleString(undefined,{minimumFractionDigits:2}) : "—"}</div></div></CardContent></Card><WccCurrencyFields locations={locations} locationId={wccLocationId} onLocationChange={setWccLocationId} showLocationPicker value={currencyValue} onChange={setCurrencyValue} totalUsd={typeof totalUsd === "number" ? totalUsd : 0} totalNgn={typeof totalNgn === "number" ? totalNgn : 0} savedRate={(wcc as any)?.fxRate != null ? Number((wcc as any).fxRate) : null} savedRateDate={(wcc as any)?.fxRateDate ?? null} useCurrentRate={useCurrentRate} onUseCurrentRate={setUseCurrentRate}/><div className="flex justify-between"><Button variant="outline" onClick={goBack}><ChevronLeft className="mr-2 h-4 w-4"/>Back</Button><Button onClick={validateAndNext}>Continue to Documents</Button></div></div>}

      {step === 3 && <div className="space-y-6"><Card><CardHeader><CardTitle>Supporting Documents</CardTitle><p className="text-sm text-muted-foreground">{existingDocCount+files.length}/{MAX_WCC_DOCUMENTS} total attached · {remainingDocSlots} slots remaining.</p></CardHeader><CardContent className="space-y-4"><Input type="file" multiple accept={UPLOAD_ACCEPT} disabled={remainingDocSlots===0} onChange={e=>{if(!e.target.files)return;addFiles(Array.from(e.target.files));e.target.value=""}} className="cursor-pointer"/><p className="text-sm text-muted-foreground">New files upload when you save. Existing documents remain attached to this WCC.</p>{files.length>0&&<ul className="grid grid-cols-1 md:grid-cols-2 gap-2">{files.map((f,i)=><li key={i} className="flex items-center justify-between rounded-lg bg-muted p-3 text-sm"><span className="truncate">{f.name}</span><Button aria-label="Close" variant="ghost" size="icon" className="text-destructive" onClick={()=>setFiles(files.filter((_,idx)=>idx!==i))}><X className="h-4 w-4"/></Button></li>)}</ul>}</CardContent></Card><div className="flex justify-between"><Button variant="outline" onClick={goBack}><ChevronLeft className="mr-2 h-4 w-4"/>Back</Button><Button onClick={goNext}>Continue to Review</Button></div></div>}

      {step === 4 && <div className="space-y-6"><PdfPreview title="WCC preview" deps={[JSON.stringify(previewData), user?.signature, clientId]} render={async () => { const c = clients.find((x) => x.id === clientId); if (!c) throw new Error("Pick the client first"); return generateWccPdfBlob(previewData, c, user?.signature); }} /><div className="flex flex-wrap justify-between gap-3"><Button variant="outline" onClick={goBack}><ChevronLeft className="mr-2 h-4 w-4"/>Back</Button><div className="flex flex-wrap gap-3"><Button variant="outline" onClick={handleDownloadPreviewPdf} disabled={isDownloadingPreviewPdf}>{isDownloadingPreviewPdf?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Download className="mr-2 h-4 w-4"/>}Download PDF</Button><Button onClick={handleSave} disabled={updateWcc.isPending}>{updateWcc.isPending?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Save className="mr-2 h-4 w-4"/>}{updateWcc.isPending?"Saving...":"Save Changes"}</Button></div></div></div>}
    </div>
  );
}