// Document PDFs come from the server (GET /api/documents/<kind>/<id>/pdf), the same file the client
// gets by email. If the server can't be reached, the browser draws it instead, so Print and
// Download always work.
import { apiUrl } from "@/api-client/custom-fetch";

export type ServerPdfKind = "invoice" | "location-invoice" | "wcc" | "debit-note";

/** The document alone (no supporting files), drawn by the server. */
export async function serverPdf(kind: ServerPdfKind, id: number, opts: { effectiveQuantityOnly?: boolean } = {}): Promise<ArrayBuffer> {
  const q = new URLSearchParams({ package: "0" });
  if (opts.effectiveQuantityOnly) q.set("effective", "1");
  const res = await fetch(apiUrl(`/api/documents/${kind}/${id}/pdf?${q}`), { credentials: "include" });
  if (!res.ok) throw new Error(`Server PDF failed (HTTP ${res.status})`);
  const bytes = await res.arrayBuffer();
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error("Server answer is not a PDF");
  return bytes;
}

/** Server first; the browser's own drawing if the server fails. */
export async function serverPdfOr<T extends ArrayBuffer | Uint8Array | Blob>(
  kind: ServerPdfKind,
  id: number,
  fallback: () => Promise<T>,
  opts: { effectiveQuantityOnly?: boolean } = {},
): Promise<ArrayBuffer | T> {
  try {
    return await serverPdf(kind, id, opts);
  } catch (err) {
    console.warn("Drawing the PDF in the browser instead:", err);
    return fallback();
  }
}
