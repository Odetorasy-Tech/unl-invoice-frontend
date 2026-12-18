// Exchange rate per location (naira per 1 US dollar), with its history.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";

export type LocationExchangeRate = {
  rate: number | null;
  date: string | null;
  history: { rate: number; date: string; note: string; createdAt: string }[];
};

export function useLocationExchangeRate(locationId: number | null | undefined) {
  return useQuery({
    queryKey: ["location-exchange-rate", locationId],
    enabled: !!locationId,
    queryFn: () => customFetch<LocationExchangeRate>(`/api/locations/${locationId}/exchange-rate`),
  });
}

export function useSetLocationExchangeRate(locationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { rate: number; effectiveDate?: string | null; note?: string }) =>
      customFetch<LocationExchangeRate>(`/api/locations/${locationId}/exchange-rate`, {
        method: "POST",
        body: JSON.stringify(b),
      }),
    onSuccess: (data) => qc.setQueryData(["location-exchange-rate", locationId], data),
  });
}

/** Same maths as the server (api/lib/wcc_currency.py). */
export function splitAmounts(value: number, valueCurrency: "USD" | "NGN", splitPercent: number, rate: number | null) {
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const pct = splitPercent || 0;
  const own = r2((value * (100 - pct)) / 100);
  const part = (value * pct) / 100;
  const converted = pct && rate ? r2(valueCurrency === "USD" ? part * rate : part / rate) : 0;
  return valueCurrency === "USD" ? { USD: own, NGN: converted } : { NGN: own, USD: converted };
}
