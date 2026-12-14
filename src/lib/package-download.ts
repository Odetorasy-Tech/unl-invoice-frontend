import { PDFDocument } from "pdf-lib";
import { apiUrl, customFetch } from "@/api-client";
import type { DownloadProgressReporter, DownloadResult } from "@/components/DownloadProgressDialog";

export interface PackageDoc {
  objectPath: string;
  filename: string;
  contentType: string;
}

const A4: [number, number] = [595.28, 841.89];

const paint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

export async function fetchDocBytes(doc: PackageDoc): Promise<ArrayBuffer> {
  const primaryUrl = apiUrl(
    doc.objectPath.startsWith("/api") ? doc.objectPath : `/api/storage/objects/${doc.objectPath}`,
  );
  let blob: Blob;
  try {
    blob = (await customFetch(primaryUrl, { credentials: "include", responseType: "blob" })) as Blob;
  } catch {
    const fallbackUrl = apiUrl(`/api/storage/local-objects/${doc.filename}`);
    blob = (await customFetch(fallbackUrl, { credentials: "include", responseType: "blob" })) as Blob;
  }
  return blob.arrayBuffer();
}

/**
 * Renders the base PDF, downloads every attachment, merges everything.
 * Reports each phase to the progress modal.
 */
export async function buildPackage(opts: {
  renderBase: () => Promise<ArrayBuffer | Uint8Array | Blob>;
  documents: PackageDoc[];
  progress: DownloadProgressReporter;
}): Promise<Uint8Array> {
  const { renderBase, documents, progress } = opts;

  // 1. Render
  progress.begin("render");
  const baseRaw = await renderBase();
  const baseBytes = baseRaw instanceof Blob ? await baseRaw.arrayBuffer() : baseRaw;
  progress.complete("render");

  // 2. Attachments
  let fetched: Array<(PackageDoc & { bytes: ArrayBuffer }) | null> = [];
  if (documents.length === 0) {
    progress.skip("attachments", "No attachments");
  } else {
    progress.begin("attachments", `0 of ${documents.length}`);
    let finished = 0;
    fetched = await Promise.all(
      documents.map(async (doc) => {
        try {
          const bytes = await fetchDocBytes(doc);
          return { ...doc, bytes };
        } catch (e) {
          console.error("Failed to fetch doc", doc.filename, e);
          progress.warn(`${doc.filename} could not be downloaded`);
          return null;
        } finally {
          finished += 1;
          progress.detail("attachments", `${finished} of ${documents.length}`);
        }
      }),
    );
    progress.complete("attachments", `${fetched.filter(Boolean).length} of ${documents.length} downloaded`);
  }

  // 3. Merge
  progress.begin("merge", "Adding invoice pages");
  await paint();
  const merged = await PDFDocument.create();
  const base = await PDFDocument.load(baseBytes);
  (await merged.copyPages(base, base.getPageIndices())).forEach((p) => merged.addPage(p));

  const usable = fetched.filter((d): d is PackageDoc & { bytes: ArrayBuffer } => !!d);
  for (let i = 0; i < usable.length; i++) {
    const doc = usable[i];
    progress.detail("merge", `Adding attachment ${i + 1} of ${usable.length}`);
    await paint();
    try {
      if (doc.contentType === "application/pdf") {
        const src = await PDFDocument.load(doc.bytes);
        (await merged.copyPages(src, src.getPageIndices())).forEach((p) => merged.addPage(p));
      } else {
        const page = merged.addPage(A4);
        const img = doc.contentType === "image/png" ? await merged.embedPng(doc.bytes) : await merged.embedJpg(doc.bytes);
        const { width, height } = img.scale(1);
        const scale = Math.min(A4[0] / width, A4[1] / height);
        const dw = width * scale;
        const dh = height * scale;
        page.drawImage(img, { x: (A4[0] - dw) / 2, y: (A4[1] - dh) / 2, width: dw, height: dh });
      }
    } catch (e) {
      console.error("Failed to embed doc", doc.filename, e);
      progress.warn(`${doc.filename} could not be merged`);
    }
  }

  progress.detail("merge", "Finalising PDF");
  await paint();
  const out = await merged.save();
  progress.complete("merge", `${merged.getPageCount()} pages`);
  return out;
}

export function saveBlob({ bytes, fileName }: DownloadResult) {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName.replace(/[\\/:*?"<>|]/g, "-");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}