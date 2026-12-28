import { assetUrl } from "@/lib/asset-url";
import type { jsPDF } from "jspdf";
import type { UserListItem } from "@/api-client";

export interface PreparedByInfo {
  preparedBy?: string | null;
  preparedByPosition?: string | null;
  preparedBySignature?: string | null;
}

/**
 * Builds the `preparedBy` part of a create/update payload.
 *
 * - create / copy: always sent. Empty -> null -> server uses the logged-in user.
 * - edit: only sent when the field actually changed. The server re-resolves the
 *   signature every time `preparedBy` is present, so omitting it when untouched
 *   keeps the signature snapshot taken when the document was first issued.
 */
export function preparedByPayload(
  value: string | null | undefined,
  original?: string | null,
  isEdit = false,
): { preparedBy?: string | null } {
  const next = (value ?? "").trim();
  if (isEdit && next === (original ?? "").trim()) return {};
  return { preparedBy: next || null };
}

/** Display name for a user, matching how the picker lists them. */
export function userDisplayName(
  u: { firstName?: string | null; lastName?: string | null; email?: string | null } | null | undefined,
): string {
  if (!u) return "";
  const full = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
  return full || u.email || "";
}

async function loadImage(
  url: string,
): Promise<{ dataUrl: string; format: "PNG" | "JPEG" | "WEBP" } | null> {
  try {
    const res = await fetch(assetUrl(url), { credentials: "include" });
    if (!res.ok) return null;
    const blob = await res.blob();
    const format =
      blob.type === "image/png" ? "PNG"
      : blob.type === "image/jpeg" ? "JPEG"
      : blob.type === "image/webp" ? "WEBP"
      : null;
    if (!format) return null;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return { dataUrl, format };
  } catch {
    return null;
  }
}

/**
 * Position shown under the name.
 *  1. position saved on the document when it was issued (snapshot)
 *  2. the current position of the one platform user with that exact name
 *     (covers documents saved before positions existed)
 *  3. nothing — or `fallback.position` when the document has no preparer at all
 */
export function resolvePosition(
  info: PreparedByInfo,
  users: UserListItem[] = [],
  fallbackPosition?: string,
): string {
  const snap = (info.preparedByPosition ?? "").trim();
  if (snap) return snap;

  const name = (info.preparedBy ?? "").trim();
  if (!name) return fallbackPosition ?? "";

  const matches = users.filter(
    (u) => userDisplayName(u).toLowerCase() === name.toLowerCase(),
  );
  // two users with the same name -> ambiguous, don't guess
  return matches.length === 1 ? (matches[0].position ?? "").trim() : "";
}

/**
 * Draws the signature image (if any), name and position under a
 * "For: Uniterm Nigeria Limited" line. `y` is the baseline of that line.
 * Returns the y after the last printed line.
 *
 * Pure function — NOT a hook. Callers fetch the user list with `useListUsers()`
 * in their component and pass it as `opts.users`.
 *
 * Documents with no stored preparer (issued before this feature) use `fallback`
 * so their PDFs look exactly as they did before.
 */
export async function drawPreparedBy(
  doc: jsPDF,
  info: PreparedByInfo,
  x: number,
  y: number,
  opts: {
    font: string;
    fontSize?: number;
    gap?: number;
    users?: UserListItem[];
    fallback?: { name: string; position?: string };
  },
): Promise<number> {
  const gap = opts.gap ?? 12;
  const name = (info.preparedBy ?? "").trim() || opts.fallback?.name || "";
  const position = resolvePosition(info, opts.users, opts.fallback?.position);

  if (info.preparedBySignature) {
    const img = await loadImage(info.preparedBySignature);
    if (img) {
      const props = doc.getImageProperties(img.dataUrl);
      const maxH = gap - 2;
      const maxW = 40;
      const scale = Math.min(maxH / props.height, maxW / props.width);
      doc.addImage(
        img.dataUrl,
        img.format,
        x,
        y + 1,
        props.width * scale,
        props.height * scale,
        undefined,
        "FAST",
      );
    }
  }

  if (opts.fontSize) doc.setFontSize(opts.fontSize);
  y += gap;
  doc.setFont(opts.font, "bold");
  doc.text(name, x, y);
  if (position) {
    y += 5;
    doc.setFont(opts.font, "normal");
    doc.text(position, x, y);
  }
  return y;
}
