import { apiUrl, customFetch } from "@/api-client";
import { NOT_ALLOWED_MESSAGE, isAllowedFile } from "@/lib/allowed-files";

export type FileStatus = "queued" | "uploading" | "done" | "error";

export interface FileProgress {
  name: string;
  size: number;
  status: FileStatus;
  error?: string;
}

export interface UploadedObject {
  file: File;
  objectPath: string;
}

export interface UploadResult {
  /** Successfully uploaded files, in the SAME order the user selected them. */
  uploaded: UploadedObject[];
  failed: Array<{ file: File; error: string }>;
}

const DEFAULT_CONCURRENCY = 4;

/** Upload a single file straight to private storage with a one-time link from the API. */
async function uploadOne(file: File, nameOverride?: string): Promise<string> {
  if (!isAllowedFile(file)) throw new Error(NOT_ALLOWED_MESSAGE);
  const contentType = file.type || "application/octet-stream";

  // The API checks the type and the size limit here, with a message the user can act on.
  const { uploadURL, objectPath } = await customFetch<{ uploadURL: string; objectPath: string }>(
    apiUrl("/api/storage/uploads/request-url"),
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: nameOverride ?? file.name, size: file.size, contentType }),
    },
  );

  // Presigned URLs go straight to storage: plain fetch on purpose (no cookies/auth header).
  let res: Response;
  try {
    res = await fetch(uploadURL, { method: "PUT", headers: { "Content-Type": contentType }, body: file });
  } catch {
    throw new Error(`${file.name} could not be uploaded: the connection dropped. Check your internet and try again.`);
  }
  if (!res.ok) {
    throw new Error(
      res.status === 403
        ? `${file.name} could not be uploaded: the upload link expired. Try again.`
        : `${file.name} could not be uploaded (storage answered ${res.status}). Try again.`,
    );
  }
  return objectPath;
}

/** Uploads one file (one retry) and returns where it is stored. */
export async function uploadFile(file: File, nameOverride?: string): Promise<string> {
  return uploadWithRetry(file, nameOverride);
}

async function uploadWithRetry(file: File, nameOverride?: string, retries = 1): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await uploadOne(file, nameOverride);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Failed to upload ${file.name}`);
}

/**
 * Uploads files in parallel through a small worker pool (default 4 at a time).
 * Never throws for individual file failures: inspect `result.failed`.
 */
export async function uploadFilesConcurrently(
  files: File[],
  opts: {
    concurrency?: number;
    nameFor?: (file: File, index: number) => string;
    onProgress?: (progress: FileProgress[]) => void;
  } = {},
): Promise<UploadResult> {
  const { concurrency = DEFAULT_CONCURRENCY, nameFor, onProgress } = opts;

  const progress: FileProgress[] = files.map((f) => ({ name: f.name, size: f.size, status: "queued" }));
  const paths: Array<string | null> = files.map(() => null);
  const errors: Array<string | null> = files.map(() => null);
  const emit = () => onProgress?.(progress.map((p) => ({ ...p })));
  emit();

  let cursor = 0;
  const worker = async () => {
    while (cursor < files.length) {
      const i = cursor++;
      progress[i].status = "uploading";
      emit();
      try {
        paths[i] = await uploadWithRetry(files[i], nameFor?.(files[i], i));
        progress[i].status = "done";
      } catch (err: any) {
        errors[i] = err?.message || "Upload failed";
        progress[i].status = "error";
        progress[i].error = errors[i]!;
      }
      emit();
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));

  const uploaded: UploadedObject[] = [];
  const failed: UploadResult["failed"] = [];
  files.forEach((file, i) => {
    const path = paths[i];
    if (path) uploaded.push({ file, objectPath: path });
    else failed.push({ file, error: errors[i] || "Upload failed" });
  });
  return { uploaded, failed };
}

/**
 * Attaches already-uploaded objects to one or more records.
 * Uploading is parallel, but attaching is sequential PER record so `sortOrder`
 * on the server follows the order the user picked. Different records run in parallel.
 */
export async function attachDocuments(
  recordIds: number[],
  uploaded: Array<{ objectPath: string; filename: string; contentType: string }>,
  attach: (recordId: number, doc: { objectPath: string; filename: string; contentType: string }) => Promise<unknown>,
): Promise<void> {
  await Promise.all(
    recordIds.map(async (id) => {
      for (const doc of uploaded) await attach(id, doc);
    }),
  );
}

export function toDocInput(u: UploadedObject) {
  return {
    objectPath: u.objectPath,
    filename: u.file.name,
    contentType: u.file.type || "application/octet-stream",
  };
}