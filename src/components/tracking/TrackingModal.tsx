import { useMemo } from "react";
import { AlertCircle, CreditCard, Loader2, Plus, X } from "lucide-react";
import { type Invoice, type Client, type DebitNote, useCreateInvoicePayment, useListInvoicePayments, useCreateLocationInvoicePayment, useListLocationInvoicePayments, useCreateDebitNotePayment, useListDebitNotePayments } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { type Payment, type PaymentForm, type TrackingDocument, emptyPaymentForm, formatDate, formatMoney, getLifecycleStatus, getPaymentTotals, getStatusClasses, safeNumber } from "@/components/tracking/model";
import { Detail, DocumentTypeIcon, EditableValue, FormField, Lifecycle, MoneyCard, PaymentStatusBanner, TrackingDateField } from "@/components/tracking/parts";

/* ============================================================
   TRACKING MODAL
============================================================ */

export function TrackingModal({
  document,
  onClose,
  onSaveTracking,
  savingTracking,
  showPaymentForm,
  setShowPaymentForm,
  paymentForm,
  setPaymentForm,
}: {
  document: TrackingDocument;
  onClose: () => void;
  onSaveTracking: (
    data: any,
  ) => Promise<void>;
  savingTracking: boolean;
  showPaymentForm: boolean;
  setShowPaymentForm: (
    value: boolean,
  ) => void;
  paymentForm: PaymentForm;
  setPaymentForm: React.Dispatch<
    React.SetStateAction<PaymentForm>
  >;
}) {
  /* ==========================================================
     PAYMENT HOOKS
  ========================================================== */

  const invoicePayments =
    useListInvoicePayments(
      document.type ===
        "invoice"
        ? document.id
        : 0,
      {
        query: {
          queryKey: [
            "invoicePayments",
            document.id,
          ],
          enabled:
            document.type ===
            "invoice",
        },
      },
    );

  const locationPayments =
    useListLocationInvoicePayments(
      document.type ===
        "location_invoice"
        ? document.id
        : 0,
      {
        query: {
          queryKey: [
            "locationInvoicePayments",
            document.id,
          ],
          enabled:
            document.type ===
            "location_invoice",
        },
      },
    );

  const debitNotePayments =
    useListDebitNotePayments(
      document.type ===
        "debit_note"
        ? document.id
        : 0,
      {
        query: {
          queryKey: [
            "debitNotePayments",
            document.id,
          ],
          enabled:
            document.type ===
            "debit_note",
        },
      },
    );

  const createInvoicePayment =
    useCreateInvoicePayment();

  const createLocationPayment =
    useCreateLocationInvoicePayment();

  const createDebitNotePayment =
    useCreateDebitNotePayment();

  /* ==========================================================
     PAYMENT DATA
  ========================================================== */

  const payments = useMemo<Payment[]>(
    () => {
      if (
        document.type ===
        "invoice"
      ) {
        return (
          (invoicePayments.data ??
            []) as Payment[]
        );
      }

      if (
        document.type ===
        "location_invoice"
      ) {
        return (
          (locationPayments.data ??
            []) as Payment[]
        );
      }

      return (
        (debitNotePayments.data ??
          []) as Payment[]
      );
    },
    [
      document.type,
      invoicePayments.data,
      locationPayments.data,
      debitNotePayments.data,
    ],
  );

  const paymentTotals =
    getPaymentTotals(
      document.total,
      payments,
    );

  /* ==========================================================
     ADD PAYMENT
  ========================================================== */

  async function handleAddPayment() {
    const grossAmount =
      safeNumber(
        paymentForm.grossAmount,
      );

    if (
      !Number.isFinite(
        grossAmount,
      ) ||
      grossAmount <= 0
    ) {
      toast.error(
        "Enter a valid gross payment amount.",
      );

      return;
    }

    const outstanding =
      paymentTotals.outstanding;

    if (
      grossAmount >
      outstanding + 0.01
    ) {
      toast.error(
        `Payment exceeds the outstanding amount by ${formatMoney(
          grossAmount -
            outstanding,
          document.currency,
        )}. Maximum allowed is ${formatMoney(
          outstanding,
          document.currency,
        )}.`,
      );

      return;
    }

    const data = {
      paymentDate:
        paymentForm.paymentDate,

      grossAmount,

      vatDeducted:
        paymentForm.vatDeducted
          ? safeNumber(
              paymentForm.vatDeducted,
            )
          : null,

      whtAmount:
        paymentForm.whtAmount
          ? safeNumber(
              paymentForm.whtAmount,
            )
          : null,

      ncdAmount:
        paymentForm.ncdAmount
          ? safeNumber(
              paymentForm.ncdAmount,
            )
          : null,

      cabotageTaxAmount:
        paymentForm.cabotageTaxAmount
          ? safeNumber(
              paymentForm.cabotageTaxAmount,
            )
          : null,

      bankCharges:
        paymentForm.bankCharges
          ? safeNumber(
              paymentForm.bankCharges,
            )
          : null,

      netAmountReceived:
        paymentForm.netAmountReceived
          ? safeNumber(
              paymentForm.netAmountReceived,
            )
          : grossAmount,

      reference:
        paymentForm.reference ||
        null,
    };

    try {
      if (
        document.type ===
        "invoice"
      ) {
        await createInvoicePayment.mutateAsync(
          {
            id:
              document.id,
            data,
          },
        );
      } else if (
        document.type ===
        "location_invoice"
      ) {
        await createLocationPayment.mutateAsync(
          {
            id:
              document.id,
            data,
          },
        );
      } else {
        await createDebitNotePayment.mutateAsync(
          {
            id:
              document.id,
            data,
          },
        );
      }

      const newTotalPaid =
        paymentTotals.totalPaid +
        grossAmount;

      if (
        Math.abs(
          newTotalPaid -
            document.total,
        ) < 0.01
      ) {
        if (
          document.type ===
          "invoice"
        ) {
          await onSaveTracking({
            paid: true,
          });
        } else if (
          document.type ===
          "location_invoice"
        ) {
          await onSaveTracking({
            paid: true,
          });
        } else {
          await onSaveTracking({
            paid: true,
            paidDate:
              paymentForm.paymentDate,
          });
        }
      }

      toast.success(
        "Payment recorded successfully.",
      );

      setPaymentForm(
        emptyPaymentForm,
      );

      setShowPaymentForm(false);

      await Promise.all([
        invoicePayments.refetch(),
        locationPayments.refetch(),
        debitNotePayments.refetch(),
      ]);
    } catch (error) {
      console.error(error);

      toast.error(
        "Failed to record payment.",
      );
    }
  }

  /* ==========================================================
     PAYMENT INPUT VALIDATION
  ========================================================== */

  const enteredPayment =
    safeNumber(
      paymentForm.grossAmount,
    );

  const paymentWouldExceed =
    enteredPayment >
    paymentTotals.outstanding +
      0.01;

  const paymentRemaining =
    Math.max(
      0,
      paymentTotals.outstanding -
        enteredPayment,
    );

  /* ==========================================================
     MODAL
  ========================================================== */

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (
          event.target ===
          event.currentTarget
        ) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        {/* ====================================================
            MODAL HEADER
        ==================================================== */}

        <div className="border-b border-border bg-card px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <DocumentTypeIcon
                type={document.type}
              />

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold text-foreground">
                    {document.number}
                  </h2>

                  <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">
                    {document.type ===
                      "invoice" &&
                      "Invoice"}

                    {document.type ===
                      "location_invoice" &&
                      "Location Invoice"}

                    {document.type ===
                      "debit_note" &&
                      "Debit Note"}
                  </span>
                </div>

                <p className="mt-1 text-sm text-muted-foreground">
                  {document.clientName}

                  {document.clientCode &&
                    ` · ${document.clientCode}`}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="rounded-lg p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* ====================================================
            MODAL CONTENT
        ==================================================== */}

        <div className="flex-1 overflow-y-auto bg-background p-6">
          {/* ==================================================
              PAYMENT SUMMARY
          ================================================== */}

          <div className="mb-6 grid grid-cols-1 gap-3 md:grid-cols-3">
            <MoneyCard
              label="Invoice Total"
              amount={
                document.total
              }
              currency={
                document.currency
              }
            />

            <MoneyCard
              label="Total Paid"
              amount={
                paymentTotals.totalPaid
              }
              currency={
                document.currency
              }
              emphasis={
                paymentTotals.status ===
                "PAID"
              }
            />

            <MoneyCard
              label="Outstanding"
              amount={
                paymentTotals.outstanding
              }
              currency={
                document.currency
              }
              emphasis={
                paymentTotals.outstanding >
                0
              }
            />
          </div>

          {/* ==================================================
              STATUS
          ================================================== */}

          <div className="mb-6 rounded-xl border border-border bg-card p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-foreground">
                  Current Status
                </h3>

                <p className="mt-1 text-xs text-muted-foreground">
                  Calculated from the document
                  lifecycle and payment history.
                </p>
              </div>

              <span
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium",
                  getStatusClasses(
                    getLifecycleStatus(
                      document,
                      paymentTotals.status,
                    ),
                  ),
                )}
              >
                {getLifecycleStatus(
                  document,
                  paymentTotals.status,
                )}
              </span>
            </div>

            <Lifecycle
              document={document}
              paymentStatus={
                paymentTotals.status
              }
            />
          </div>

          {/* ==================================================
              DOCUMENT DETAILS
          ================================================== */}

          <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-4 font-semibold text-foreground">
                Document Details
              </h3>

              <div className="grid grid-cols-2 gap-4">
                <Detail
                  label="Document Number"
                  value={
                    document.number
                  }
                />

                <Detail
                  label="Document Date"
                  value={formatDate(
                    document.date,
                  )}
                />

                <Detail
                  label="Client"
                  value={
                    document.clientName
                  }
                />

                <Detail
                  label="Currency"
                  value={
                    document.currency
                  }
                />

                <Detail
                  label="Total"
                  value={formatMoney(
                    document.total,
                    document.currency,
                  )}
                />

                {document.locationName && (
                  <Detail
                    label="Location"
                    value={
                      document.locationName
                    }
                  />
                )}

                {document.locationKind && (
                  <Detail
                    label="Type"
                    value={
                      document.locationKind
                    }
                  />
                )}

                {document.description && (
                  <div className="col-span-2">
                    <Detail
                      label="Description"
                      value={
                        document.description
                      }
                    />
                  </div>
                )}
              </div>
            </div>

            {/* ==================================================
                TRACKING
            ================================================== */}

            <div className="rounded-xl border border-border bg-card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-semibold text-foreground">
                  Tracking
                </h3>

                {savingTracking && (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground/70" />
                )}
              </div>

              <div className="space-y-4">
                <TrackingDateField
                  label="Sent Date"
                  value={
                    document.sentDate
                      ? document.sentDate.slice(
                          0,
                          10,
                        )
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      sentDate:
                        value ||
                        null,
                    })
                  }
                />

                {document.type !==
                  "debit_note" && (
                  <TrackingDateField
                    label="Due Date"
                    value={
                      document.dueDate
                        ? document.dueDate.slice(
                            0,
                            10,
                          )
                        : ""
                    }
                    disabled
                  />
                )}

                <TrackingDateField
                  label="Rejected Date"
                  value={
                    document.rejectedDate
                      ? document.rejectedDate.slice(
                          0,
                          10,
                        )
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      rejectedDate:
                        value ||
                        null,
                    })
                  }
                />

                <TrackingDateField
                  label="Resubmitted Date"
                  value={
                    document.resubmittedDate
                      ? document.resubmittedDate.slice(
                          0,
                          10,
                        )
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      resubmittedDate:
                        value ||
                        null,
                    })
                  }
                />

                {document.type !==
                  "debit_note" && (
                  <div className="flex items-center justify-between rounded-lg border border-border p-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        SAP Posted
                      </p>

                      <p className="text-xs text-muted-foreground">
                        Has the document been posted
                        into SAP?
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={
                        savingTracking
                      }
                      onClick={() =>
                        onSaveTracking({
                          posted:
                            !document.posted,
                        })
                      }
                      className={cn(
                        "relative h-6 w-11 rounded-full transition",
                        document.posted
                          ? "bg-emerald-500"
                          : "bg-muted",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition",
                          document.posted
                            ? "left-5"
                            : "left-0.5",
                        )}
                      />
                    </button>
                  </div>
                )}

                <TrackingDateField
                  label="Paid Date"
                  value={
                    document.type ===
                    "debit_note"
                      ? (
                          document.original as DebitNote
                        ).paidDate
                          ?.slice(
                            0,
                            10,
                          ) ?? ""
                      : ""
                  }
                  onChange={(
                    value,
                  ) =>
                    onSaveTracking({
                      paid:
                        Boolean(
                          value,
                        ),
                      paidDate:
                        value ||
                        null,
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* ==================================================
              SAP
          ================================================== */}

          {document.type ===
            "invoice" && (
            <div className="mb-6 rounded-xl border border-border bg-card p-5">
              <h3 className="mb-4 font-semibold text-foreground">
                SAP Information
              </h3>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <EditableValue
                  label="SAP Sales Order"
                  value={
                    document.sapSalesOrderNumber ??
                    ""
                  }
                  onSave={(
                    value,
                  ) =>
                    onSaveTracking({
                      sapSalesOrderNumber:
                        value ||
                        null,
                    })
                  }
                />

                <EditableValue
                  label="SAP Invoice Number"
                  value={
                    document.sapInvoiceNumber ??
                    ""
                  }
                  onSave={(
                    value,
                  ) =>
                    onSaveTracking({
                      sapInvoiceNumber:
                        value ||
                        null,
                    })
                  }
                />

                <EditableValue
                  label="Payment Advice Number"
                  value={
                    document.paymentAdviceNumber ??
                    ""
                  }
                  onSave={(
                    value,
                  ) =>
                    onSaveTracking({
                      paymentAdviceNumber:
                        value ||
                        null,
                    })
                  }
                />
              </div>
            </div>
          )}

          {/* ==================================================
              LOCATION / DEBIT PAYMENT ADVICE
          ================================================== */}

          {document.type !==
            "invoice" && (
            <div className="mb-6 rounded-xl border border-border bg-card p-5">
              <h3 className="mb-4 font-semibold text-foreground">
                Payment Advice
              </h3>

              <EditableValue
                label="Payment Advice Number"
                value={
                  document.paymentAdviceNumber ??
                  ""
                }
                onSave={(
                  value,
                ) =>
                  onSaveTracking({
                    paymentAdviceNumber:
                      value ||
                      null,
                  })
                }
              />
            </div>
          )}

          {/* ==================================================
              PAYMENT HISTORY
          ================================================== */}

          <div className="rounded-xl border border-border bg-card p-5">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-semibold text-foreground">
                  Payment History
                </h3>

                <p className="mt-1 text-xs text-muted-foreground">
                  Gross payment amounts are used
                  to determine the outstanding balance.
                </p>
              </div>

              {paymentTotals.outstanding >
                0 && (
                <Button
                  size="sm"
                  onClick={() => {
                    setPaymentForm(
                      {
                        ...emptyPaymentForm,
                        grossAmount:
                          paymentTotals.outstanding.toFixed(
                            2,
                          ),
                      },
                    );

                    setShowPaymentForm(
                      true,
                    );
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Record Payment
                </Button>
              )}
            </div>

            {/* ==================================================
                PAYMENT STATUS BANNER
            ================================================== */}

            <PaymentStatusBanner
              status={
                paymentTotals.status
              }
              totalPaid={
                paymentTotals.totalPaid
              }
              outstanding={
                paymentTotals.outstanding
              }
              total={
                document.total
              }
              currency={
                document.currency
              }
            />

            {/* ==================================================
                ADD PAYMENT
            ================================================== */}

            {showPaymentForm && (
              <div className="mb-5 rounded-xl border border-border bg-muted/30 p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h4 className="font-semibold text-foreground">
                      Record Payment
                    </h4>

                    <p className="mt-1 text-xs text-muted-foreground">
                      Maximum allowed:
                      {" "}
                      <strong>
                        {formatMoney(
                          paymentTotals.outstanding,
                          document.currency,
                        )}
                      </strong>
                    </p>
                  </div>

                  <button
                    onClick={() =>
                      setShowPaymentForm(
                        false,
                      )
                    }
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-background hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <FormField
                    label="Payment Date"
                  >
                    <Input
                      type="date"
                      value={
                        paymentForm.paymentDate
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            paymentDate:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Gross Amount"
                  >
                    <Input
                      type="number"
                      min="0"
                      max={
                        paymentTotals.outstanding
                      }
                      step="0.01"
                      value={
                        paymentForm.grossAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            grossAmount:
                              event.target.value,
                          }),
                        )
                      }
                      className={cn(
                        paymentWouldExceed &&
                          "border-destructive focus-visible:ring-destructive",
                      )}
                    />

                    {paymentWouldExceed && (
                      <p className="mt-1 text-xs font-medium text-destructive">
                        Cannot exceed{" "}
                        {formatMoney(
                          paymentTotals.outstanding,
                          document.currency,
                        )}
                        .
                      </p>
                    )}
                  </FormField>

                  <FormField
                    label="Net Amount Received"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.netAmountReceived
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            netAmountReceived:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="VAT Deducted"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.vatDeducted
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            vatDeducted:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="WHT Amount"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.whtAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            whtAmount:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="NCD Amount"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.ncdAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            ncdAmount:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Cabotage Tax"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.cabotageTaxAmount
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            cabotageTaxAmount:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Bank Charges"
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={
                        paymentForm.bankCharges
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            bankCharges:
                              event.target.value,
                          }),
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Reference"
                  >
                    <Input
                      value={
                        paymentForm.reference
                      }
                      onChange={(
                        event,
                      ) =>
                        setPaymentForm(
                          (current) => ({
                            ...current,
                            reference:
                              event.target.value,
                          }),
                        )
                      }
                      placeholder="Payment reference"
                    />
                  </FormField>
                </div>

                {/* ==============================================
                    REMAINING PREVIEW
                ============================================== */}

                <div
                  className={cn(
                    "mt-4 rounded-lg border p-4",
                    paymentWouldExceed
                      ? "border-destructive/30 bg-destructive/10"
                      : "border-border bg-card",
                  )}
                >
                  <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted-foreground">
                      Outstanding before payment
                    </span>

                    <strong>
                      {formatMoney(
                        paymentTotals.outstanding,
                        document.currency,
                      )}
                    </strong>
                  </div>

                  <div className="mt-2 flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted-foreground">
                      This payment
                    </span>

                    <strong>
                      {formatMoney(
                        enteredPayment,
                        document.currency,
                      )}
                    </strong>
                  </div>

                  <div className="mt-2 flex flex-col gap-2 border-t border-border pt-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span className="font-medium text-foreground">
                      Remaining after payment
                    </span>

                    <strong
                      className={cn(
                        paymentWouldExceed
                          ? "text-destructive"
                          : "text-foreground",
                      )}
                    >
                      {formatMoney(
                        paymentWouldExceed
                          ? 0
                          : paymentRemaining,
                        document.currency,
                      )}
                    </strong>
                  </div>

                  {paymentWouldExceed && (
                    <div className="mt-3 flex items-start gap-2 text-xs font-medium text-destructive">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />

                      <span>
                        This payment cannot be
                        recorded because it would
                        exceed the document total.
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setShowPaymentForm(
                        false,
                      )
                    }
                  >
                    Cancel
                  </Button>

                  <Button
                    disabled={
                      paymentWouldExceed ||
                      enteredPayment <= 0 ||
                      createInvoicePayment.isPending ||
                      createLocationPayment.isPending ||
                      createDebitNotePayment.isPending
                    }
                    onClick={
                      handleAddPayment
                    }
                  >
                    {(
                      createInvoicePayment.isPending ||
                      createLocationPayment.isPending ||
                      createDebitNotePayment.isPending
                    ) && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}

                    Record Payment
                  </Button>
                </div>
              </div>
            )}

            {/* ==================================================
                PAYMENT TABLE
            ================================================== */}

            {payments.length ===
            0 ? (
              <div className="rounded-xl border border-dashed border-border py-10 text-center">
                <CreditCard className="mx-auto mb-3 h-7 w-7 text-muted-foreground/50" />

                <p className="font-medium text-foreground">
                  No payments recorded
                </p>

                <p className="mt-1 text-xs text-muted-foreground">
                  This document is currently
                  not paid.
                </p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-3">
                        Date
                      </th>

                      <th className="px-4 py-3">
                        Gross
                      </th>

                      <th className="px-4 py-3">
                        Net Received
                      </th>

                      <th className="px-4 py-3">
                        Reference
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-border/50">
                    {payments.map(
                      (payment) => (
                        <tr
                          key={
                            payment.id
                          }
                        >
                          <td className="px-4 py-3 text-muted-foreground">
                            {formatDate(
                              payment.paymentDate,
                            )}
                          </td>

                          <td className="px-4 py-3 font-medium text-foreground">
                            {formatMoney(
                              safeNumber(
                                payment.grossAmount,
                              ),
                              document.currency,
                            )}
                          </td>

                          <td className="px-4 py-3 text-muted-foreground">
                            {formatMoney(
                              safeNumber(
                                payment.netAmountReceived,
                              ),
                              document.currency,
                            )}
                          </td>

                          <td className="px-4 py-3 text-muted-foreground">
                            {payment.reference ??
                              "—"}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* ====================================================
            FOOTER
        ==================================================== */}

        <div className="flex items-center justify-between border-t border-border bg-card px-6 py-4">
          <div className="text-xs text-muted-foreground">
            Last updated{" "}
            {formatDate(
              (
                document.original as any
              ).updatedAt ??
                (
                  document.original as any
                ).createdAt,
            )}
          </div>

          <Button
            variant="outline"
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
