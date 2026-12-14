import { useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { format, isValid, parse } from "date-fns";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Download,
  Loader2,
  Pencil,
  Printer,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  getGetDebitNoteQueryKey,
  getListDebitNoteDocumentsQueryKey,
  getListDebitNotesQueryKey,
  useAddDebitNoteDocument,
  useDeleteDebitNote,
  useDeleteDebitNoteDocument,
  useGetDebitNote,
  useListDebitNoteDocuments,
  useListUsers,
  useReorderDebitNoteDocuments,
  useUpdateDebitNoteTracking,
} from "@/api-client";
import type { DebitNote } from "@/api-client";
import { generateDebitNotePdfBlob } from "@/lib/generateDebitNotePdf";
import { buildPackage, saveBlob } from "@/lib/package-download";
import { attachDocuments, toDocInput, uploadFilesConcurrently } from "@/lib/upload-documents";
import { currencySymbol, fmtMoney } from "@/lib/invoice-utils";
import { spellCurrency } from "@/lib/words";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDelete } from "@/components/list/ConfirmDelete";
import { SupportingDocuments, type SupportingDoc } from "@/components/supporting-documents";
import { DownloadProgressDialog, useDownloadProgress } from "@/components/DownloadProgressDialog";
import { useToast } from "@/hooks/use-toast";

const toPayload = (n: DebitNote) => ({
  debitNoteNumber: n.debitNoteNumber,
  clientName: n.clientName || "",
  date: n.date,
  description: n.description,
  amount: n.amount,
  currency: n.currency,
  preparedBy: n.preparedBy || undefined,
  preparedByPosition: n.preparedByPosition || undefined,
  preparedBySignature: n.preparedBySignature || undefined,
});

/** `date` is free text like "5 March 2026" on create, ISO elsewhere — show either nicely. */
function prettyDate(value?: string | null): string {
  if (!value) return "—";
  const iso = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(value) && isValid(iso)) return format(iso, "d MMM yyyy");
  const parsed = parse(value, "d MMMM yyyy", new Date());
  return isValid(parsed) ? format(parsed, "d MMM yyyy") : value;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{children}</dd>
    </div>
  );
}

const isTouchDevice = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

export default function DebitNoteDetail() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const id = Number(params.id);

  const { data: debitNote, isLoading, error } = useGetDebitNote(id, {
    query: { queryKey: getGetDebitNoteQueryKey(id), enabled: !!id },
  });
  const { data: documentsData } = useListDebitNoteDocuments(id, {
    query: { queryKey: getListDebitNoteDocumentsQueryKey(id), enabled: !!id },
  });
  const documents: SupportingDoc[] = Array.isArray(documentsData) ? documentsData : [];

  const { data: users = [] } = useListUsers();
  const updateTracking = useUpdateDebitNoteTracking();
  const deleteNote = useDeleteDebitNote();
  const addDocument = useAddDebitNoteDocument();
  const reorderDocuments = useReorderDebitNoteDocuments();
  const deleteDocument = useDeleteDebitNoteDocument();

  const dl = useDownloadProgress("Rendering debit note");
  const [paidDate, setPaidDate] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [confirmNoteDelete, setConfirmNoteDelete] = useState(false);
  const [docToDelete, setDocToDelete] = useState<SupportingDoc | null>(null);

  const docsKey = getListDebitNoteDocumentsQueryKey(id);

  // ── Upload ──────────────────────────────────────────────────────────────
  const handleUpload = async (files: File[]) => {
    setIsUploading(true);
    try {
      const { uploaded, failed } = await uploadFilesConcurrently(files);
      await attachDocuments([id], uploaded.map(toDocInput), (noteId, data) =>
        addDocument.mutateAsync({ id: noteId, data }),
      );
      queryClient.invalidateQueries({ queryKey: docsKey });
      if (failed.length) {
        toast({ title: `${failed.length} file(s) failed to upload`, description: failed.map((f) => f.file.name).join(", "), variant: "destructive" });
      }
      if (uploaded.length) toast({ title: `${uploaded.length} document(s) uploaded` });
    } catch (err) {
      console.error(err);
      toast({ title: "Upload failed", variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  const handleMove = (docId: number, direction: "up" | "down") => {
    const from = documents.findIndex((d) => d.id === docId);
    const to = direction === "up" ? from - 1 : from + 1;
    if (from === -1 || to < 0 || to >= documents.length) return;
    const next = [...documents];
    [next[from], next[to]] = [next[to], next[from]];
    queryClient.setQueryData(docsKey, next);
    reorderDocuments.mutate(
      { id, data: { orderedIds: next.map((d) => d.id) } },
      {
        onError: () => {
          queryClient.invalidateQueries({ queryKey: docsKey });
          toast({ title: "Failed to reorder documents", variant: "destructive" });
        },
      },
    );
  };

  const handleDeleteDoc = () => {
    if (!docToDelete) return;
    deleteDocument.mutate(
      { debitNoteId: id, documentId: docToDelete.id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: docsKey });
          toast({ title: "Document deleted" });
        },
        onError: () => toast({ title: "Failed to delete document", variant: "destructive" }),
        onSettled: () => setDocToDelete(null),
      },
    );
  };

  // ── Print: only the debit note itself, never the attachments ────────────
  const handlePrint = async () => {
    if (!debitNote) return;
    setIsPrinting(true);
    try {
      const blob = await generateDebitNotePdfBlob(toPayload(debitNote), users);
      const url = URL.createObjectURL(blob);
      if (isTouchDevice()) {
        // iOS/Android can't print from a hidden frame; the viewer has its own print/share
        window.open(url, "_blank");
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return;
      }
      const frame = document.createElement("iframe");
      frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
      frame.src = url;
      frame.onload = () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } catch {
          window.open(url, "_blank");
        }
        setTimeout(() => {
          frame.remove();
          URL.revokeObjectURL(url);
        }, 60_000);
      };
      document.body.appendChild(frame);
    } catch {
      toast({ title: "Could not prepare the debit note for printing", variant: "destructive" });
    } finally {
      setIsPrinting(false);
    }
  };

  // ── Download: debit note + every attachment, merged ─────────────────────
  const handleDownloadPackage = async () => {
    if (!debitNote) return;
    await dl.run(async (progress) => {
      const bytes = await buildPackage({
        renderBase: async () => (await generateDebitNotePdfBlob(toPayload(debitNote), users)).arrayBuffer(),
        documents,
        progress,
      });
      return { bytes, fileName: `Debit_Note_${debitNote.debitNoteNumber}.pdf` };
    }, saveBlob);
  };

  // ── Payment tracking ────────────────────────────────────────────────────
  const refreshNote = () => {
    queryClient.invalidateQueries({ queryKey: getGetDebitNoteQueryKey(id) });
    queryClient.invalidateQueries({ queryKey: getListDebitNotesQueryKey() });
  };

  const setPaid = async (paid: boolean) => {
    try {
      await updateTracking.mutateAsync({ id, data: { paid, paidDate: paid ? paidDate || null : null } });
      refreshNote();
      toast({ title: paid ? "Marked as paid" : "Marked as unpaid" });
    } catch {
      toast({ title: "Failed to update", variant: "destructive" });
    }
  };

  const handleDeleteNote = async () => {
    try {
      await deleteNote.mutateAsync({ id });
      queryClient.invalidateQueries({ queryKey: getListDebitNotesQueryKey() });
      toast({ title: "Debit note deleted" });
      setLocation("/debit-notes");
    } catch {
      toast({ title: "Could not delete debit note", variant: "destructive" });
      setConfirmNoteDelete(false);
    }
  };

  // ── Render ──────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-72 lg:col-span-2" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  if (error || !debitNote) {
    return (
      <div className="py-20 text-center">
        <h2 className="text-xl font-semibold">Debit note not found</h2>
        <p className="mt-1 text-sm text-muted-foreground">It may have been deleted.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link href="/debit-notes">Back to debit notes</Link>
        </Button>
      </div>
    );
  }

  const sym = currencySymbol(debitNote.currency);
  const words = spellCurrency(
    debitNote.amount,
    debitNote.currency === "NGN" ? "Naira" : "Dollars",
    debitNote.currency === "NGN" ? "Kobo" : "Cents",
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Button asChild variant="outline" size="icon" className="mt-0.5 shrink-0">
            <Link href="/debit-notes" aria-label="Back to debit notes"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="break-all text-xl font-bold tracking-tight sm:text-2xl">{debitNote.debitNoteNumber}</h1>
              <Badge className={debitNote.paid ? "border-transparent bg-green-500/15 text-green-700 dark:text-green-400" : "border-transparent bg-amber-500/15 text-amber-700 dark:text-amber-400"}>
                {debitNote.paid ? "Paid" : "Unpaid"}
              </Badge>
            </div>
            <p className="mt-1 truncate text-sm text-muted-foreground">{debitNote.clientName || "No client"}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:justify-end">
          <Button variant="outline" onClick={handlePrint} disabled={isPrinting} className="gap-2">
            {isPrinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            Print
          </Button>
          <Button variant="outline" onClick={() => setLocation(`/debit-notes/${id}/edit`)} className="gap-2">
            <Pencil className="h-4 w-4" /> Edit
          </Button>
          <Button onClick={handleDownloadPackage} disabled={dl.isRunning} className="gap-2">
            {dl.isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {dl.isRunning ? "Preparing…" : documents.length ? `Download package (${documents.length + 1})` : "Download"}
          </Button>
          <Button
            variant="outline"
            onClick={() => setConfirmNoteDelete(true)}
            className="gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Details */}
          <Card>
            <CardHeader className="border-b">
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6 pt-5">
              <div className="rounded-xl bg-primary/5 p-4 sm:p-5">
                <p className="text-xs font-medium text-muted-foreground">Amount due</p>
                <p className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">
                  {sym}{fmtMoney(debitNote.amount)}
                  <span className="ml-2 text-sm font-medium text-muted-foreground">{debitNote.currency}</span>
                </p>
                <p className="mt-2 text-xs text-muted-foreground">{words} only.</p>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
                <Field label="Date">{prettyDate(debitNote.date)}</Field>
                <Field label="Client">{debitNote.clientName || "—"}</Field>
                <Field label="Prepared by">
                  {debitNote.preparedBy || "—"}
                  {debitNote.preparedByPosition && (
                    <span className="block text-xs font-normal text-muted-foreground">{debitNote.preparedByPosition}</span>
                  )}
                </Field>
                <Field label="Paid on">{debitNote.paid ? prettyDate(debitNote.paidDate) : "—"}</Field>
                <Field label="Created">{prettyDate(debitNote.createdAt)}</Field>
                <Field label="Last updated">{prettyDate(debitNote.updatedAt)}</Field>
              </dl>

              <div>
                <p className="text-xs font-medium text-muted-foreground">Description</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{debitNote.description}</p>
              </div>
            </CardContent>
          </Card>

          {/* Payment tracking */}
          <Card>
            <CardHeader className="border-b">
              <CardTitle className="text-base">Payment tracking</CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              {debitNote.paid ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="flex items-center gap-2 text-sm">
                    <CheckCircle2 className="h-5 w-5 text-green-600" />
                    Paid{debitNote.paidDate ? ` on ${prettyDate(debitNote.paidDate)}` : ""}
                  </p>
                  <Button variant="outline" onClick={() => setPaid(false)} disabled={updateTracking.isPending} className="gap-2">
                    <RotateCcw className="h-4 w-4" /> Mark as unpaid
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="space-y-2 sm:w-56">
                    <Label htmlFor="paid-date" className="flex items-center gap-1.5 text-xs">
                      <CalendarDays className="h-3.5 w-3.5" /> Date received
                    </Label>
                    <Input id="paid-date" type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
                  </div>
                  <Button onClick={() => setPaid(true)} disabled={updateTracking.isPending} className="gap-2">
                    {updateTracking.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    Mark as paid
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Upload corner */}
        <div className="lg:col-span-1">
          <div className="lg:sticky lg:top-0">
            <SupportingDocuments
              documents={documents}
              uploading={isUploading}
              onUpload={handleUpload}
              onMove={handleMove}
              onDelete={setDocToDelete}
              description="Print uses the debit note only. Download package merges these files after it."
            />
          </div>
        </div>
      </div>

      <DownloadProgressDialog {...dl.dialogProps} />

      <ConfirmDelete
        noun="debit note"
        label={confirmNoteDelete ? debitNote.debitNoteNumber : null}
        pending={deleteNote.isPending}
        onConfirm={handleDeleteNote}
        onCancel={() => setConfirmNoteDelete(false)}
      />
      <ConfirmDelete
        noun="document"
        label={docToDelete?.filename ?? null}
        pending={deleteDocument.isPending}
        onConfirm={handleDeleteDoc}
        onCancel={() => setDocToDelete(null)}
      />
    </div>
  );
}