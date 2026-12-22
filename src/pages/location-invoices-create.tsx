import { errorDialog } from "@/components/feedback";
import { apiUrl, getLocationInvoice } from "@/api-client";
import { UPLOAD_ACCEPT, splitAllowed, NOT_ALLOWED_MESSAGE, isAllowedFile } from "@/lib/allowed-files";
import { useState, useEffect, useRef } from "react";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { allocateInvoiceNumbers, buildInvoicePrefix } from "@/lib/invoice-utils";
import { useLocation } from "wouter";
import { format } from "date-fns";
import {
  useListClients,
  useListLocations,
  useGetLocation,
  useCreateLocationInvoice,
  useListLocationInvoices,
  getListLocationsQueryKey,
  getGetLocationQueryKey,
  useAddLocationInvoiceDocument,
  useListInvoices,
  LocationInvoicePreview,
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Paperclip, Save, Loader2, ArrowLeft, Eye, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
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

const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: "Extra breakfast",
  EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
  FULL_ACCOMMODATION: "Full accommodation",
  ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
};

interface PreviewState {
  id: number;
  invoiceNumber: string;
  bankAccountId: number;
  bankName: string;
  accountNumber: string;
  currency: string;
  percent: number;
  subTotal: number;
  splitAmount: number;
  vat: number;
  total: number;
  rateLines?: any[];
  cateringLines?: any[];
}

export default function LocationInvoiceCreatePage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const progress = useProgressModal();
  const createdIdsRef = useRef<number[]>([]);
  const failedFilesRef = useRef<File[]>([]);

  const [step, setStep] = useState<1 | 2>(1);
  const [previews, setPreviews] = useState<PreviewState[]>([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);

  const { data: clientsResponse } = useListClients();
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];

  const { data: mainInvoicesResponse } = useListInvoices();
  const mainInvoices = Array.isArray(mainInvoicesResponse) ? mainInvoicesResponse : (mainInvoicesResponse as any)?.data || [];

  const { data: locInvoicesResponse } = useListLocationInvoices();
  const locInvoices = Array.isArray(locInvoicesResponse) ? locInvoicesResponse : (locInvoicesResponse as any)?.data || [];

  const [clientId, setClientId] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!clientId && clients.length > 0) setClientId(clients[0].id);
  }, [clients, clientId]);

  const { data: locationsResponse } = useListLocations(clientId ? { clientId } : undefined, {
    query: { enabled: !!clientId, queryKey: getListLocationsQueryKey(clientId ? { clientId } : undefined) },
  });
  const locations = Array.isArray(locationsResponse) ? locationsResponse.filter((l) => l.active) : [];

  const [locationId, setLocationId] = useState<number | undefined>(undefined);
  useEffect(() => {
    setLocationId(locations[0]?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locations.map((l) => l.id).join(",")]);

  const { data: location } = useGetLocation(locationId ?? 0, {
    query: { enabled: !!locationId, queryKey: getGetLocationQueryKey(locationId ?? 0) },
  });

  // Form State
  const [uiMonth, setUiMonth] = useState(format(new Date(), "MM"));
  const [uiYear, setUiYear] = useState(format(new Date(), "yyyy"));
  const [kind, setKind] = useState<"RIG_RATE" | "CATERING">("RIG_RATE");
  const [period, setPeriod] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [seNumber, setSeNumber] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("");
  const [preparedBy, setPreparedBy] = useState("");
  const [rateInputs, setRateInputs] = useState<Record<number, { hoursWorked: string; billableDays: string }>>({});
  const [qtyByCategory, setQtyByCategory] = useState<Record<string, string>>({});

  const [files, setFiles] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const createMutation = useCreateLocationInvoice();
  const addDocument = useAddLocationInvoiceDocument();

  const selectedClient = clients.find((c) => c.id === clientId);
  const activeRates = location ? location.rates.filter((r) => r.active) : [];
  const sortedCateringPrices = location ? location.cateringPrices : [];

  useEffect(() => {
    if (uiMonth && uiYear && uiYear.length === 4) {
      const monthObj = MONTHS.find((m) => m.value === uiMonth);
      if (monthObj) {
        setPeriod(`${monthObj.label.toUpperCase()} ${uiYear}`);
      }
    }
  }, [uiMonth, uiYear]);

  const buildRateAndCateringPayload = () => {
    let rateHours = undefined;
    let cateringQuantities = undefined;

    if (kind === "RIG_RATE") {
      rateHours = activeRates
        .map((r) => {
          const entry = rateInputs[r.id] || { hoursWorked: "", billableDays: "" };
          const billableDays = parseFloat(entry.billableDays || "");
          const hoursWorked = parseFloat(entry.hoursWorked || "");
          if (!isNaN(billableDays) && billableDays != 0) {
            return { rateId: r.id, billableDays };
          }
          if (!isNaN(hoursWorked) && hoursWorked != 0) {
            return { rateId: r.id, hoursWorked };
          }
          return null;
        })
        .filter(
          (r): r is
            | { rateId: number; billableDays: number; hoursWorked?: undefined }
            | { rateId: number; hoursWorked: number; billableDays?: undefined } => r !== null,
        );
    } else {
      cateringQuantities = sortedCateringPrices
        .map((c) => ({ category: c.category, quantity: parseInt(qtyByCategory[c.category] || "0", 10) }))
        .filter((c) => !isNaN(c.quantity) && c.quantity != 0);
    }

    return { rateHours, cateringQuantities };
  };

  const handleGeneratePreviews = async () => {
    if (!locationId || !period) {
      toast({ title: "Please fill in all required fields", variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    setPreviewWarnings([]);
    try {
      const { rateHours, cateringQuantities } = buildRateAndCateringPayload();

      const data = await customFetch<LocationInvoicePreview>(apiUrl("/api/location-invoices/preview"), {
      credentials: "include",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId,
        kind,
        rateHours,
        cateringQuantities,
        period,
        invoiceDate
      })
    });

    if (data.warnings?.length > 0) {
       setPreviewWarnings(data.warnings);
       return;
    }
      const newPreviews: PreviewState[] = [];
      const existingNumbers = [...mainInvoices, ...locInvoices].map((i: any) => i.invoiceNumber);
      const numberFor = allocateInvoiceNumbers; // alias for readability below
      const prefixCounts = new Map<string, number>();

      for (const split of data.splits) {
        const prefix = buildInvoicePrefix(selectedClient?.code || "", `${uiYear}-${uiMonth}-01`);
        const taken = prefixCounts.get(prefix) ?? 0;
        prefixCounts.set(prefix, taken + 1);
        const invoiceNumber = numberFor(prefix, existingNumbers, taken + 1)[taken];

        newPreviews.push({
          id: newPreviews.length + 1,
          invoiceNumber,
          bankAccountId: split.bankAccountId,
          bankName: split.bankName,
          accountNumber: split.accountNumber,
          currency: split.currency,
          percent: split.percent,
          subTotal: split.subTotal,
          splitAmount: split.splitAmount,
          vat: split.vat,
          total: split.total,
          rateLines: split.rateLines,
          cateringLines: split.cateringLines,
        });
      }

      setPreviews(newPreviews);
      setStep(2);

    } catch (err: any) {
      toast({ title: "Error generating preview", description: err.message, variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const updatePreviewNumber = (index: number, newNumber: string) => {
    const updated = [...previews];
    updated[index].invoiceNumber = newNumber;
    setPreviews(updated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      progress.start("Creating location invoices");
      const { rateHours, cateringQuantities } = buildRateAndCateringPayload();
      const combinedInvoiceNumbers = previews.map(p => p.invoiceNumber).join(",");

      const payload: any = {
        locationId,
        kind,
        period: period.toUpperCase(),
        invoiceNumber: combinedInvoiceNumbers,
        invoiceDate,
        seNumber: seNumber.trim() ? seNumber.trim() : undefined,
        poNumber: poNumber.trim() ? poNumber.trim() : undefined,
        ...preparedByPayload(preparedBy),
        paymentTermsDays: paymentTermsDays.trim() === "" ? null : Math.max(0, Math.round(Number(paymentTermsDays)) || 0),
        rateHours,
        cateringQuantities,
      };

      progress.begin("details", `Creating ${previews.length} invoice(s)…`);
      const createdResult = await createMutation.mutateAsync({ data: payload });
      const createdInvoices = Array.isArray(createdResult) ? createdResult : [createdResult];
      const ids = createdInvoices.map((i: any) => i.id);
      createdIdsRef.current = ids;
      progress.complete("details", `${ids.length} invoice(s) saved`);

      let attachedCount = 0;
      if (files.length > 0 && ids.length > 0) {
        progress.begin("files", `Uploading ${files.length} file(s) in parallel…`);
        const { uploaded, failed } = await uploadFilesConcurrently(files, {
          onProgress: (p) => {
            progress.setFiles(p);
            progress.detail("files", `${p.filter((x) => x.status === "done").length} of ${p.length} uploaded`);
          },
        });
        // same file goes onto every invoice created from this request
        await attachDocuments(ids, uploaded.map(toDocInput), (id, data) => addDocument.mutateAsync({ id, data }));
        attachedCount = uploaded.length;
        if (failed.length) {
          failedFilesRef.current = failed.map((f) => f.file);
          progress.fail(
            `${failed.length} file(s) could not be uploaded (${failed.map((f) => f.file.name).join(", ")}). ` +
              `The invoices are saved — attach the files from the invoice's edit page.`,
          );
          return;
        }
        progress.complete("files", `${uploaded.length} file(s) attached to ${ids.length} invoice(s)`);
      } else {
        progress.skip("files", "No files to upload");
      }

      progress.begin("check", "Confirming the invoices were saved…");
      const fresh = await Promise.all(ids.map((id: number) => getLocationInvoice(id)));
      const missing = fresh.filter((f: any, i: number) => !f || f.id !== ids[i]).length;
      if (missing > 0) {
        progress.fail(`${missing} invoice(s) could not be confirmed. Please check the invoices list.`);
        return;
      }
      progress.complete("check", `${ids.length} invoice(s) confirmed${attachedCount ? ` with ${attachedCount} document(s)` : ""}`);

      progress.finish("Opening your invoice…");
      toast({ title: `${ids.length} Location Invoice(s) created successfully` });
      setTimeout(() => setLocation(ids.length > 0 ? `/location-invoices/${ids[0]}` : "/invoices"), 1200);
    } catch (err: any) {
      progress.fail(err?.message || "Failed to create location invoices");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20">
      <div className="flex items-center gap-4">
        {step === 2 && (
          <Button variant="outline" size="icon" onClick={() => { setStep(1); setPreviewWarnings([]); }} disabled={isSubmitting}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}
        <h1 className="text-2xl font-bold tracking-tight">New Location Invoice</h1>
      </div>

      {step === 1 && (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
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
                  <Label>Client</Label>
                  <Select value={String(clientId)} onValueChange={(v) => setClientId(Number(v))}>
                    <SelectTrigger><SelectValue placeholder="Select Client" /></SelectTrigger>
                    <SelectContent>
                      {clients.map((c) => (
                        <SelectItem key={c.id} value={String(c.id)}>{c.code} – {c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label>Location</Label>
                  <Select value={String(locationId)} onValueChange={(v) => setLocationId(Number(v))}>
                    <SelectTrigger><SelectValue placeholder="Select Location" /></SelectTrigger>
                    <SelectContent>
                      {locations.map((l) => (
                        <SelectItem key={l.id} value={String(l.id)}>{l.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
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

              <div className="grid grid-cols-1 mt-4">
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

              <div className="pt-4 border-t space-y-2">
                <Label className="flex items-center gap-2 text-sm font-medium">
                  <Paperclip className="h-4 w-4" /> Attach Supporting Documents
                </Label>
                <Input
                  type="file"
                  multiple
                  accept={UPLOAD_ACCEPT}
                  onChange={(e) => { if (!e.target.files) return; const { ok, rejected } = splitAllowed(Array.from(e.target.files)); if (rejected.length) errorDialog({ title: "Some files were not added", message: `${NOT_ALLOWED_MESSAGE}\n\nNot added: ${rejected.join(", ")}` }); setFiles(ok); }}
                  className="text-sm text-muted-foreground file:bg-muted file:text-muted-foreground file:border-0 file:rounded-md file:px-4 file:py-1 hover:file:bg-muted/80 cursor-pointer"
                />

                {files.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs font-semibold text-foreground">Selected Files ({files.length}):</p>
                      <ul className="space-y-1 max-h-36 overflow-y-auto pr-1">
                        {files.map((f, i) => (
                          <li key={i} className="flex items-center justify-between bg-muted/50 px-2.5 py-1.5 rounded text-xs border">
                            <span className="truncate max-w-55 text-muted-foreground">{f.name}</span>
                            <button
                              type="button"
                              onClick={() => setFiles(files.filter((_, idx) => idx !== i))}
                              className="text-destructive hover:text-destructive/80 p-0.5"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
            </CardContent>
          </Card>

          {previewWarnings.length > 0 && (
            <div className="p-4 border border-destructive/30 bg-destructive/5 rounded-lg space-y-1.5">
              <p className="text-sm font-semibold text-destructive">Can't generate this invoice yet</p>
              <ul className="text-sm text-destructive/90 list-disc list-inside space-y-0.5">
                {previewWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground pt-1">
                Bank accounts and payment splits are configured per location under Settings → Locations.
              </p>
            </div>
          )}

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setLocation("/invoices")}>Cancel</Button>
            <Button type="button" onClick={handleGeneratePreviews} disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
              Next: Preview & Verify
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <form onSubmit={handleSubmit} className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
          {(() => {
            const currencies = Array.from(new Set(previews.map((p) => p.currency)));
            const isCurrencyBreakdown = currencies.length > 1;
            const isPercentSplit = !isCurrencyBreakdown && previews.length > 1;
            const totalsByCurrency = currencies.map((cur) => ({
              currency: cur,
              amount: previews.filter((p) => p.currency === cur).reduce((sum, p) => sum + p.total, 0),
            }));
            const fmtMoney = (cur: string, amt: number) =>
              `${cur === "USD" ? "$" : cur === "NGN" ? "₦" : cur + " "}${amt.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

            return (
              <>
                {isCurrencyBreakdown && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Invoice Currency Breakdown</CardTitle>
                      <CardDescription>
                        This period's activity spans both currencies. Each currency is billed and paid out separately — this is not a percentage split.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {totalsByCurrency.map((t) => (
                          <div key={t.currency} className="rounded-md border p-3">
                            <p className="text-xs text-muted-foreground">{t.currency} Total</p>
                            <p className="text-xl font-bold">{fmtMoney(t.currency, t.amount)}</p>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {isPercentSplit && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Payment Allocation</CardTitle>
                      <CardDescription>
                        This invoice's {currencies[0]} total is split by percentage across the configured accounts.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {previews.map((p, i) => (
                        <div key={i} className="flex items-center justify-between rounded-md border p-3 text-sm">
                          <div className="flex items-center gap-3">
                            <span className="font-bold text-base">{p.percent}%</span>
                            <span className="text-muted-foreground">{p.currency}</span>
                          </div>
                          <div className="text-right">
                            <div className="font-semibold">{fmtMoney(p.currency, p.total)}</div>
                            <div className="text-xs text-muted-foreground">
                              → {p.bankName} — {p.accountNumber}
                            </div>
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Review Pending Invoices</CardTitle>
                    <CardDescription>
                      We have dynamically mapped <strong>{previews.length}</strong> invoice(s) based on your backend locations constraints. Review their calculated amounts and adjust the assigned invoice numbers if needed.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    {previews.map((preview, index) => (
                      <div key={index} className="p-4 border rounded-lg space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                          <span className="font-semibold text-lg">
                            {isCurrencyBreakdown ? `${preview.currency} Portion` : `Invoice ${index + 1}`}
                          </span>
                          <div className="flex flex-wrap gap-2">
                            {isCurrencyBreakdown && (
                              <span className="text-xs font-medium bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full border border-purple-200">
                                Currency Breakdown
                              </span>
                            )}
                            {isPercentSplit && (
                              <span className="text-xs font-medium bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200">
                                {preview.percent}% Payment Split
                              </span>
                            )}
                            <span className="text-xs font-medium bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full border border-blue-200">
                              Payable in {preview.currency}
                            </span>
                          </div>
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
                            <div className="text-sm border rounded-md p-2 space-y-1">
                              <div className="flex justify-between">
                                <span className="text-muted-foreground text-xs">Sub-total:</span>
                                <span>{fmtMoney(preview.currency, preview.subTotal)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground text-xs">VAT:</span>
                                <span>{fmtMoney(preview.currency, preview.vat)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground text-xs">Payable Amount:</span>
                                <span className="font-semibold">{fmtMoney(preview.currency, preview.total)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground text-xs">Bank Account:</span>
                                <span className="font-medium text-xs truncate ml-2" title={preview.bankName}>
                                  {preview.bankName} — {preview.accountNumber}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </>
            );
          })()}

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => { setStep(1); setPreviewWarnings([]); }} disabled={isSubmitting}>
              Back to Edit Data
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {isSubmitting ? "Generating..." : `Create ${previews.length} Invoice(s)`}
            </Button>
          </div>
        </form>
      )}
      <InvoiceProgressDialog
        state={progress.state}
        onClose={() => {
          progress.close();
          const ids = createdIdsRef.current;
          if (ids.length > 0) setLocation(`/location-invoices/${ids[0]}`);
        }}
        closeLabel={createdIdsRef.current.length > 0 ? "Open invoice" : "Close"}
      />
    </div>
  );
}