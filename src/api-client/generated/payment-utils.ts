import {
  useMutation,
  useQuery,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
} from "@tanstack/react-query";

import { customFetch } from "../custom-fetch";

import type {
  AssignWccLineItemsPoBody,
  CreateDebitNotePaymentBody,
  CreateInvoicePaymentBody,
  CreateLocationInvoicePaymentBody,
  DebitNote,
  DebitNotePayment,
  Invoice,
  InvoicePayment,
  LocationInvoicePayment,
  UpdateWccInvoicingSourceBody,
  WccLineItem,
} from "./api.schemas";


// ============================================================
// TYPES
// ============================================================

type ErrorResponse = Error;

type MutationContext = unknown;


// ============================================================
// NORMAL INVOICE PAYMENTS
// ============================================================

export const getCreateInvoicePaymentUrl = (id: number) =>
  `/api/invoices/${id}/payments`;

export const createInvoicePayment = async (
  id: number,
  data: CreateInvoicePaymentBody,
  options?: RequestInit,
): Promise<InvoicePayment> => {
  return customFetch<InvoicePayment>(
    getCreateInvoicePaymentUrl(id),
    {
      ...options,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useCreateInvoicePayment = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      InvoicePayment,
      TError,
      {
        id: number;
        data: CreateInvoicePaymentBody;
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  InvoicePayment,
  TError,
  {
    id: number;
    data: CreateInvoicePaymentBody;
  },
  TContext
> => {
  return useMutation({
    mutationFn: ({ id, data }) =>
      createInvoicePayment(id, data, options?.request),
    ...options?.mutation,
  });
};


// ============================================================
// NORMAL INVOICE PAYMENT HISTORY
// ============================================================

export const getListInvoicePaymentsUrl = (id: number) =>
  `/api/invoices/${id}/payments`;

export const listInvoicePayments = async (
  id: number,
  options?: RequestInit,
): Promise<InvoicePayment[]> => {
  return customFetch<InvoicePayment[]>(
    getListInvoicePaymentsUrl(id),
    {
      ...options,
      method: "GET",
    },
  );
};

export const getListInvoicePaymentsQueryKey = (id: number) =>
  ["/api/invoices", id, "payments"] as const;

export const useListInvoicePayments = <
  TData = InvoicePayment[],
  TError = ErrorResponse,
>(
  id: number,
  options?: {
    query?: UseQueryOptions<
      InvoicePayment[],
      TError,
      TData
    >;
    request?: RequestInit;
  },
): UseQueryResult<TData, TError> & {
  queryKey: ReturnType<typeof getListInvoicePaymentsQueryKey>;
} => {
  const queryKey = getListInvoicePaymentsQueryKey(id);

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      listInvoicePayments(id, {
        signal,
        ...options?.request,
      }),
    enabled: id !== null && id !== undefined,
    ...options?.query,
  });

  return Object.assign(query, { queryKey });
};


// ============================================================
// NORMAL INVOICE TRACKING
// ============================================================

export const getUpdateInvoiceTrackingUrl = (id: number) =>
  `/api/invoices/${id}/tracking`;

export const updateInvoiceTracking = async (
  id: number,
  data: Partial<{
    sentDate: string | null;
    rejectedDate: string | null;
    resubmittedDate: string | null;
    posted: boolean | null;
    sapSalesOrderNumber: string | null;
    sapInvoiceNumber: string | null;
    paid: boolean | null;
    paymentAdviceNumber: string | null;
  }>,
  options?: RequestInit,
): Promise<Invoice> => {
  return customFetch<Invoice>(
    getUpdateInvoiceTrackingUrl(id),
    {
      ...options,
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useUpdateInvoiceTracking = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      Invoice,
      TError,
      {
        id: number;
        data: Partial<{
          sentDate: string | null;
          rejectedDate: string | null;
          resubmittedDate: string | null;
          posted: boolean | null;
          sapSalesOrderNumber: string | null;
          sapInvoiceNumber: string | null;
          paid: boolean | null;
          paymentAdviceNumber: string | null;
        }>;
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  Invoice,
  TError,
  {
    id: number;
    data: Partial<{
      sentDate: string | null;
      rejectedDate: string | null;
      resubmittedDate: string | null;
      posted: boolean | null;
      sapSalesOrderNumber: string | null;
      sapInvoiceNumber: string | null;
      paid: boolean | null;
      paymentAdviceNumber: string | null;
    }>;
  },
  TContext
> => {
  return useMutation({
    mutationFn: ({ id, data }) =>
      updateInvoiceTracking(id, data, options?.request),
    ...options?.mutation,
  });
};


// ============================================================
// BULK INVOICE PAYMENT
// ============================================================

export const bulkPaymentInvoices = async (
  data: {
    invoiceIds: number[];
    paymentAdviceNumber: string;
  },
  options?: RequestInit,
): Promise<{
  updated: number;
}> => {
  return customFetch<{ updated: number }>(
    "/api/invoices/bulk-payment",
    {
      ...options,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useBulkPaymentInvoices = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      { updated: number },
      TError,
      {
        invoiceIds: number[];
        paymentAdviceNumber: string;
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  { updated: number },
  TError,
  {
    invoiceIds: number[];
    paymentAdviceNumber: string;
  },
  TContext
> => {
  return useMutation({
    mutationFn: (data) =>
      bulkPaymentInvoices(data, options?.request),
    ...options?.mutation,
  });
};


// ============================================================
// LOCATION INVOICE PAYMENTS
// ============================================================

export const getCreateLocationInvoicePaymentUrl = (
  id: number,
) => `/api/location-invoices/${id}/payments`;

export const createLocationInvoicePayment = async (
  id: number,
  data: CreateLocationInvoicePaymentBody,
  options?: RequestInit,
): Promise<LocationInvoicePayment> => {
  return customFetch<LocationInvoicePayment>(
    getCreateLocationInvoicePaymentUrl(id),
    {
      ...options,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useCreateLocationInvoicePayment = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      LocationInvoicePayment,
      TError,
      {
        id: number;
        data: CreateLocationInvoicePaymentBody;
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  LocationInvoicePayment,
  TError,
  {
    id: number;
    data: CreateLocationInvoicePaymentBody;
  },
  TContext
> => {
  return useMutation({
    mutationFn: ({ id, data }) =>
      createLocationInvoicePayment(
        id,
        data,
        options?.request,
      ),
    ...options?.mutation,
  });
};


// ============================================================
// LOCATION INVOICE PAYMENT HISTORY
// ============================================================

export const getListLocationInvoicePaymentsUrl = (
  id: number,
) => `/api/location-invoices/${id}/payments`;

export const listLocationInvoicePayments = async (
  id: number,
  options?: RequestInit,
): Promise<LocationInvoicePayment[]> => {
  return customFetch<LocationInvoicePayment[]>(
    getListLocationInvoicePaymentsUrl(id),
    {
      ...options,
      method: "GET",
    },
  );
};

export const getListLocationInvoicePaymentsQueryKey = (
  id: number,
) => ["/api/location-invoices", id, "payments"] as const;

export const useListLocationInvoicePayments = <
  TData = LocationInvoicePayment[],
  TError = ErrorResponse,
>(
  id: number,
  options?: {
    query?: UseQueryOptions<
      LocationInvoicePayment[],
      TError,
      TData
    >;
    request?: RequestInit;
  },
): UseQueryResult<TData, TError> & {
  queryKey: ReturnType<
    typeof getListLocationInvoicePaymentsQueryKey
  >;
} => {
  const queryKey =
    getListLocationInvoicePaymentsQueryKey(id);

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      listLocationInvoicePayments(id, {
        signal,
        ...options?.request,
      }),
    enabled: id !== null && id !== undefined,
    ...options?.query,
  });

  return Object.assign(query, { queryKey });
};


// ============================================================
// DEBIT NOTE PAYMENTS
// ============================================================

export const getCreateDebitNotePaymentUrl = (id: number) =>
  `/api/debit-notes/${id}/payments`;

export const createDebitNotePayment = async (
  id: number,
  data: CreateDebitNotePaymentBody,
  options?: RequestInit,
): Promise<DebitNotePayment> => {
  return customFetch<DebitNotePayment>(
    getCreateDebitNotePaymentUrl(id),
    {
      ...options,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useCreateDebitNotePayment = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      DebitNotePayment,
      TError,
      {
        id: number;
        data: CreateDebitNotePaymentBody;
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  DebitNotePayment,
  TError,
  {
    id: number;
    data: CreateDebitNotePaymentBody;
  },
  TContext
> => {
  return useMutation({
    mutationFn: ({ id, data }) =>
      createDebitNotePayment(id, data, options?.request),
    ...options?.mutation,
  });
};


// ============================================================
// DEBIT NOTE PAYMENT HISTORY
// ============================================================

export const getListDebitNotePaymentsUrl = (id: number) =>
  `/api/debit-notes/${id}/payments`;

export const listDebitNotePayments = async (
  id: number,
  options?: RequestInit,
): Promise<DebitNotePayment[]> => {
  return customFetch<DebitNotePayment[]>(
    getListDebitNotePaymentsUrl(id),
    {
      ...options,
      method: "GET",
    },
  );
};

export const getListDebitNotePaymentsQueryKey = (id: number) =>
  ["/api/debit-notes", id, "payments"] as const;

export const useListDebitNotePayments = <
  TData = DebitNotePayment[],
  TError = ErrorResponse,
>(
  id: number,
  options?: {
    query?: UseQueryOptions<
      DebitNotePayment[],
      TError,
      TData
    >;
    request?: RequestInit;
  },
): UseQueryResult<TData, TError> & {
  queryKey: ReturnType<typeof getListDebitNotePaymentsQueryKey>;
} => {
  const queryKey = getListDebitNotePaymentsQueryKey(id);

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      listDebitNotePayments(id, {
        signal,
        ...options?.request,
      }),
    enabled: id !== null && id !== undefined,
    ...options?.query,
  });

  return Object.assign(query, { queryKey });
};


// ============================================================
// DEBIT NOTE TRACKING
// ============================================================

export const getUpdateDebitNoteTrackingUrl = (id: number) =>
  `/api/debit-notes/${id}/tracking`;

export const updateDebitNoteTracking = async (
  id: number,
  data: {
    sentDate?: string | null;
    rejectedDate?: string | null;
    resubmittedDate?: string | null;
    paid?: boolean | null;
    paidDate?: string | null;
  },
  options?: RequestInit,
): Promise<DebitNote> => {
  return customFetch<DebitNote>(
    getUpdateDebitNoteTrackingUrl(id),
    {
      ...options,
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useUpdateDebitNoteTracking = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      DebitNote,
      TError,
      {
        id: number;
        data: {
          sentDate?: string | null;
          rejectedDate?: string | null;
          resubmittedDate?: string | null;
          paid?: boolean | null;
          paidDate?: string | null;
        };
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  DebitNote,
  TError,
  {
    id: number;
    data: {
      sentDate?: string | null;
      rejectedDate?: string | null;
      resubmittedDate?: string | null;
      paid?: boolean | null;
      paidDate?: string | null;
    };
  },
  TContext
> => {
  return useMutation({
    mutationFn: ({ id, data }) =>
      updateDebitNoteTracking(id, data, options?.request),
    ...options?.mutation,
  });
};


// ============================================================
// WCC — INVOICING SOURCE
// ============================================================

export const getUpdateWccInvoicingSourceUrl = (
  id: number,
) => `/api/wccs/${id}/invoicing-source`;

export const updateWccInvoicingSource = async (
  id: number,
  data: UpdateWccInvoicingSourceBody,
  options?: RequestInit,
): Promise<unknown> => {
  return customFetch<unknown>(
    getUpdateWccInvoicingSourceUrl(id),
    {
      ...options,
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useUpdateWccInvoicingSource = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      unknown,
      TError,
      {
        id: number;
        data: UpdateWccInvoicingSourceBody;
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  unknown,
  TError,
  {
    id: number;
    data: UpdateWccInvoicingSourceBody;
  },
  TContext
> => {
  return useMutation({
    mutationFn: ({ id, data }) =>
      updateWccInvoicingSource(id, data, options?.request),
    ...options?.mutation,
  });
};


// ============================================================
// WCC — ASSIGN PO TO LINE ITEMS
// ============================================================

export const getAssignWccLineItemsPoUrl = (id: number) =>
  `/api/wccs/${id}/line-items/assign-po`;

export const assignWccLineItemsPo = async (
  id: number,
  data: AssignWccLineItemsPoBody,
  options?: RequestInit,
): Promise<WccLineItem[]> => {
  return customFetch<WccLineItem[]>(
    getAssignWccLineItemsPoUrl(id),
    {
      ...options,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      body: JSON.stringify(data),
    },
  );
};

export const useAssignWccLineItemsPo = <
  TError = ErrorResponse,
  TContext = MutationContext,
>(
  options?: {
    mutation?: UseMutationOptions<
      WccLineItem[],
      TError,
      {
        id: number;
        data: AssignWccLineItemsPoBody;
      },
      TContext
    >;
    request?: RequestInit;
  },
): UseMutationResult<
  WccLineItem[],
  TError,
  {
    id: number;
    data: AssignWccLineItemsPoBody;
  },
  TContext
> => {
  return useMutation({
    mutationFn: ({ id, data }) =>
      assignWccLineItemsPo(id, data, options?.request),
    ...options?.mutation,
  });
};