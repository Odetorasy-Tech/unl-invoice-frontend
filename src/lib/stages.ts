// Where a document is in its flow (worked out by the API: api/views/dashboard.py stage()),
// with the badge colours used in every list.
export type Stage = "PAID" | "ADVICE" | "CHECK_SAP" | "REJECTED" | "SENT" | "POSTED" | "RAISED";

export const STAGE_STYLE: Record<Stage, { label: string; className: string }> = {
  PAID: { label: "Paid", className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  ADVICE: { label: "Payment advice", className: "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300" },
  CHECK_SAP: { label: "Check SAP", className: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  REJECTED: { label: "Rejected", className: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  SENT: { label: "Sent to client", className: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300" },
  POSTED: { label: "Posted to SAP", className: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200" },
  RAISED: { label: "Raised", className: "bg-muted text-muted-foreground" },
};
