// Service charge / markup picker: the usual rates, or "Other" to type any percentage.
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const MARKUP_PRESETS = [
  { label: "None (0%)", value: 0 },
  { label: "7.5%", value: 7.5 },
  { label: "10%", value: 10 },
];
const OTHER = "other";

export function MarkupSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const isPreset = MARKUP_PRESETS.some((o) => o.value === value);
  const [other, setOther] = useState(!isPreset);
  const [text, setText] = useState(isPreset ? "" : String(value ?? ""));

  // an invoice loaded later with an unusual rate opens in "Other"
  useEffect(() => {
    if (!MARKUP_PRESETS.some((o) => o.value === value)) {
      setOther(true);
      setText(String(value ?? ""));
    }
  }, [value]);

  return (
    <div className="flex gap-2">
      <Select
        value={other ? OTHER : String(value)}
        onValueChange={(v) => {
          if (v === OTHER) {
            setOther(true);
            setText(value ? String(value) : "");
            return;
          }
          setOther(false);
          onChange(Number(v));
        }}
      >
        <SelectTrigger className={other ? "w-36" : undefined}><SelectValue placeholder="Select markup" /></SelectTrigger>
        <SelectContent>
          {MARKUP_PRESETS.map((o) => <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>)}
          <SelectItem value={OTHER}>Other…</SelectItem>
        </SelectContent>
      </Select>
      {other && (
        <div className="relative flex-1">
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            step="0.01"
            autoFocus
            value={text}
            placeholder="e.g. 12.5"
            onChange={(e) => {
              setText(e.target.value);
              const n = Number(e.target.value);
              if (e.target.value !== "" && Number.isFinite(n) && n >= 0 && n <= 100) onChange(n);
            }}
            className="pr-7"
          />
          <span className="pointer-events-none absolute right-2.5 top-2 text-sm text-muted-foreground">%</span>
        </div>
      )}
    </div>
  );
}
