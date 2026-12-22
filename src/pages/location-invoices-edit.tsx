import { apiUrl, getLocationInvoice } from "@/api-client";
import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { fetchDocBytes } from "@/lib/package-download";
import { useState, useEffect, useRef, useMemo } from "react";
import { useLocation, useParams } from "wouter";
import { format } from "date-fns";
import {
  useListClients,
  useListLocations,
  useGetLocation,
  useUpdateLocationInvoice,
  useGetLocationInvoice,
  useListLocationInvoiceDocuments,
  useDeleteLocationInvoiceDocument,
  getGetLocationQueryKey,
  getGetLocationInvoiceQueryKey,
  getListLocationInvoiceDocumentsQueryKey,
  useAddLocationInvoiceDocument,
  customFetch,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { preparedByPayload } from "@/lib/prepared-by";
import { PreparedBySelect } from "@/components/prepared-by-select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Paperclip, Save, Loader2, ArrowLeft, Trash2, FileText, RefreshCw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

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

const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: "Extra breakfast",
  EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
  FULL_ACCOMMODATION: "Full accommodation",
  ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
};

interface ExtendedInvoice {
  id: number;
  clientId: number;
  locationId: number;
  kind: "RIG_RATE" | "CATERING";
  period: string | null;
  invoiceDate: string | null;
  invoiceNumber: string | null;
  seNumber?: string | null;
  poNumber?: string | null;
  preparedBy?: string | null;
  splitPercent: number;
  splitAmount: number;
  currency: string;
  bankAccountSnapshot?: { bankName?: string };
  rateLines?: Array<{ rateName: string; hoursWorked: number; billableDays: number }>;
  cateringLines?: Array<{ category: string; quantity: number }>;
}

interface RecalculatedAmount {
  splitPercent: number;
  splitAmount: number;
  currency: string;
  bankName: string;
}

interface ExistingDocument {
  id: number;
  locationInvoiceId: number;
  filename: string;
  contentType: string;
  objectPath: string;
  sortOrder: number;
  createdAt: string;
}

interface PreviewResponse {
  splits: Array<{
    currency: string;
    percent: number;
    splitAmount: number;
    bankName: string;
  }>;
  warnings: string[];
}

export default function LocationInvoiceEditPage() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const progress = useProgressModal();
  const savedRef = useRef(false);
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const editId = Number(params.id);

  const { data: clientsResponse } = useListClients();
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];

  const { data: baseExistingInvoice, isLoading: isLoadingInvoice } = useGetLocationInvoice(editId || 0, {
    query: {
      enabled: !!editId,
      queryKey: getGetLocationInvoiceQueryKey(editId || 0),
    },
  });
  const existingInvoice = baseExistingInvoice as unknown as ExtendedInvoice;

  const { data: documentsResponse, refetch: refetchDocuments } = useListLocationInvoiceDocuments(editId || 0, {
    query: {
      enabled: !!editId,
      queryKey: getListLocationInvoiceDocumentsQueryKey(editId || 0),
    },
  });

  const [clientId, setClientId] = useState<number | undefined>(undefined);
  const [locationId, setLocationId] = useState<number | undefined>(undefined);

  const { data: locationsResponse } = useListLocations(clientId ? { clientId } : undefined, {
    query: {
      enabled: !!clientId,
      queryKey: ["locations", clientId],
    },
  });
  const locations = Array.isArray(locationsResponse) ? locationsResponse.filter((l) => l.active) : [];

  const { data: location } = useGetLocation(locationId ?? 0, {
    query: { enabled: !!locationId, queryKey: getGetLocationQueryKey(locationId ?? 0) },
  });

  const [uiMonth, setUiMonth] = useState(format(new Date(), "MM"));
  const [uiYear, setUiYear] = useState(format(new Date(), "yyyy"));
  const [kind, setKind] = useState<"RIG_RATE" | "CATERING">("RIG_RATE");
  const [period, setPeriod] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [seNumber, setSeNumber] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [preparedBy, setPreparedBy] = useState("");
  const [rateInputs, setRateInputs] = useState<Record<number, { hoursWorked: string; billableDays: string }>>({});
  const [qtyByCategory, setQtyByCategory] = useState<Record<string, string>>({});

  const [existingDocuments, setExistingDocuments] = useState<ExistingDocument[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [recalculated, setRecalculated] = useState<RecalculatedAmount | null>(null);

  const updateMutation = useUpdateLocationInvoice();
  const addDocument = useAddLocationInvoiceDocument();
  const deleteDocument = useDeleteLocationInvoiceDocument();

  const selectedClient = clients.find((c) => c.id === clientId);

  const activeRates = useMemo(() => {
    return location ? location.rates.filter((r) => r.active) : [];
  }, [location]);

  const sortedCateringPrices = useMemo(() => {
    return location ? location.cateringPrices : [];
  }, [location]);

  const loadedInvoiceIdRef = useRef<number | null>(null);
  const loadedRatesInvoiceIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (uiMonth && uiYear && uiYear.length === 4) {
      const monthObj = MONTHS.find((m) => m.value === uiMonth);
      if (monthObj) {
        setPeriod(`${monthObj.label.toUpperCase()} ${uiYear}`);
      }
    }
  }, [uiMonth, uiYear]);

  useEffect(() => {
    if (!existingInvoice || loadedInvoiceIdRef.current === editId) return;
    loadedInvoiceIdRef.current = editId;

    setClientId(existingInvoice.clientId);
    setLocationId(existingInvoice.locationId);
    setKind(existingInvoice.kind);

    const recordPeriod = existingInvoice.period || "";
    setPeriod(recordPeriod);
    const parts = recordPeriod.trim().split(/\s+/);
    if (parts.length >= 2) {
      const monthObj = MONTHS.find((m) => m.label.toUpperCase() === parts[0].toUpperCase());
      if (monthObj) setUiMonth(monthObj.value);
      if (/^\d{4}$/.test(parts[1])) setUiYear(parts[1]);
    }

    const recordDate = existingInvoice.invoiceDate;
    setInvoiceDate(recordDate ? format(new Date(recordDate), "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd"));
    setInvoiceNumber(existingInvoice.invoiceNumber || "");
    setSeNumber(existingInvoice.seNumber || "");
    setPoNumber(existingInvoice.poNumber || "");
    setPaymentTermsDays((existingInvoice as any).paymentTermsDays != null ? String((existingInvoice as any).paymentTermsDays) : "");
    setPreparedBy(existingInvoice.preparedBy || "");

    const qtyMap: Record<string, string> = {};
    (existingInvoice.cateringLines || []).forEach((c) => {
      qtyMap[c.category] = c.quantity != null && c.quantity !== 0 ? String(c.quantity) : "";
    });
    setQtyByCategory(qtyMap);

    setRecalculated({
      splitPercent: existingInvoice.splitPercent,
      splitAmount: existingInvoice.splitAmount,
      currency: existingInvoice.currency,
      bankName: existingInvoice.bankAccountSnapshot?.bankName || "Unknown",
    });
  }, [existingInvoice, editId]);

  useEffect(() => {
    if (!existingInvoice || !location || loadedRatesInvoiceIdRef.current === editId) return;

    const rateInputMap: Record<number, { hoursWorked: string; billableDays: string }> = {};
    (existingInvoice.rateLines || []).forEach((r) => {
      const matchedRate = location.rates.find((lr) => lr.name === r.rateName);
      if (matchedRate) {
        rateInputMap[matchedRate.id] = {
          hoursWorked: r.hoursWorked != null && r.hoursWorked !== 0 ? String(r.hoursWorked) : "",
          billableDays: (r.hoursWorked == null || r.hoursWorked === 0) && r.billableDays != null && r.billableDays !== 0 ? String(r.billableDays) : "",
        };
      }
    });
    setRateInputs(rateInputMap);
    loadedRatesInvoiceIdRef.current = editId;
  }, [existingInvoice, location, editId]);

  useEffect(() => {
    const docs = Array.isArray(documentsResponse) ? documentsResponse : (documentsResponse as any)?.data;
    if (docs) setExistingDocuments(docs);
  }, [documentsResponse]);

  const buildRateAndCateringPayload = () => {
    let rateHours = undefined;
    let cateringQuantities = undefined;

    if (kind === "RIG_RATE") {
      rateHours = activeRates.reduce((acc, r) => {
        const entry = rateInputs[r.id] || { hoursWorked: "", billableDays: "" };
        const billableDays = parseFloat(entry.billableDays || "");
        const hoursWorked = parseFloat(entry.hoursWorked || "");

        if (!isNaN(billableDays) && billableDays !== 0) {
          acc.push({ rateId: r.id, billableDays });
        } else if (!isNaN(hoursWorked) && hoursWorked !== 0) {
          acc.push({ rateId: r.id, hoursWorked });
        }
        return acc;
      }, [] as Array<{ rateId: number; hoursWorked?: number; billableDays?: number }>);
    } else {
      cateringQuantities = sortedCateringPrices.reduce((acc, c) => {
        const quantity = parseInt(qtyByCategory[c.category] || "0", 10);
        if (!isNaN(quantity) && quantity > 0) {
          acc.push({ category: c.category, quantity });
        }
        return acc;
      }, [] as Array<{ category: string; quantity: number }>);
    }

    return { rateHours, cateringQuantities };
  };

  const handleRecalculate = async () => {
    if (!locationId || !period) {
      toast({ title: "Please fill in all required fields", variant: "destructive" });
      return;
    }

    setIsRecalculating(true);
    try {
      const { rateHours, cateringQuantities } = buildRateAndCateringPayload();

      const data = await customFetch<PreviewResponse>(apiUrl("/api/location-invoices/preview"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          locationId, 
          kind: existingInvoice?.kind, 
          rateHours, 
          cateringQuantities, 
          period, 
          invoiceDate 
        }),
      });

      if (data.warnings?.length > 0) {
        toast({ title: "Warning", description: data.warnings[0], variant: "destructive" });
      }

      const currentCurrency = existingInvoice?.currency;
      const match = (data.splits || []).find((s) => s.currency === currentCurrency) || data.splits?.[0];

      if (!match) {
        toast({ title: "No matching split found for the entered hours/quantities", variant: "destructive" });
        return;
      }

      setRecalculated({
        splitPercent: match.percent,
        splitAmount: match.splitAmount,
        currency: match.currency,
        bankName: match.bankName,
      });
      toast({ title: "Amount recalculated", description: "Review the new figures below, then save your changes." });
    } catch (err: any) {
      toast({ title: "Failed to recalculate amount", description: err.message, variant: "destructive" });
    } finally {
      setIsRecalculating(false);
    }
  };

  const [docPendingDelete, setDocPendingDelete] = useState<{ id: number; filename: string } | null>(null);

  const handleDeleteDocument = async (docId: number) => {
    if (!editId) return;
    try {
      await deleteDocument.mutateAsync({ locationInvoiceId: editId, documentId: docId });
      queryClient.invalidateQueries({ queryKey: getListLocationInvoiceDocumentsQueryKey(editId) });
      refetchDocuments();
      toast({ title: "Document removed" });
    } catch (err: any) {
      toast({ title: "Failed to remove document", description: err?.message, variant: "destructive" });
    } finally {
      setDocPendingDelete(null);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = ""; 
    if (picked.length === 0 || !editId) return;

    setIsUploading(true);
    try {
      const { uploaded, failed } = await uploadFilesConcurrently(picked);
      await attachDocuments([editId], uploaded.map(toDocInput), (invId, data) =>
        addDocument.mutateAsync({ id: invId, data })
      );
      queryClient.invalidateQueries({ queryKey: getListLocationInvoiceDocumentsQueryKey(editId) });
      refetchDocuments();
      
      if (failed.length) {
        toast({ title: `${failed.length} file(s) failed to upload`, description: failed.map((f) => f.file.name).join(", "), variant: "destructive" });
      }
      if (uploaded.length) {
        toast({ title: `${uploaded.length} document(s) uploaded` });
      }
    } catch (err) {
      console.error(err);
      toast({ title: "Upload failed", variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editId) return;

    if (!invoiceNumber.trim()) {
      toast({ title: "Invoice number is required", variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    savedRef.current = false;
    try {
      const { rateHours, cateringQuantities } = buildRateAndCateringPayload();

      const payload: any = {
        kind: existingInvoice?.kind,
        period: period.toUpperCase(),
        invoiceNumber,
        invoiceDate,
        seNumber: seNumber.trim() ? seNumber.trim() : undefined,
        poNumber: poNumber.trim() ? poNumber.trim() : undefined,
        ...preparedByPayload(preparedBy, existingInvoice?.preparedBy, true),
        paymentTermsDays: paymentTermsDays.trim() === "" ? null : Math.max(0, Math.round(Number(paymentTermsDays)) || 0),
        rateHours,
        cateringQuantities,
      };

      progress.start("Updating location invoice");
      progress.begin("details", "Saving your changes…");
      await updateMutation.mutateAsync({ id: editId, data: payload });
      savedRef.current = true;
      progress.complete("details", "Changes saved");

      progress.begin("check", "Confirming the saved invoice…");
      const saved = await getLocationInvoice(editId);
      if (!saved || saved.id !== editId || saved.invoiceNumber !== invoiceNumber) {
        progress.fail("The saved invoice does not match what you entered. Please open it and review.");
        return;
      }
      await queryClient.invalidateQueries({ queryKey: getGetLocationInvoiceQueryKey(editId) });
      progress.complete("check", "Saved invoice matches your changes");

      progress.finish("Opening the invoice…");
      toast({ title: "Location invoice updated successfully" });
      setTimeout(() => setLocation(`/location-invoices/${editId}`), 1200);
    } catch (err: any) {
      progress.fail(err?.message || "Failed to update location invoice");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingInvoice || !existingInvoice) {
    return (
      <div className="max-w-5xl mx-auto space-y-4 pb-20">
        <div className="h-8 w-56 bg-muted rounded animate-pulse" />
        <div className="h-40 w-full bg-muted rounded animate-pulse" />
        <div className="h-64 w-full bg-muted rounded animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20">
      <div className="flex items-center gap-4">
        <Button
          variant="outline"
          size="icon"
          onClick={() => setLocation(`/location-invoices/${editId}`)}
          disabled={isSubmitting}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">Edit Location Invoice</h1>
      </div>

      <form onSubmit={handleSubmitEdit} className="space-y-6 animate-in fade-in duration-300">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Location & Period</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 bg-muted/30 p-3 rounded-md border">
              <div>
                <Label className="text-xs text-muted-foreground">Invoice Month</Label>
                <Select value={uiMonth} onValueChange={setUiMonth}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs text-muted-foreground">Invoice Year</Label>
                <Input className="h-8 text-sm" value={uiYear} onChange={(e) => setUiYear(e.target.value)} maxLength={4} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label className="text-muted-foreground">Client</Label>
                <div className="h-9 flex items-center px-3 rounded-md border bg-muted/30 text-sm">
                  {selectedClient ? `${selectedClient.code} – ${selectedClient.name}` : "—"}
                </div>
              </div>

              <div>
                <Label className="text-muted-foreground">Location</Label>
                <div className="h-9 flex items-center px-3 rounded-md border bg-muted/30 text-sm">
                  {location?.name || "—"}
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground -mt-2">
              Client and location can't be changed after an invoice is created. Delete and recreate it if the wrong location was used.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Period</Label>
                <Input value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="e.g. JULY 2026" />
              </div>
              <div>
                <Label>Type</Label>
                <Select value={kind} onValueChange={(v) => setKind(v as "RIG_RATE" | "CATERING")}>
                  <SelectTrigger><SelectValue placeholder="Select Type" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="RIG_RATE">Rig Rate</SelectItem>
                    <SelectItem value="CATERING">Catering</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <Label>Invoice Number</Label>
                <Input
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="font-mono"
                  required
                />
              </div>
              <div>
                <Label>Invoice Date</Label>
                <Input
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>SE Number (Optional)</Label>
                <Input
                  value={seNumber}
                  onChange={(e) => setSeNumber(e.target.value)}
                  placeholder="Enter SE Number"
                />
              </div>
              <div>
                <Label>PO Number (Optional)</Label>
                <Input
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="Enter PO Number"
                />
              </div>
                <div>
                  <Label>Payment terms (days)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={paymentTermsDays}
                    onChange={(e) => setPaymentTermsDays(e.target.value)}
                    placeholder={(selectedClient as any)?.paymentTermsDays != null ? String((selectedClient as any).paymentTermsDays) : ""}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {(selectedClient as any)?.paymentTermsDays != null ? `Default: ${(selectedClient as any).paymentTermsDays} days. ` : ""}Leave empty to use the default.
                  </p>
                </div>
              <PreparedBySelect value={preparedBy} onChange={setPreparedBy} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Invoice Details ({kind === "RIG_RATE" ? "Rig Rates" : "Catering"})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {kind === "RIG_RATE" ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Rate Name</TableHead>
                    <TableHead>Company Share %</TableHead>
                    <TableHead>Hours Worked</TableHead>
                    <TableHead>Billable Days</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeRates.map((r) => {
                    const entry = rateInputs[r.id] || { hoursWorked: "", billableDays: "" };
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell>{location?.companySharePercent}%</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="0"
                            value={entry.hoursWorked}
                            disabled={!!entry.billableDays}
                            onChange={(e) =>
                              setRateInputs({
                                ...rateInputs,
                                [r.id]: { hoursWorked: e.target.value, billableDays: "" },
                              })
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="0"
                            value={entry.billableDays}
                            disabled={!!entry.hoursWorked}
                            onChange={(e) =>
                              setRateInputs({
                                ...rateInputs,
                                [r.id]: { hoursWorked: "", billableDays: e.target.value },
                              })
                            }
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead>Quantity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedCateringPrices.map((c) => (
                    <TableRow key={c.category}>
                      <TableCell className="font-medium">{CATERING_LABELS[c.category] || c.category}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          placeholder="0"
                          value={qtyByCategory[c.category] || ""}
                          onChange={(e) => setQtyByCategory({ ...qtyByCategory, [c.category]: e.target.value })}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

            {kind === "RIG_RATE" && (
              <p className="text-xs text-muted-foreground">
                Enter either Hours Worked or Billable Days per rate — not both. Filling one disables the other.
              </p>
            )}

            <div className="pt-4 border-t flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-muted-foreground">
                Changing the hours or quantities above won't update the payable amount until you recalculate.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={handleRecalculate} disabled={isRecalculating}>
                {isRecalculating ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Recalculate Amount
              </Button>
            </div>

            {recalculated && (
              <div className="p-4 border rounded-lg bg-muted/10 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Payable Amount</span>
                  {recalculated.splitPercent !== 100 && (
                    <span className="text-xs font-medium bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200">
                      {recalculated.splitPercent}% Payment Split
                    </span>
                  )}
                  {recalculated.currency && (
                    <span className="text-xs font-medium bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full border border-blue-200">
                      {recalculated.currency} Pricing
                    </span>
                  )}
                </div>
                <div className="text-sm border-t pt-2 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground text-xs">Payable Amount:</span>
                    <span className="font-semibold">
                      {recalculated.currency === "USD" ? "$" : "₦"}
                      {recalculated.splitAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground text-xs">Destination:</span>
                    <span className="font-medium text-xs truncate ml-2" title={recalculated.bankName}>
                      {recalculated.bankName}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Documents</CardTitle>
            <CardDescription>Manage the files attached to this invoice.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {existingDocuments.length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-foreground">Attached ({existingDocuments.length}):</p>
                <ul className="space-y-1">
                  {existingDocuments.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center justify-between bg-muted/50 px-2.5 py-1.5 rounded text-xs border"
                    >
                      <span className="flex items-center gap-1.5 truncate max-w-70 text-muted-foreground">
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        {doc.objectPath ? (
                          <button
                            type="button"
                            className="truncate text-left hover:underline"
                            onClick={async () => {
                              // objectPath is a storage key, not a web address: fetch it, then open
                              try {
                                const bytes = await fetchDocBytes(doc as any);
                                const url = URL.createObjectURL(new Blob([bytes], { type: doc.contentType || "application/pdf" }));
                                window.open(url, "_blank", "noopener");
                                setTimeout(() => URL.revokeObjectURL(url), 60_000);
                              } catch {
                                toast({ title: "Could not open this file", variant: "destructive" });
                              }
                            }}
                          >
                            {doc.filename}
                          </button>
                        ) : (
                          <span className="truncate">{doc.filename}</span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDocPendingDelete({ id: doc.id, filename: doc.filename })}
                        className="text-destructive hover:text-destructive/80 p-0.5 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="text-center py-6 text-muted-foreground border-2 border-dashed rounded-lg bg-muted/20">
                <p className="text-sm">No supporting documents yet.</p>
                <p className="text-xs mt-1">Upload files to include them in the invoice package.</p>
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
                type="button"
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
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation(`/location-invoices/${editId}`)}
            disabled={isSubmitting || isUploading}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || isUploading}>
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {isSubmitting ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>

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
              onClick={() => docPendingDelete && handleDeleteDocument(docPendingDelete.id)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <InvoiceProgressDialog
        state={progress.state}
        onClose={() => {
          progress.close();
          if (savedRef.current && editId) setLocation(`/location-invoices/${editId}`);
        }}
        closeLabel={savedRef.current ? "Open invoice" : "Close"}
      />
    </div>
  );
}