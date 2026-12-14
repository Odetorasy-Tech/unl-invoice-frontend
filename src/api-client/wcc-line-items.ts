import { useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";
import type { WccLineItem } from "./generated/api.schemas";

export type AssignPoPayload = {
  lineItemIds: number[];
  poNumber: string;
  serviceEntryNumber?: string;
};

// Bundles one or more line items from an already-saved WCC into a single
// purchase order / service entry (shared poNumber + serviceEntryNumber on
// every selected line).
export function useAssignWccLineItemPo(wccId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AssignPoPayload) =>
      customFetch<WccLineItem[]>(`/api/wccs/${wccId}/line-items/assign-po`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["wcc", wccId] });
    },
  });
}
