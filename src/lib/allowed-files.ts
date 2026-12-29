// Upload rule (same as the server): PDFs, pictures and Word-type documents only.
const EXTENSIONS = [
  ".pdf",
  ".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".bmp", ".gif", ".heic", ".heif",
  ".doc", ".docx", ".odt", ".rtf", ".txt",
];

/** For <input type="file" accept=...> */
export const UPLOAD_ACCEPT = EXTENSIONS.join(",");

export const NOT_ALLOWED_MESSAGE =
  "Only PDFs, pictures and Word documents (DOC, DOCX, ODT, RTF, TXT) can be uploaded.";

export function isAllowedFile(file: { name: string }): boolean {
  const name = file.name.toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot >= 0 && EXTENSIONS.includes(name.slice(dot));
}

/** Splits a selection into allowed files and the names of rejected ones. */
export function splitAllowed<T extends { name: string }>(files: T[]): { ok: T[]; rejected: string[] } {
  const ok: T[] = [];
  const rejected: string[] = [];
  for (const f of files) {
    if (isAllowedFile(f)) ok.push(f);
    else rejected.push(f.name);
  }
  return { ok, rejected };
}
