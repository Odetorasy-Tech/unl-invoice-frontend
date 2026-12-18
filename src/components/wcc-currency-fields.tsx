// Location + currency split of a WCC: the value is in one currency; part of it can be paid in the other
// at the location's exchange rate (naira per dollar). Same maths as the server.
import { useLocationExchangeRate, splitAmounts } from "@/api-client";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type WccCurrencyValue = {
  valueCurrency: "USD" | "NGN";
  splitEnabled: boolean;
  splitPercent: string;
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
  const other = value.valueCurrency === "USD" ? "NGN" : "USD";
  const pct = Number(value.splitPercent) || 0;
  const rate = savedRate && !useCurrentRate ? savedRate : locRate?.rate ?? null;
  const rateDate = savedRate && !useCurrentRate ? savedRateDate : locRate?.date;
  const base = value.valueCurrency === "USD" ? totalUsd : totalNgn;
  const amounts = splitAmounts(base, value.valueCurrency, value.splitEnabled ? pct : 0, rate);
  const badPct = value.splitEnabled && (pct <= 0 || pct >= 100);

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
          <Label className="text-xs">WCC value is in</Label>
          <Select value={value.valueCurrency} onValueChange={(v) => onChange({ ...value, valueCurrency: v as "USD" | "NGN" })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD (${money(totalUsd)})</SelectItem>
              <SelectItem value="NGN">NGN (₦{money(totalNgn)})</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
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
        </div>
      </div>

      {value.splitEnabled && (
        <div className="space-y-2 rounded-lg bg-muted/40 p-3 text-sm">
          {!locationId ? (
            <p className="text-amber-700">Pick the location: its exchange rate is used.</p>
          ) : rate ? (
            <p className="text-muted-foreground">
              Rate ₦{money(rate)} per $1{rateDate ? ` (from ${rateDate})` : ""}
              {savedRate && onUseCurrentRate && locRate?.rate && locRate.rate !== savedRate && (
                <label className="ml-2 inline-flex items-center gap-1 text-xs">
                  <Checkbox checked={!!useCurrentRate} onCheckedChange={(v) => onUseCurrentRate(v === true)} />
                  use the location's current rate (₦{money(locRate.rate)})
                </label>
              )}
            </p>
          ) : (
            <p className="text-amber-700">This location has no exchange rate yet. Set it in Settings → Locations.</p>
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
  const pct = Number(v.splitPercent) || 0;
  return {
    valueCurrency: v.valueCurrency,
    splitEnabled: v.splitEnabled && pct > 0,
    splitPercent: v.splitEnabled && pct > 0 ? pct : null,
  };
}

