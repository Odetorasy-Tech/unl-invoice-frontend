// Service charge / markup picker: the usual rates, "Other %" to type any percentage,
// or "Set amount" for a fixed markup value.
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const MARKUP_PRESETS = [
  { label: "None (0%)", value: 0 },
  { label: "7.5%", value: 7.5 },
  { label: "10%", value: 10 },
];
const OTHER = "other";
const AMOUNT = "amount";

export type MarkupValue = { percent: number; amount: number | null };

export function MarkupSelect({
  value,
  amount,
  currencySymbol = "",
  onChange,
}: {
  value: number;
  amount?: number | null;
  currencySymbol?: string;
  onChange: (v: MarkupValue) => void;
}) {
  const initialMode = amount && amount > 0 ? AMOUNT : MARKUP_PRESETS.some((o) => o.value === value) ? String(value) : OTHER;
  const [mode, setMode] = useState(initialMode);
  const [text, setText] = useState(
    initialMode === AMOUNT ? String(amount) : initialMode === OTHER ? String(value ?? "") : "",
  );

  // an invoice loaded later with a set amount or an unusual rate opens in that mode
  useEffect(() => {
    if (amount && amount > 0) {
      setMode(AMOUNT);
      setText(String(amount));
    } else if (!MARKUP_PRESETS.some((o) => o.value === value)) {
      setMode(OTHER);
      setText(String(value ?? ""));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, value]);

  const typing = mode === OTHER || mode === AMOUNT;

  return (
    <div className="flex gap-2">
      <Select
        value={mode}
        onValueChange={(v) => {
          setMode(v);
          if (v === OTHER || v === AMOUNT) {
            setText("");
            return;
          }
          onChange({ percent: Number(v), amount: null });
        }}
      >
        <SelectTrigger className={typing ? "w-40" : undefined}><SelectValue placeholder="Select markup" /></SelectTrigger>
        <SelectContent>
          {MARKUP_PRESETS.map((o) => <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>)}
          <SelectItem value={OTHER}>Other %</SelectItem>
          <SelectItem value={AMOUNT}>Set amount</SelectItem>
        </SelectContent>
      </Select>
      {typing && (
        <div className="relative flex-1">
          {mode === AMOUNT && currencySymbol && (
            <span className="pointer-events-none absolute left-2.5 top-2 text-sm text-muted-foreground">{currencySymbol}</span>
          )}
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            max={mode === OTHER ? 100 : undefined}
            step="0.01"
            autoFocus
            value={text}
            placeholder={mode === OTHER ? "e.g. 12.5" : "e.g. 250000"}
            onChange={(e) => {
              setText(e.target.value);
              const n = Number(e.target.value);
              if (e.target.value === "" || !Number.isFinite(n) || n < 0) return;
              if (mode === OTHER && n <= 100) onChange({ percent: n, amount: null });
              if (mode === AMOUNT) onChange({ percent: 0, amount: n > 0 ? n : null });
            }}
            className={mode === OTHER ? "pr-7" : currencySymbol ? "pl-7" : undefined}
          />
          {mode === OTHER && <span className="pointer-events-none absolute right-2.5 top-2 text-sm text-muted-foreground">%</span>}
        </div>
      )}
    </div>
  );
}
