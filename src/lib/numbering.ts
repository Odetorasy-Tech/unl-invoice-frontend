// Next free invoice numbers, worked out by the API across invoices, pro formas and location
// invoices. Forms no longer load every invoice just to pick a number.
import { customFetch } from "@/api-client";

export async function nextNumbers(prefix: string, count = 1): Promise<string[]> {
  const r = await customFetch<{ numbers: string[] }>(
    `/api/invoices/next-number?prefix=${encodeURIComponent(prefix)}&count=${count}`,
  );
  return r.numbers;
}

/** The sequence part after the prefix, e.g. "07" for UNLBORRINV261207. */
export function seqOf(prefix: string, number: string): string {
  return number.startsWith(prefix) ? number.slice(prefix.length) : "";
}

/** True when the API refused a number because someone else already used it. */
export function isNumberTaken(err: unknown): boolean {
  const e = err as { message?: string; data?: { error?: string } } | null;
  return /already used|duplicate key/i.test(`${e?.message ?? ""} ${e?.data?.error ?? ""}`);
}
