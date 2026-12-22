// How a WCC is named everywhere: "WCC {id} - {description}" (its job description, else its first line's).
type WccLike = {
  id?: number | null;
  label?: string | null;
  jobDescription?: string | null;
  lineItems?: { description?: string | null }[] | null;
};

export function wccLabel(w: WccLike | null | undefined): string {
  if (!w) return "WCC";
  if ((w as any).label) return String((w as any).label);
  const desc = (w.jobDescription || "").trim() || (w.lineItems ?? []).map((l) => (l?.description || "").trim()).find(Boolean) || "";
  return desc ? `WCC ${w.id} - ${desc}` : `WCC ${w.id ?? ""}`.trim();
}

/** A WCC or pro forma in the reconciliation screens: WCCs as "WCC {id} - {description}", PFIs by number. */
export function docLabel(d: { kind: string; id: number; number: string; title?: string | null } | null | undefined): string {
  if (!d) return "";
  if (d.kind === "WCC") return wccLabel({ id: d.id, jobDescription: d.title ?? "" });
  return d.number;
}
