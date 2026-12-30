// One location invoice form (rig rates or catering at a client location):
//   /location-invoices/new        enter hours or quantities -> preview the invoices the API works out -> save
//   /location-invoices/:id/edit   change one saved invoice; recalculate the amount; manage its documents
// Replaces location-invoices-create.tsx and location-invoices-edit.tsx (audit M1).
import { SlideStep } from "@/lib/motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useRoute } from "wouter";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eye, FileText, Loader2, Paperclip, RefreshCw, Save, Trash2 } from "lucide-react";
import {
  apiUrl,
  customFetch,
  getGetLocationInvoiceQueryKey,
  getGetLocationQueryKey,
  getListLocationInvoiceDocumentsQueryKey,
  getListLocationsQueryKey,
  getLocationInvoice,
  refreshAfterChange,
  useAddLocationInvoiceDocument,
  useCreateLocationInvoice,
  useDeleteLocationInvoiceDocument,
  useGetLocation,
  useGetLocationInvoice,
  useListClients,
  useListLocationInvoiceDocuments,
  useListLocations,
  useUpdateLocationInvoice,
} from "@/api-client";
import type { LocationInvoicePreview } from "@/api-client";
import { errorDialog } from "@/components/feedback";
import { InvoiceProgressDialog, useProgressModal } from "@/components/InvoiceProgressDialog";
import { AttachFiles, Section } from "@/components/invoice-form/sections";
import { PreparedBySelect } from "@/components/prepared-by-select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { NOT_ALLOWED_MESSAGE, UPLOAD_ACCEPT, splitAllowed } from "@/lib/allowed-files";
import { MONTHS, buildInvoicePrefix, currencySymbol, fmtMoney, toDateInput, toNum } from "@/lib/invoice-utils";
import { isNumberTaken, nextNumbers } from "@/lib/numbering";
import { fetchDocBytes } from "@/lib/package-download";
import { preparedByPayload } from "@/lib/prepared-by";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { cn } from "@/lib/utils";

type Kind = "RIG_RATE" | "CATERING";
type RateEntry = { hoursWorked: string; billableDays: string };

const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: "Extra breakfast",
  EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
  FULL_ACCOMMODATION: "Full accommodation",
  ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
};
const KIND_LABEL: Record<Kind, string> = { RIG_RATE: "Rig rate", CATERING: "Catering" };

interface PreviewRow {
  invoiceNumber: string;
  bankName: string;
  accountNumber: string;
  currency: string;
  percent: number;
  subTotal: number;
  vat: number;
  total: number;
}
interface Payable { splitPercent: number; splitAmount: number; currency: string; bankName: string }
interface SavedDoc { id: number; filename: string; contentType: string; objectPath: string }

const money = (cur: string, n: unknown) => `${currencySymbol(cur)}${fmtMoney(n)}`;
const termsPayload = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.round(Number(v)) || 0));
const listFrom = <T,>(x: unknown): T[] => (Array.isArray(x) ? x : ((x as { data?: T[] })?.data ?? []));

// a fresh form per address
export default function LocationInvoiceFormPage() {
  const [location] = useLocation();
  return <LocationInvoiceForm key={location} />;
}

function LocationInvoiceForm() {
  const [, setLocation] = useLocation();
  const [isEdit, editParams] = useRoute("/location-invoices/:id/edit");
  const editId = isEdit ? Number(editParams?.id) || 0 : 0;
  const mode: "new" | "edit" = isEdit ? "edit" : "new";
  const { toast } = useToast();
  const qc = useQueryClient();
  const progress = useProgressModal();

  // ── the saved invoice (edit) ──
  const { data: savedData, isLoading: savedLoading } = useGetLocationInvoice(editId, {
    query: { enabled: editId > 0, queryKey: getGetLocationInvoiceQueryKey(editId) },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const saved = savedData as any;
  const { data: docsData, refetch: refetchDocs } = useListLocationInvoiceDocuments(editId, {
    query: { enabled: editId > 0, queryKey: getListLocationInvoiceDocumentsQueryKey(editId) },
  });
  const savedDocs = listFrom<SavedDoc>(docsData);

  // ── client, location ──
  const { data: clientsData } = useListClients();
  const clients = listFrom<{ id: number; code: string; name: string; paymentTermsDays?: number | null }>(clientsData);
  const [clientId, setClientId] = useState<number | undefined>();
  const [locationId, setLocationId] = useState<number | undefined>();
  const locParams = clientId ? { clientId } : undefined;
  const { data: locationsData } = useListLocations(locParams, {
    query: { enabled: !!clientId, queryKey: getListLocationsQueryKey(locParams) },
  });
  const locations = listFrom<{ id: number; name: string; active: boolean }>(locationsData).filter((l) => l.active);
  const { data: loc } = useGetLocation(locationId ?? 0, {
    query: { enabled: !!locationId, queryKey: getGetLocationQueryKey(locationId ?? 0) },
  });
  const activeRates = useMemo(() => (loc ? loc.rates.filter((r) => r.active) : []), [loc]);
  const cateringPrices = useMemo(() => (loc ? loc.cateringPrices : []), [loc]);
  const client = clients.find((c) => c.id === clientId);

  // ── form values ──
  const [uiMonth, setUiMonth] = useState(format(new Date(), "MM"));
  const [uiYear, setUiYear] = useState(format(new Date(), "yyyy"));
  const [kind, setKind] = useState<Kind>("RIG_RATE");
  const [period, setPeriod] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [invoiceNumber, setInvoiceNumber] = useState(""); // edit only; new gets one per preview row
  const [seNumber, setSeNumber] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("");
  const [preparedBy, setPreparedBy] = useState("");
  const [rateInputs, setRateInputs] = useState<Record<number, RateEntry>>({});
  const [qtyByCategory, setQtyByCategory] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<File[]>([]);

  // ── new: first client, then first location of that client ──
  useEffect(() => {
    if (mode === "new" && !clientId && clients.length > 0) setClientId(clients[0].id);
  }, [mode, clients, clientId]);
  const locKey = locations.map((l) => l.id).join(",");
  useEffect(() => {
    if (mode === "new") setLocationId(locations[0]?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, locKey]);

  // month and year give the period (not on the one change made by filling an edit, so its saved period stays)
  const keepPeriod = useRef(false);
  useEffect(() => {
    if (keepPeriod.current) {
      keepPeriod.current = false;
      return;
    }
    if (!uiMonth || uiYear.length !== 4) return;
    const m = MONTHS.find((x) => x.value === uiMonth);
    if (m) setPeriod(`${m.label.toUpperCase()} ${uiYear}`);
  }, [uiMonth, uiYear]);

  // ── edit: fill from the saved invoice (rates once its location has loaded) ──
  const [payable, setPayable] = useState<Payable | null>(null);
  const filled = useRef(false);
  const ratesFilled = useRef(false);
  useEffect(() => {
    if (mode !== "edit" || !saved || filled.current) return;
    filled.current = true;
    setClientId(saved.clientId);
    setLocationId(saved.locationId);
    setKind(saved.kind);
    const p = String(saved.period || "");
    const [mName, yr] = p.trim().split(/\s+/);
    const m = MONTHS.find((x) => x.label.toUpperCase() === (mName || "").toUpperCase());
    const month = m?.value ?? uiMonth;
    const year = /^\d{4}$/.test(yr || "") ? yr : uiYear;
    if (month !== uiMonth || year !== uiYear) keepPeriod.current = true;
    setUiMonth(month);
    setUiYear(year);
    setPeriod(p);
    setInvoiceDate(toDateInput(saved.invoiceDate, format(new Date(), "yyyy-MM-dd")));
    setInvoiceNumber(saved.invoiceNumber || "");
    setSeNumber(saved.seNumber || "");
    setPoNumber(saved.poNumber || "");
    setPaymentTermsDays(saved.paymentTermsDays != null ? String(saved.paymentTermsDays) : "");
    setPreparedBy(saved.preparedBy || "");
    const q: Record<string, string> = {};
    for (const c of saved.cateringLines || []) q[c.category] = c.quantity ? String(c.quantity) : "";
    setQtyByCategory(q);
    setPayable({
      splitPercent: toNum(saved.splitPercent),
      splitAmount: toNum(saved.splitAmount),
      currency: saved.currency,
      bankName: saved.bankAccountSnapshot?.bankName || "Unknown",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, saved]);
  useEffect(() => {
    if (mode !== "edit" || !saved || !loc || ratesFilled.current) return;
    ratesFilled.current = true;
    const map: Record<number, RateEntry> = {};
    for (const r of saved.rateLines || []) {
      const match = loc.rates.find((lr) => lr.name === r.rateName);
      if (!match) continue;
      const hours = toNum(r.hoursWorked);
      const days = toNum(r.billableDays);
      map[match.id] = { hoursWorked: hours ? String(r.hoursWorked) : "", billableDays: !hours && days ? String(r.billableDays) : "" };
    }
    setRateInputs(map);
  }, [mode, saved, loc]);

  // hours or days per rate (one, not both); quantities per catering category (credits may be negative)
  const linesPayload = () => {
    if (kind === "RIG_RATE") {
      const rateHours = activeRates.flatMap((r): { rateId: number; billableDays?: number; hoursWorked?: number }[] => {
        const e = rateInputs[r.id];
        const days = parseFloat(e?.billableDays || "");
        const hours = parseFloat(e?.hoursWorked || "");
        if (!isNaN(days) && days !== 0) return [{ rateId: r.id, billableDays: days }];
        if (!isNaN(hours) && hours !== 0) return [{ rateId: r.id, hoursWorked: hours }];
        return [];
      });
      return { rateHours, cateringQuantities: undefined };
    }
    const cateringQuantities = cateringPrices
      .map((c) => ({ category: c.category, quantity: parseInt(qtyByCategory[c.category] || "0", 10) }))
      .filter((c) => !isNaN(c.quantity) && c.quantity !== 0);
    return { rateHours: undefined, cateringQuantities };
  };

  const preview = () =>
    customFetch<LocationInvoicePreview>(apiUrl("/api/location-invoices/preview"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationId, kind, ...linesPayload(), period, invoiceDate }),
    });

  // ── new: step 2 lists the invoices the API worked out (one per currency or payment split) ──
  const [step, setStepRaw] = useState<1 | 2>(1);
  // slide direction: the check screen comes in from the right, going back comes in from the left
  const [stepDir, setStepDir] = useState<"next" | "back" | "none">("none");
  const setStep = (n: 1 | 2) => {
    setStepDir(n > step ? "next" : "back");
    setStepRaw(n);
  };
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const batchPrefix = () => buildInvoicePrefix(client?.code || "", `${uiYear}-${uiMonth}-01`, client);

  const goToPreview = async () => {
    if (!locationId || !period.trim()) { toast({ title: "Choose a location and fill in the period", variant: "destructive" }); return; }
    setWorking(true);
    setWarnings([]);
    try {
      const data = await preview();
      if (data.warnings?.length) { setWarnings(data.warnings); return; }
      // one prefix for the batch: the API gives that many free numbers in a row
      const numbers = await nextNumbers(batchPrefix(), data.splits.length);
      setRows(data.splits.map((s, i) => ({
        invoiceNumber: numbers[i] ?? "",
        bankName: s.bankName, accountNumber: s.accountNumber, currency: s.currency,
        percent: s.percent, subTotal: s.subTotal, vat: s.vat, total: s.total,
      })));
      setStep(2);
    } catch (err) {
      toast({ title: "Could not work out the invoices", description: err instanceof Error ? err.message : "", variant: "destructive" });
    } finally {
      setWorking(false);
    }
  };

  // ── edit: recalculate this invoice's part ──
  const recalculate = async () => {
    if (!locationId || !period.trim()) { toast({ title: "Fill in the period", variant: "destructive" }); return; }
    setWorking(true);
    try {
      const data = await preview();
      if (data.warnings?.length) toast({ title: "Warning", description: data.warnings[0], variant: "destructive" });
      const match = (data.splits || []).find((s) => s.currency === saved?.currency) || data.splits?.[0];
      if (!match) { toast({ title: "Nothing to bill for these hours or quantities", variant: "destructive" }); return; }
      setPayable({ splitPercent: match.percent, splitAmount: match.splitAmount, currency: match.currency, bankName: match.bankName });
      toast({ title: "Amount recalculated", description: "Check the new figure, then save." });
    } catch (err) {
      toast({ title: "Could not recalculate", description: err instanceof Error ? err.message : "", variant: "destructive" });
    } finally {
      setWorking(false);
    }
  };

  // ── documents ──
  const createMutation = useCreateLocationInvoice();
  const updateMutation = useUpdateLocationInvoice();
  const addDocument = useAddLocationInvoiceDocument();
  const deleteDocument = useDeleteLocationInvoiceDocument();
  const createdIds = useRef<number[]>([]);
  const failedFiles = useRef<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [docToDelete, setDocToDelete] = useState<SavedDoc | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const pickAllowed = (picked: FileList | null) => {
    const { ok, rejected } = splitAllowed(Array.from(picked ?? []));
    if (rejected.length) errorDialog({ title: "Some files were not added", message: `${NOT_ALLOWED_MESSAGE}\n\nNot added: ${rejected.join(", ")}` });
    return ok;
  };
  const addPending = (picked: FileList | null) => {
    const ok = pickAllowed(picked);
    setFiles((prev) => {
      const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
      const seen = new Set(prev.map(key));
      return [...prev, ...ok.filter((f) => !seen.has(key(f)))];
    });
  };
  // edit: files go onto the saved invoice at once
  const uploadNow = async (picked: FileList | null) => {
    const ok = pickAllowed(picked);
    if (!ok.length || !editId) return;
    setUploading(true);
    try {
      const { uploaded, failed } = await uploadFilesConcurrently(ok);
      await attachDocuments([editId], uploaded.map(toDocInput), (id, data) => addDocument.mutateAsync({ id, data }));
      await refetchDocs();
      if (uploaded.length) toast({ title: `${uploaded.length} document(s) added` });
      if (failed.length) toast({ title: `${failed.length} file(s) failed`, description: failed.map((f) => f.file.name).join(", "), variant: "destructive" });
    } catch (err) {
      toast({ title: "Upload failed", description: err instanceof Error ? err.message : "", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };
  const removeDoc = async (doc: SavedDoc) => {
    try {
      await deleteDocument.mutateAsync({ locationInvoiceId: editId, documentId: doc.id });
      await refetchDocs();
      toast({ title: "Document removed" });
    } catch (err) {
      toast({ title: "Could not remove the document", description: err instanceof Error ? err.message : "", variant: "destructive" });
    } finally {
      setDocToDelete(null);
    }
  };
  const openDoc = async (doc: SavedDoc) => {
    // objectPath is a storage key, not a web address: fetch it, then open
    try {
      const bytes = await fetchDocBytes(doc as never);
      const url = URL.createObjectURL(new Blob([bytes], { type: doc.contentType || "application/pdf" }));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      toast({ title: "Could not open this file", variant: "destructive" });
    }
  };

  // ── saving ──
  const filesPhase = async (ids: number[], toUpload: File[]) => {
    progress.begin("files", `Uploading ${toUpload.length} file(s)…`);
    const { uploaded, failed } = await uploadFilesConcurrently(toUpload, {
      onProgress: (p) => {
        progress.setFiles(p);
        progress.detail("files", `${p.filter((x) => x.status === "done").length} of ${p.length} uploaded`);
      },
    });
    // the same files go onto every invoice made from this entry
    await attachDocuments(ids, uploaded.map(toDocInput), (id, data) => addDocument.mutateAsync({ id, data }));
    if (failed.length) {
      failedFiles.current = failed.map((f) => f.file);
      progress.fail(`${failed.length} file(s) failed: ${failed.map((f) => f.file.name).join(", ")}. The invoices are saved. Press Retry, or add them later on the invoice.`);
      return false;
    }
    failedFiles.current = [];
    progress.complete("files", `${uploaded.length} file(s) attached`);
    return true;
  };

  const finishNew = async (ids: number[]) => {
    progress.begin("check", "Checking the invoices were saved…");
    const fresh = await Promise.all(ids.map((id) => getLocationInvoice(id).catch(() => null)));
    const missing = fresh.filter((f, i) => !f || f.id !== ids[i]).length;
    if (missing) return progress.fail(`${missing} invoice(s) could not be confirmed. Check the invoices list.`);
    await refreshAfterChange(qc);
    progress.complete("check", `${ids.length} invoice(s) saved`);
    progress.finish("Opening the invoice…");
    toast({ title: `${ids.length} location invoice(s) created` });
    setTimeout(() => setLocation(`/location-invoices/${ids[0]}`), 1200);
  };

  const retryFiles = async () => {
    if (!createdIds.current.length || !failedFiles.current.length) return;
    progress.clearError();
    try {
      if (await filesPhase(createdIds.current, failedFiles.current)) await finishNew(createdIds.current);
    } catch (err) {
      progress.fail(err instanceof Error ? err.message : "Retry failed");
    }
  };

  const common = () => ({
    kind,
    period: period.toUpperCase(),
    invoiceDate,
    seNumber: seNumber.trim() || undefined,
    poNumber: poNumber.trim() || undefined,
    paymentTermsDays: termsPayload(paymentTermsDays),
    ...linesPayload(),
  });

  const saveNew = async () => {
    if (rows.some((r) => !r.invoiceNumber.trim())) { toast({ title: "Every invoice needs a number", variant: "destructive" }); return; }
    createdIds.current = [];
    failedFiles.current = [];
    progress.start("Creating location invoices");
    try {
      progress.begin("details", `Creating ${rows.length} invoice(s)…`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let res: any;
      try {
        res = await createMutation.mutateAsync({
          data: { locationId, ...common(), invoiceNumber: rows.map((r) => r.invoiceNumber.trim()).join(","), ...preparedByPayload(preparedBy) } as never,
        });
      } catch (err) {
        if (!isNumberTaken(err)) throw err;
        // someone took a number meanwhile: fill in fresh ones and let the user check before saving again
        const fresh = await nextNumbers(batchPrefix(), rows.length);
        setRows((r) => r.map((x, i) => ({ ...x, invoiceNumber: fresh[i] ?? x.invoiceNumber })));
        throw new Error("A number was already used by someone else. New numbers are filled in: check them and save again.");
      }
      const ids = (Array.isArray(res) ? res : [res]).map((i: { id: number }) => i.id);
      createdIds.current = ids;
      progress.complete("details", `${ids.length} invoice(s) saved`);
      if (files.length) {
        if (!(await filesPhase(ids, files))) return;
      } else {
        progress.skip("files", "No files to upload");
      }
      await finishNew(ids);
    } catch (err) {
      progress.fail(err instanceof Error ? err.message : "Could not create the location invoices");
    }
  };

  const saveEdit = async () => {
    if (!invoiceNumber.trim()) { toast({ title: "The invoice number is required", variant: "destructive" }); return; }
    progress.start("Updating location invoice");
    try {
      progress.begin("details", "Saving your changes…");
      await updateMutation.mutateAsync({
        id: editId,
        data: { ...common(), kind: saved?.kind, invoiceNumber: invoiceNumber.trim(), ...preparedByPayload(preparedBy, saved?.preparedBy, true) } as never,
      });
      createdIds.current = [editId];
      progress.complete("details", "Changes saved");
      progress.skip("files", "Documents are saved as you add them");
      progress.begin("check", "Checking the saved invoice…");
      const fresh = await getLocationInvoice(editId);
      if (!fresh || fresh.id !== editId || fresh.invoiceNumber !== invoiceNumber.trim()) {
        return progress.fail("The saved invoice does not match what you entered. Open it and check.");
      }
      await refreshAfterChange(qc);
      progress.complete("check", "Saved invoice matches your changes");
      progress.finish("Opening the invoice…");
      toast({ title: "Location invoice updated" });
      setTimeout(() => setLocation(`/location-invoices/${editId}`), 1200);
    } catch (err) {
      progress.fail(err instanceof Error ? err.message : "Could not update the location invoice");
    }
  };

  if (mode === "edit" && (savedLoading || !saved)) {
    return (
      <div className="mx-auto mt-6 max-w-5xl space-y-5 pb-20">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-[420px] w-full rounded-[1.25rem]" />
      </div>
    );
  }

  const busy = progress.state.open || working || uploading;
  const backTo = mode === "edit" ? `/location-invoices/${editId}` : "/invoices";
  const termsDefault = client?.paymentTermsDays ?? null;

  // ── step 2 (new): the invoices to create ──
  if (mode === "new" && step === 2) {
    const currencies = Array.from(new Set(rows.map((r) => r.currency)));
    const byCurrency = currencies.length > 1;
    const bySplit = !byCurrency && rows.length > 1;
    return (
      <SlideStep step={2} dir={stepDir} className="mx-auto max-w-5xl space-y-5 pb-24">
        <header className="flex items-center gap-3">
          <Button aria-label="Back to the entry" variant="outline" size="icon" onClick={() => setStep(1)} disabled={busy}><ArrowLeft className="h-4 w-4" /></Button>
          <h1 className="text-heading font-semibold">Check the <span className="font-accent text-primary">invoices</span></h1>
        </header>
        <p className="text-sm text-muted-foreground">
          {rows.length} invoice{rows.length === 1 ? "" : "s"} for {loc?.name} · {period}.{" "}
          {byCurrency ? "The work is priced in both currencies, so each currency is billed on its own invoice." : bySplit ? `The ${currencies[0]} total is split by percentage across the location's accounts.` : ""}
        </p>
        {byCurrency && (
          <div className="grid gap-3 sm:grid-cols-2">
            {currencies.map((cur) => (
              <div key={cur} className="rounded-[1.25rem] border border-card-border bg-card p-4">
                <p className="text-xs text-muted-foreground">{cur} total</p>
                <p className="text-2xl font-semibold tabular-nums">{money(cur, rows.filter((r) => r.currency === cur).reduce((s, r) => s + r.total, 0))}</p>
              </div>
            ))}
          </div>
        )}
        <div className="space-y-3">
          {rows.map((r, i) => (
            <Section key={i} title={byCurrency ? `${r.currency} invoice` : `Invoice ${i + 1}`} hint={`${bySplit ? `${r.percent}% · ` : ""}paid into ${r.bankName} · ${r.accountNumber}`}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`num-${i}`}>Invoice number</Label>
                  <Input id={`num-${i}`} className="font-mono" value={r.invoiceNumber} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, invoiceNumber: e.target.value } : x)))} />
                </div>
                <dl className="space-y-1 rounded-xl border border-border p-3 text-sm">
                  <div className="flex justify-between"><dt className="text-muted-foreground">Sub total</dt><dd className="tabular-nums">{money(r.currency, r.subTotal)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">VAT</dt><dd className="tabular-nums">{money(r.currency, r.vat)}</dd></div>
                  <div className="flex justify-between border-t border-border pt-1 font-semibold"><dt>Payable</dt><dd className="tabular-nums text-primary">{money(r.currency, r.total)}</dd></div>
                </dl>
              </div>
            </Section>
          ))}
        </div>
        <div className="flex justify-end gap-2.5">
          <Button variant="outline" className="h-11" onClick={() => setStep(1)} disabled={busy}>Back to the entry</Button>
          <Button className="h-11 bg-brand text-brand-foreground hover:bg-brand/90" onClick={saveNew} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Create {rows.length} invoice{rows.length === 1 ? "" : "s"}
          </Button>
        </div>
        <InvoiceProgressDialog
          state={progress.state}
          onClose={() => { progress.close(); if (createdIds.current.length) setLocation(`/location-invoices/${createdIds.current[0]}`); }}
          closeLabel={createdIds.current.length ? "Open invoice" : "Close"}
          onRetry={failedFiles.current.length ? retryFiles : undefined}
        />
      </SlideStep>
    );
  }

  // ── the entry (new step 1, and edit) ──
  return (
    <SlideStep step={1} dir={stepDir} className="mx-auto max-w-5xl space-y-5 pb-24">
      <header className="flex items-center gap-3">
        <Button aria-label="Back" variant="outline" size="icon" onClick={() => setLocation(backTo)} disabled={busy}><ArrowLeft className="h-4 w-4" /></Button>
        <h1 className="text-heading font-semibold">
          {mode === "edit" ? "Edit" : "New"} <span className="font-accent text-primary">location invoice</span>
          {mode === "edit" && <span className="ml-2 text-base font-normal text-muted-foreground">{saved?.invoiceNumber}</span>}
        </h1>
      </header>

      <div className="grid-12 gap-5">
        <div className="space-y-5 lg:col-span-8">
          <Section title="Where and when" hint={mode === "edit" ? "Client, location and type can't change after saving. Delete and recreate the invoice if one is wrong." : undefined}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-3 sm:col-span-2">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Month</Label>
                  <Select value={uiMonth} onValueChange={setUiMonth}>
                    <SelectTrigger aria-label="Month"><SelectValue /></SelectTrigger>
                    <SelectContent>{MONTHS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="li-year" className="text-xs text-muted-foreground">Year</Label>
                  <Input id="li-year" value={uiYear} maxLength={4} onChange={(e) => setUiYear(e.target.value)} />
                </div>
              </div>

              {mode === "new" ? (
                <>
                  <div className="space-y-1.5">
                    <Label>Client</Label>
                    <Select value={clientId ? String(clientId) : ""} onValueChange={(v) => setClientId(Number(v))}>
                      <SelectTrigger aria-label="Client"><SelectValue placeholder="Choose client" /></SelectTrigger>
                      <SelectContent>{clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.code} · {c.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Location</Label>
                    <Select value={locationId ? String(locationId) : ""} onValueChange={(v) => setLocationId(Number(v))}>
                      <SelectTrigger aria-label="Location"><SelectValue placeholder={locations.length ? "Choose location" : "No locations for this client"} /></SelectTrigger>
                      <SelectContent>{locations.map((l) => <SelectItem key={l.id} value={String(l.id)}>{l.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Type</Label>
                    <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
                      <SelectTrigger aria-label="Type"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="RIG_RATE">Rig rate</SelectItem><SelectItem value="CATERING">Catering</SelectItem></SelectContent>
                    </Select>
                  </div>
                </>
              ) : (
                <div className="grid gap-2 text-sm sm:col-span-2 sm:grid-cols-3">
                  {[["Client", client ? `${client.code} · ${client.name}` : "–"], ["Location", loc?.name || "–"], ["Type", KIND_LABEL[kind]]].map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-border bg-muted/30 px-3 py-2"><p className="text-xs text-muted-foreground">{k}</p><p className="truncate font-medium">{v}</p></div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="li-period">Period</Label>
                <Input id="li-period" value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="e.g. JULY 2026" />
              </div>
              {mode === "edit" && (
                <div className="space-y-1.5">
                  <Label htmlFor="li-number">Invoice number</Label>
                  <Input id="li-number" className="font-mono" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="li-date">Invoice date</Label>
                <Input id="li-date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="li-se">SE number <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Input id="li-se" value={seNumber} onChange={(e) => setSeNumber(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="li-po">PO number <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Input id="li-po" value={poNumber} onChange={(e) => setPoNumber(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="li-terms">Payment terms (days)</Label>
                <Input id="li-terms" type="number" inputMode="numeric" min={0} value={paymentTermsDays} onChange={(e) => setPaymentTermsDays(e.target.value)} placeholder={termsDefault != null ? String(termsDefault) : ""} />
                <p className="text-xs text-muted-foreground">Empty = client default{termsDefault != null ? ` (${termsDefault} days)` : ""}.</p>
              </div>
              <div className="sm:col-span-2"><PreparedBySelect value={preparedBy} onChange={setPreparedBy} /></div>
            </div>
          </Section>

          <Section title={kind === "RIG_RATE" ? "Rig rates" : "Catering"} hint={kind === "RIG_RATE" ? "Per rate, enter hours worked or billable days, not both." : "Quantity per category. A negative number is a credit."}>
            {!loc ? (
              <p className="text-sm text-muted-foreground">Choose a location to see its {kind === "RIG_RATE" ? "rates" : "catering prices"}.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[480px] text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    {kind === "RIG_RATE" ? (
                      <tr><th className="p-3 text-left font-medium">Rate</th><th className="p-3 text-left font-medium">Company share</th><th className="w-36 p-3 text-right font-medium">Hours worked</th><th className="w-36 p-3 text-right font-medium">Billable days</th></tr>
                    ) : (
                      <tr><th className="p-3 text-left font-medium">Category</th><th className="w-40 p-3 text-right font-medium">Quantity</th></tr>
                    )}
                  </thead>
                  <tbody className="divide-y divide-border">
                    {kind === "RIG_RATE"
                      ? activeRates.map((r) => {
                          const e = rateInputs[r.id] || { hoursWorked: "", billableDays: "" };
                          const set = (patch: RateEntry) => setRateInputs((all) => ({ ...all, [r.id]: patch }));
                          return (
                            <tr key={r.id}>
                              <td className="p-3 font-medium">{r.name}</td>
                              <td className="p-3 text-muted-foreground">{loc.companySharePercent}%</td>
                              <td className="p-2"><Input type="number" inputMode="decimal" step="0.01" placeholder="0" aria-label={`${r.name} hours worked`} className="text-right tabular-nums" value={e.hoursWorked} disabled={!!e.billableDays} onChange={(ev) => set({ hoursWorked: ev.target.value, billableDays: "" })} /></td>
                              <td className="p-2"><Input type="number" inputMode="decimal" step="0.01" placeholder="0" aria-label={`${r.name} billable days`} className="text-right tabular-nums" value={e.billableDays} disabled={!!e.hoursWorked} onChange={(ev) => set({ hoursWorked: "", billableDays: ev.target.value })} /></td>
                            </tr>
                          );
                        })
                      : cateringPrices.map((c) => (
                          <tr key={c.category}>
                            <td className="p-3 font-medium">{CATERING_LABELS[c.category] || c.category}</td>
                            <td className="p-2"><Input type="number" inputMode="numeric" placeholder="0" aria-label={`${CATERING_LABELS[c.category] || c.category} quantity`} className="text-right tabular-nums" value={qtyByCategory[c.category] || ""} onChange={(ev) => setQtyByCategory((q) => ({ ...q, [c.category]: ev.target.value }))} /></td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          {warnings.length > 0 && (
            <div role="alert" className="space-y-1.5 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
              <p className="text-sm font-semibold text-destructive">These invoices can't be made yet</p>
              <ul className="list-inside list-disc space-y-0.5 text-sm text-destructive/90">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              <p className="pt-1 text-xs text-muted-foreground">Bank accounts and payment splits are set per location in Settings, Locations.</p>
            </div>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-4 lg:col-span-4 lg:self-start">
          {mode === "edit" && payable && (
            <Section title="Payable amount" hint="Changed hours or quantities show here after you recalculate.">
              <p className="text-3xl font-semibold tabular-nums text-primary">{money(payable.currency, payable.splitAmount)}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {payable.splitPercent !== 100 ? `${payable.splitPercent}% part · ` : ""}{payable.currency} · paid into {payable.bankName}
              </p>
              <Button type="button" variant="outline" className="mt-4 w-full" onClick={recalculate} disabled={busy}>
                {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Recalculate
              </Button>
            </Section>
          )}

          <Section title="Documents" hint={mode === "edit" ? "Added and removed straight away." : "Attached to every invoice made from this entry."}>
            {mode === "new" ? (
              <AttachFiles files={files} onAdd={addPending} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} />
            ) : (
              <div className="space-y-3">
                {savedDocs.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border py-5 text-center text-sm text-muted-foreground">No documents yet.</p>
                ) : (
                  <ul className="space-y-1">
                    {savedDocs.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-xs">
                        <button type="button" className={cn("flex min-w-0 items-center gap-1.5 text-left text-muted-foreground", d.objectPath && "hover:text-foreground hover:underline")} onClick={() => d.objectPath && openDoc(d)}>
                          <FileText className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{d.filename}</span>
                        </button>
                        <button type="button" aria-label={`Remove ${d.filename}`} onClick={() => setDocToDelete(d)} className="shrink-0 p-0.5 text-destructive hover:opacity-80"><Trash2 className="h-3.5 w-3.5" /></button>
                      </li>
                    ))}
                  </ul>
                )}
                <input ref={fileInput} type="file" multiple accept={UPLOAD_ACCEPT} className="sr-only" onChange={(e) => { uploadNow(e.target.files); e.target.value = ""; }} />
                <Button type="button" variant="outline" className="w-full" onClick={() => fileInput.current?.click()} disabled={busy}>
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} {uploading ? "Uploading…" : "Add files"}
                </Button>
              </div>
            )}
          </Section>

          <div className="flex gap-2.5">
            <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setLocation(backTo)} disabled={busy}>Cancel</Button>
            {mode === "new" ? (
              <Button type="button" className="h-11 flex-[2] bg-brand text-brand-foreground hover:bg-brand/90" onClick={goToPreview} disabled={busy}>
                {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} Next: check
              </Button>
            ) : (
              <Button type="button" className="h-11 flex-[2] bg-brand text-brand-foreground hover:bg-brand/90" onClick={saveEdit} disabled={busy}>
                {progress.state.open ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save changes
              </Button>
            )}
          </div>
        </aside>
      </div>

      <AlertDialog open={!!docToDelete} onOpenChange={(o) => !o && setDocToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>{docToDelete ? `"${docToDelete.filename}" will be deleted for good.` : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => docToDelete && removeDoc(docToDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <InvoiceProgressDialog
        state={progress.state}
        onClose={() => { progress.close(); if (mode === "edit" && createdIds.current.length) setLocation(`/location-invoices/${editId}`); }}
        closeLabel={mode === "edit" && createdIds.current.length ? "Open invoice" : "Close"}
      />
    </SlideStep>
  );
}
