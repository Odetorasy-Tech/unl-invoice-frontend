// Location + currency split of a WCC: the value is in one currency; part of it can be paid in the other
// at an exchange rate (naira per dollar). The rate starts on the location's (default) and can be changed
// for this WCC. Same maths as the server.
import { useEffect } from "react";
import { useLocationExchangeRate, splitAmounts } from "@/api-client";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type WccCurrencyValue = {
  /** BOTH = dual currency: USD and NGN as on the lines, no split */
  valueCurrency: "USD" | "NGN" | "BOTH";
  splitEnabled: boolean;
  splitPercent: string;
  /** a rate typed for this WCC; "" = use the default (saved or location rate) */
  rateOverride?: string;
};

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function WccCurrencyFields({
  locations,
  locationId,
  onLocationChange,
  showLocationPicker,
  value,
  onChange,
  totalUsd,
  totalNgn,
  savedRate,
  savedRateDate,
  useCurrentRate,
  onUseCurrentRate,
}: {
  locations: { id: number; name: string; wccWellName?: string | null }[];
  locationId: number | null;
  onLocationChange?: (id: number) => void;
  showLocationPicker: boolean;
  value: WccCurrencyValue;
  onChange: (v: WccCurrencyValue) => void;
  totalUsd: number;
  totalNgn: number;
  /** editing: the rate saved on the WCC */
  savedRate?: number | null;
  savedRateDate?: string | null;
  useCurrentRate?: boolean;
  onUseCurrentRate?: (on: boolean) => void;
}) {
  const { data: locRate } = useLocationExchangeRate(locationId);
  const dual = value.valueCurrency === "BOTH";
  // lines with amounts in both currencies make it a dual-currency WCC; one currency only makes it single
  useEffect(() => {
    const hasUsd = totalUsd > 0, hasNgn = totalNgn > 0;
    if (hasUsd && hasNgn && !dual) onChange({ ...value, valueCurrency: "BOTH", splitEnabled: false });
    else if (dual && hasUsd !== hasNgn) onChange({ ...value, valueCurrency: hasUsd ? "USD" : "NGN" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalUsd > 0, totalNgn > 0]);
  const other = value.valueCurrency === "USD" ? "NGN" : "USD";
  const pct = Number(value.splitPercent) || 0;
  const defaultRate = savedRate && !useCurrentRate ? savedRate : locRate?.rate ?? null;
  const typed = Number(value.rateOverride) || 0;
  const rate = typed > 0 ? typed : defaultRate;
  const rateDate = typed > 0 ? null : savedRate && !useCurrentRate ? savedRateDate : locRate?.date;
  const base = value.valueCurrency === "USD" ? totalUsd : totalNgn;
  const amounts = dual
    ? { USD: totalUsd, NGN: totalNgn }
    : splitAmounts(base, value.valueCurrency as "USD" | "NGN", value.splitEnabled ? pct : 0, rate);
  const badPct = !dual && value.splitEnabled && (pct <= 0 || pct >= 100);

  return (
    <div className="space-y-4 rounded-xl border p-4">
      <p className="font-medium">Location and currency</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {showLocationPicker && (
          <div className="space-y-1">
            <Label className="text-xs">Location *</Label>
            <Select value={locationId ? String(locationId) : undefined} onValueChange={(v) => onLocationChange?.(Number(v))}>
              <SelectTrigger><SelectValue placeholder="Pick location" /></SelectTrigger>
              <SelectContent>
                {locations.map((l) => (
                  <SelectItem key={l.id} value={String(l.id)}>{l.wccWellName || l.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-1">
          <Label className="text-xs">WCC currency</Label>
          <Select
            value={value.valueCurrency}
            onValueChange={(v) => onChange({ ...value, valueCurrency: v as WccCurrencyValue["valueCurrency"], ...(v === "BOTH" ? { splitEnabled: false } : {}) })}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="BOTH">USD and NGN (${money(totalUsd)} + ₦{money(totalNgn)})</SelectItem>
              <SelectItem value="USD" disabled={totalNgn > 0}>USD only (${money(totalUsd)})</SelectItem>
              <SelectItem value="NGN" disabled={totalUsd > 0}>NGN only (₦{money(totalNgn)})</SelectItem>
            </SelectContent>
          </Select>
          {dual && <p className="text-xs text-muted-foreground">Dual currency: each currency is covered as on the lines.</p>}
        </div>
        {!dual && <div className="space-y-1">
          <label className="flex items-center gap-2 text-xs font-medium">
            <Checkbox checked={value.splitEnabled} onCheckedChange={(v) => onChange({ ...value, splitEnabled: v === true })} />
            Part paid in {other}
          </label>
          {value.splitEnabled && (
            <div className="flex items-center gap-2">
              <Input
                type="number" step="0.01" min={0} max={100} className="w-24"
                value={value.splitPercent}
                onChange={(e) => onChange({ ...value, splitPercent: e.target.value })}
              />
              <span className="text-sm">% to {other}</span>
            </div>
          )}
        </div>}
      </div>

      {dual && (
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-3 text-sm">
          <div className="rounded-md bg-background p-2">
            <p className="text-xs text-muted-foreground">To cover in USD</p>
            <p className="font-semibold tabular-nums">${money(amounts.USD)}</p>
          </div>
          <div className="rounded-md bg-background p-2">
            <p className="text-xs text-muted-foreground">To cover in NGN</p>
            <p className="font-semibold tabular-nums">₦{money(amounts.NGN)}</p>
          </div>
        </div>
      )}

      {!dual && value.splitEnabled && (
        <div className="space-y-2 rounded-lg bg-muted/40 p-3 text-sm">
          {!locationId ? (
            <p className="text-amber-700">Pick the location: its exchange rate is used.</p>
          ) : (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Label className="text-xs">Rate (₦ per $1)</Label>
                <Input
                  type="number" step="0.0001" min={0} className="h-8 w-36"
                  placeholder={defaultRate ? String(defaultRate) : "Type the rate"}
                  value={value.rateOverride ?? ""}
                  onChange={(e) => onChange({ ...value, rateOverride: e.target.value })}
                />
                {typed > 0 && defaultRate && (
                  <button type="button" className="text-xs text-primary underline" onClick={() => onChange({ ...value, rateOverride: "" })}>
                    back to default (₦{money(defaultRate)})
                  </button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {typed > 0
                  ? "This rate is used for this WCC only."
                  : defaultRate
                    ? `Default: ₦${money(defaultRate)}${rateDate ? ` (from ${rateDate})` : ""}. Leave empty to use it, or type another rate for this WCC.`
                    : "This location has no rate yet: type one for this WCC, or set it in Settings → Locations."}
              </p>
              {!typed && savedRate && onUseCurrentRate && locRate?.rate && locRate.rate !== savedRate && (
                <label className="inline-flex items-center gap-1 text-xs">
                  <Checkbox checked={!!useCurrentRate} onCheckedChange={(v) => onUseCurrentRate(v === true)} />
                  use the location's current rate (₦{money(locRate.rate)})
                </label>
              )}
            </div>
          )}
          {badPct && <p className="text-destructive">The split must be more than 0% and less than 100%.</p>}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-md bg-background p-2">
              <p className="text-xs text-muted-foreground">To cover in USD</p>
              <p className="font-semibold tabular-nums">${money(amounts.USD)}</p>
            </div>
            <div className="rounded-md bg-background p-2">
              <p className="text-xs text-muted-foreground">To cover in NGN</p>
              <p className="font-semibold tabular-nums">₦{money(amounts.NGN)}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** For saving: what the API expects. */
export function wccCurrencyPayload(v: WccCurrencyValue) {
  if (v.valueCurrency === "BOTH") return { valueCurrency: "BOTH", splitEnabled: false, splitPercent: null };
  const pct = Number(v.splitPercent) || 0;
  const rate = Number(v.rateOverride) || 0;
  return {
    valueCurrency: v.valueCurrency,
    splitEnabled: v.splitEnabled && pct > 0,
    splitPercent: v.splitEnabled && pct > 0 ? pct : null,
    ...(v.splitEnabled && rate > 0 ? { fxRateOverride: rate } : {}),
  };
}

