// Builds a document's PDF package in the browser (the document plus its supporting documents),
// uploads it to private storage, and returns where it is. The server then just sends it
// (email, approval, SAP) instead of drawing the PDF itself.
import { serverPdfOr } from "@/lib/server-pdf";
import {
  customFetch,
  getInvoice,
  getLocationInvoice,
  getWcc,
  listClients,
  listInvoiceDocuments,
  listLocationInvoiceDocuments,
  type Client,
} from "@/api-client";
import type { DownloadProgressReporter } from "@/components/DownloadProgressDialog";
import { generateInvoicePdfBytes } from "@/lib/generateInvoicePdf";
import { generateLocationInvoicePdfBytes } from "@/lib/generateLocationInvoicePdf";
import { generateWccPdfBlob } from "@/lib/generateWCCPdf";
import { buildPackage, type PackageDoc } from "@/lib/package-download";
import { uploadFilesConcurrently } from "@/lib/upload-documents";

export type PackageKind = "INVOICE" | "LOCATION_INVOICE" | "WCC";
export type BuiltAttachment = { documentId: number; filename: string; objectPath: string };

/** A progress reporter that only collects warnings (no dialog). */
export function quietProgress(warnings: string[] = []): DownloadProgressReporter {
  return { begin() {}, detail() {}, complete() {}, skip() {}, warn: (m: string) => warnings.push(m) };
}

let usersCache: Promise<any[]> | null = null;
function users() {
  usersCache ??= customFetch<any[]>("/api/auth/users").catch(() => {
    usersCache = null;
    return [];
  });
  return usersCache;
}

let clientsCache: Promise<Client[]> | null = null;
function clients() {
  clientsCache ??= listClients().catch(() => {
    clientsCache = null;
    return [] as Client[];
  });
  return clientsCache;
}

async function me(): Promise<{ signature?: string | null } | null> {
  try {
    return (await customFetch<{ user: { signature?: string | null } | null }>("/api/auth/me")).user;
  } catch {
    return null;
  }
}

const docsOf = (list: { objectPath: string; filename: string; contentType: string }[] | undefined): PackageDoc[] =>
  (list ?? []).map((d) => ({ objectPath: d.objectPath, filename: d.filename, contentType: d.contentType }));

/** The document's own PDF and its supporting files (not yet merged), plus a file name. */
async function parts(kind: PackageKind, id: number, opts: { useEffectiveQuantityOnly?: boolean }) {
  const allClients = await clients();
  if (kind === "INVOICE") {
    const [invoice, docs, us] = await Promise.all([getInvoice(id), listInvoiceDocuments(id), users()]);
    const client = allClients.find((c) => c.id === invoice.clientId);
    if (!client) throw new Error(`Client of invoice ${invoice.invoiceNumber} not found`);
    return { title: invoice.invoiceNumber, renderBase: () => serverPdfOr("invoice", id, () => generateInvoicePdfBytes(invoice, client, us)), documents: docsOf(docs as any) };
  }
  if (kind === "LOCATION_INVOICE") {
    const [invoice, docs, us] = await Promise.all([getLocationInvoice(id), listLocationInvoiceDocuments(id), users()]);
    return { title: invoice.invoiceNumber, renderBase: () => serverPdfOr("location-invoice", id, () => generateLocationInvoicePdfBytes(invoice, allClients, us)), documents: docsOf(docs as any) };
  }
  const [wcc, sender] = await Promise.all([getWcc(id), me()]);
  const client = allClients.find((c) => c.id === (wcc as any).clientId);
  if (!client) throw new Error("Client of this WCC not found");
  return {
    title: String((wcc as any).wccNumber ?? `WCC ${id}`),
    renderBase: () => serverPdfOr("wcc", id, () => generateWccPdfBlob({ ...wcc }, client, sender?.signature, { useEffectiveQuantityOnly: opts.useEffectiveQuantityOnly }), { effectiveQuantityOnly: opts.useEffectiveQuantityOnly }),
    documents: docsOf((wcc as any).documents),
  };
}

/** Just the document itself (no supporting files), as drawn for download and email. */
export async function buildDocumentPdf(kind: PackageKind, id: number, opts: { useEffectiveQuantityOnly?: boolean } = {}) {
  const p = await parts(kind, id, opts);
  return { title: p.title, bytes: await p.renderBase() };
}

/** The merged PDF of one document, as bytes. */
export async function buildDocumentPackage(
  kind: PackageKind,
  id: number,
  opts: { useEffectiveQuantityOnly?: boolean; progress?: DownloadProgressReporter } = {},
): Promise<Uint8Array> {
  const p = await parts(kind, id, opts);
  return buildPackage({ renderBase: p.renderBase, documents: p.documents, progress: opts.progress ?? quietProgress() });
}

/**
 * Builds and uploads the packages for the documents an email will carry, in the email's order.
 * `items` are the attachments the server listed (filename per document id).
 */
export async function buildAndUpload(
  kind: PackageKind,
  items: { documentId: number; filename: string }[],
  opts: { useEffectiveQuantityOnly?: boolean; onStep?: (text: string) => void; warnings?: string[] } = {},
): Promise<BuiltAttachment[]> {
  const out: BuiltAttachment[] = [];
  for (const [n, it] of items.entries()) {
    opts.onStep?.(`Making ${it.filename} (${n + 1} of ${items.length})`);
    const bytes = await buildDocumentPackage(kind, it.documentId, {
      useEffectiveQuantityOnly: opts.useEffectiveQuantityOnly,
      progress: quietProgress(opts.warnings),
    });
    opts.onStep?.(`Uploading ${it.filename}`);
    const file = new File([bytes as BlobPart], it.filename, { type: "application/pdf" });
    // storage name only: no slashes (invoice numbers can hold "/"); the email keeps the real file name
    const safe = (it.filename.replace(/[^A-Za-z0-9._ -]+/g, "-").replace(/\.pdf$/i, "").slice(0, 120) || "document") + ".pdf";
    const { uploaded, failed } = await uploadFilesConcurrently([file], { concurrency: 1, nameFor: () => safe });
    if (failed.length || !uploaded[0]) throw new Error(`${it.filename} could not be uploaded: ${failed[0]?.error ?? "try again"}`);
    out.push({ documentId: it.documentId, filename: it.filename, objectPath: uploaded[0].objectPath });
  }
  return out;
}
