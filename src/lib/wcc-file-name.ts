// One naming rule for WCC PDFs (download, preview and email - the backend
// uses the same rule in api/pdf/wcc.py):
//   NORMAL:              "WCC FOR <JOB DESCRIPTION>.pdf"
//   RIG_RATE / CATERING: "WCC FOR <JOB DESCRIPTION> - RIG RATE - <Well name>.pdf"
// Falls back to the first line item's description, then the WCC number.
const TYPE_LABELS: Record<string, string> = { RIG_RATE: "RIG RATE", CATERING: "CATERING" };

export function wccFileName(wcc: {
  jobDescription?: string | null;
  wccType?: string | null;
  wellName?: string | null;
  wccNumber?: string | null;
  lineItems?: { description?: string | null }[] | null;
}): string {
  const job = String(wcc.jobDescription || wcc.lineItems?.[0]?.description || "").trim();
  const parts: string[] = job ? [job.toUpperCase()] : [];
  const typeLabel = wcc.wccType ? TYPE_LABELS[wcc.wccType] : undefined;
  if (typeLabel) {
    parts.push(typeLabel);
    if (wcc.wellName?.trim()) parts.push(wcc.wellName.trim());
  }
  const name = parts.join(" - ") || wcc.wccNumber || "WCC";
  return `WCC FOR ${name}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
}
