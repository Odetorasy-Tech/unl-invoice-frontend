import { useState } from "react";
import { AlertCircle, Check, CheckCircle2, Clock, CreditCard, FileText, LayoutGrid, RotateCcw, XCircle } from "lucide-react";
import { isPast, parseISO } from "date-fns";
import { type Invoice } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { type DocumentType, type Payment, type PaymentStatus, type TrackingDocument, formatDate, formatMoney, getStatusClasses } from "@/components/tracking/model";

/* ============================================================
   STAT CARD
============================================================ */

export function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">
          {label}
        </span>

        <span className="text-muted-foreground/70">
          {icon}
        </span>
      </div>

      <div className="text-2xl font-semibold text-foreground">
        {value}
      </div>
    </div>
  );
}

/* ============================================================
   TAB BUTTON
============================================================ */

export function TabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {label}

      <span
        className={cn(
          "ml-2 rounded-full px-1.5 py-0.5 text-[10px]",
          active
            ? "bg-primary-foreground/15 text-primary-foreground"
            : "bg-muted text-muted-foreground",
        )}
      >
        {count}
      </span>
    </button>
  );
}

/* ============================================================
   TABLE ROW
============================================================ */

export function TrackingRow({
  document,
  selected,
  onSelect,
  onOpen,
}: {
  document: TrackingDocument;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const status =
    document.paid
      ? "Paid"
      : document.rejectedDate
        ? "Rejected"
        : document.posted
          ? "Awaiting Payment"
          : document.sentDate
            ? "Awaiting SAP"
            : "Created";

  return (
    <tr
      onClick={onOpen}
      className="cursor-pointer transition hover:bg-muted/40"
    >
      <td
        className="px-4 py-4"
        onClick={(event) =>
          event.stopPropagation()
        }
      >
        <input
          type="checkbox"
          checked={selected}
          onChange={onSelect}
          className="h-4 w-4 rounded border-border bg-background"
        />
      </td>

      <td className="px-4 py-4">
        <div className="flex items-center gap-3">
          <DocumentTypeIcon
            type={document.type}
          />

          <div>
            <div className="font-medium text-foreground">
              {document.number}
            </div>

            <div className="mt-0.5 text-xs text-muted-foreground">
              {document.type ===
                "invoice" &&
                "Invoice"}

              {document.type ===
                "location_invoice" &&
                `${document.locationKind ?? "Location"} · ${document.locationName ?? ""}`}

              {document.type ===
                "debit_note" &&
                "Debit Note"}
            </div>
          </div>
        </div>
      </td>

      <td className="px-4 py-4">
        <div className="font-medium text-foreground">
          {document.clientName}
        </div>

        {document.clientCode && (
          <div className="text-xs text-muted-foreground">
            {document.clientCode}
          </div>
        )}
      </td>

      <td className="px-4 py-4">
        <span
          className={cn(
            "inline-flex rounded-full border px-2.5 py-1 text-xs font-medium",
            getStatusClasses(
              status,
            ),
          )}
        >
          {status}
        </span>
      </td>

      <td className="px-4 py-4 font-medium text-foreground">
        {formatMoney(
          document.total,
          document.currency,
        )}
      </td>

      <td className="px-4 py-4 text-muted-foreground">
        {formatDate(
          document.sentDate,
        )}
      </td>

      <td className="px-4 py-4">
        <span
          className={cn(
            document.dueDate &&
              isPast(
                parseISO(
                  document.dueDate,
                ),
              ) &&
              !document.paid
              ? "font-medium text-destructive"
              : "text-muted-foreground",
          )}
        >
          {formatDate(
            document.dueDate,
          )}
        </span>
      </td>

      <td className="px-4 py-4">
        {document.type ===
        "debit_note" ? (
          <span className="text-muted-foreground/70">
            —
          </span>
        ) : document.posted ? (
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
            Posted
          </span>
        ) : (
          <span className="text-muted-foreground/70">
            Pending
          </span>
        )}
      </td>

      <td className="px-4 py-4">
        {document.paid ? (
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
            Paid
          </span>
        ) : (
          <span className="text-muted-foreground/70">
            Unpaid
          </span>
        )}
      </td>
    </tr>
  );
}

/* ============================================================
   DOCUMENT ICON
============================================================ */

export function DocumentTypeIcon({
  type,
}: {
  type: DocumentType;
}) {
  if (type === "debit_note") {
    return (
      <div className="rounded-lg bg-orange-500/10 p-2 text-orange-600">
        <RotateCcw className="h-4 w-4" />
      </div>
    );
  }

  if (
    type ===
    "location_invoice"
  ) {
    return (
      <div className="rounded-lg bg-purple-500/10 p-2 text-purple-600">
        <LayoutGrid className="h-4 w-4" />
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600">
      <FileText className="h-4 w-4" />
    </div>
  );
}

/* ============================================================
   PAYMENT STATUS BANNER
============================================================ */

export function PaymentStatusBanner({
  status,
  totalPaid,
  outstanding,
  total,
  currency,
}: {
  status: PaymentStatus;
  totalPaid: number;
  outstanding: number;
  total: number;
  currency: string;
}) {
  if (status === "PAID") {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />

        <div>
          <p className="font-semibold text-emerald-600">
            Fully Paid
          </p>

          <p className="mt-1 text-sm text-emerald-600/80">
            {formatMoney(
              totalPaid,
              currency,
            )}{" "}
            paid against{" "}
            {formatMoney(
              total,
              currency,
            )}
            .
          </p>
        </div>
      </div>
    );
  }

  if (
    status ===
    "PARTIALLY_PAID"
  ) {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-blue-500/30 bg-blue-500/10 p-4">
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />

        <div>
          <p className="font-semibold text-blue-600">
            Partially Paid
          </p>

          <p className="mt-1 text-sm text-blue-600/80">
            {formatMoney(
              totalPaid,
              currency,
            )}{" "}
            paid.{" "}
            <strong>
              {formatMoney(
                outstanding,
                currency,
              )}{" "}
              remains outstanding.
            </strong>
          </p>
        </div>
      </div>
    );
  }

  if (
    status ===
    "OVERPAID"
  ) {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />

        <div>
          <p className="font-semibold text-destructive">
            Payment Data Error
          </p>

          <p className="mt-1 text-sm text-destructive/80">
            Recorded payments exceed the document
            total. New payments are blocked.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-5 flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
      <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />

      <div>
        <p className="font-semibold text-foreground">
          Not Paid
        </p>

        <p className="mt-1 text-sm text-muted-foreground">
          No payments have been recorded.
          Outstanding:
          {" "}
          <strong>
            {formatMoney(
              outstanding,
              currency,
            )}
          </strong>
        </p>
      </div>
    </div>
  );
}

/* ============================================================
   LIFECYCLE
============================================================ */

export function Lifecycle({
  document,
  paymentStatus,
}: {
  document: TrackingDocument;
  paymentStatus: PaymentStatus;
}) {
  const steps = [
    {
      label: "Created",
      complete: true,
      date: document.date,
    },
    {
      label: "Sent",
      complete:
        Boolean(
          document.sentDate,
        ),
      date:
        document.sentDate,
    },
    {
      label: "SAP Posted",
      complete:
        document.posted,
      date:
        document.posted
          ? "Posted"
          : undefined,
    },
    {
      label: "Payment",
      complete:
        paymentStatus ===
          "PARTIALLY_PAID" ||
        paymentStatus ===
          "PAID",
      date:
        paymentStatus ===
          "PARTIALLY_PAID"
          ? "Partial"
          : paymentStatus ===
              "PAID"
            ? "Paid"
            : undefined,
    },
    {
      label: "Paid",
      complete:
        paymentStatus ===
        "PAID",
      date:
        paymentStatus ===
        "PAID"
          ? "Complete"
          : undefined,
    },
  ];

  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-[650px] items-start">
        {steps.map(
          (step, index) => (
            <div
              key={step.label}
              className="flex flex-1 items-start"
            >
              <div className="flex flex-col items-center">
                <div
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-full border-2",
                    step.complete
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground/50",
                  )}
                >
                  {step.complete ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-border" />
                  )}
                </div>

                <span className="mt-2 text-xs font-medium text-muted-foreground">
                  {step.label}
                </span>

                {step.date && (
                  <span className="mt-0.5 text-[10px] text-muted-foreground/70">
                    {step.date}
                  </span>
                )}
              </div>

              {index <
                steps.length -
                  1 && (
                <div
                  className={cn(
                    "mt-4 h-0.5 flex-1",
                    steps[
                      index + 1
                    ].complete
                      ? "bg-primary"
                      : "bg-border",
                  )}
                />
              )}
            </div>
          ),
        )}
      </div>

      {document.rejectedDate && (
        <div className="mt-5 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <XCircle className="h-4 w-4" />

          Rejected on{" "}
          {formatDate(
            document.rejectedDate,
          )}

          {document.resubmittedDate && (
            <>
              {" "}
              · Resubmitted on{" "}
              {formatDate(
                document.resubmittedDate,
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   MONEY CARD
============================================================ */

export function MoneyCard({
  label,
  amount,
  currency,
  emphasis,
}: {
  label: string;
  amount: number;
  currency: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4",
        emphasis
          ? "border-emerald-500/30 bg-emerald-500/10"
          : "border-border bg-card",
      )}
    >
      <p className="text-xs font-medium text-muted-foreground">
        {label}
      </p>

      <p
        className={cn(
          "mt-2 text-xl font-semibold",
          emphasis
            ? "text-emerald-600"
            : "text-foreground",
        )}
      >
        {formatMoney(
          amount,
          currency,
        )}
      </p>
    </div>
  );
}

/* ============================================================
   DETAIL
============================================================ */

export function Detail({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground/70">
        {label}
      </p>

      <p className="mt-1 text-sm font-medium text-foreground">
        {value || "—"}
      </p>
    </div>
  );
}

/* ============================================================
   TRACKING DATE FIELD
============================================================ */

export function TrackingDateField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange?: (
    value: string,
  ) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Label className="text-sm font-medium text-muted-foreground">
        {label}
      </Label>

      <Input
        type="date"
        value={value}
        disabled={disabled}
        onChange={(event) =>
          onChange?.(
            event.target.value,
          )
        }
        className="w-44"
      />
    </div>
  );
}

/* ============================================================
   EDITABLE VALUE
============================================================ */

export function EditableValue({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (
    value: string,
  ) => void;
}) {
  const [localValue, setLocalValue] =
    useState(value);

  return (
    <div>
      <Label className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>

      <div className="mt-1 flex gap-2">
        <Input
          value={localValue}
          onChange={(event) =>
            setLocalValue(
              event.target.value,
            )
          }
          placeholder={`Enter ${label.toLowerCase()}`}
        />

        <Button aria-label="Confirm"
          size="icon"
          variant="outline"
          onClick={() =>
            onSave(localValue)
          }
        >
          <Check className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

/* ============================================================
   FORM FIELD
============================================================ */

export function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>

      <div className="mt-1">
        {children}
      </div>
    </div>
  );
}

/** Phones: the same document as TrackingRow, as a card (the table needs 1,050px). */
export function TrackingCard({
  document,
  selected,
  onSelect,
  onOpen,
}: {
  document: TrackingDocument;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const status = document.paid
    ? "Paid"
    : document.rejectedDate
      ? "Rejected"
      : document.posted
        ? "Awaiting Payment"
        : document.sentDate
          ? "Awaiting SAP"
          : "Created";
  return (
    <li className="flex items-stretch">
      <label className="flex items-center pl-4 pr-1">
        <input
          type="checkbox"
          checked={selected}
          onChange={onSelect}
          aria-label={`Select ${document.number}`}
          className="h-5 w-5 rounded border-border bg-background"
        />
      </label>
      <button type="button" onClick={onOpen} className="press flex min-w-0 flex-1 flex-col gap-1.5 p-4 text-left active:bg-muted/60">
        <span className="flex items-start justify-between gap-3">
          <span className="truncate font-medium">{document.number}</span>
          <span className="tabular shrink-0 font-semibold">{formatMoney(document.total, document.currency || "NGN")}</span>
        </span>
        <span className="flex items-center justify-between gap-3 text-label">
          <span className="min-w-0 truncate text-muted-foreground">{document.clientCode || document.clientName}</span>
          <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-caption font-medium", getStatusClasses(status))}>{status}</span>
        </span>
        <span className="text-caption text-muted-foreground">
          Sent {formatDate(document.sentDate)}{document.dueDate ? ` · due ${formatDate(document.dueDate)}` : ""}
        </span>
      </button>
    </li>
  );
}
