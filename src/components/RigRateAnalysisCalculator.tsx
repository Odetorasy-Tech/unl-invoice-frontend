import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { useToast } from "../hooks/use-toast";
import { generateRigRateBreakdownPdf, RigRateDayEntry } from "../lib/generateRigRateBreakdownPdf";
import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import React, { useEffect, useState } from "react";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface RigRate {
  id: number;
  name: string;
  usddailyRate: number;
  ngndailyRate: number;
  agreementNo?: string;
}

interface RigRateAnalysisCalculatorProps {
  locationLabel?: string;
  wellName?: string;
  companySharePercent: number;
  rates: RigRate[];
  onApply: (payload: {
    billableDaysByRateId: Record<number, number>;
    splitConfigByRateId?: Record<number, { percent: number; exchangeRate: number }>;
    pdfFile: File;
  }) => void;
  /** Render already expanded instead of behind the "Rig Rate Analysis" toggle button. */
  defaultOpen?: boolean;
}

// One row of the grid: a calendar day belonging to the selected month, or an
// "extra day" the user added by hand (e.g. a day that spilled into the
// previous/next month). Each row holds one hours value per rate — that's
// the "day index across, rate across the top" grid the user asked for.
interface GridRow {
  id: string;
  date: string; // ISO yyyy-mm-dd, "" for an extra row whose date hasn't been picked yet
  dayLabel: string; // "1", "2"... for calendar days; full date once picked for extra rows
  isExtra: boolean;
  hours: Record<number, string>; // rateId -> hours string
}

interface SplitConfig {
  enabled: boolean;
  percent: string;
  exchangeRate: string;
}

function round(n: number, dp: number) {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
}

function daysInMonth(monthName: string, year: number) {
  const monthIndex = MONTHS.indexOf(monthName);
  return new Date(year, monthIndex + 1, 0).getDate();
}

function isoDateForDay(monthName: string, year: number, day: number) {
  const monthIndex = MONTHS.indexOf(monthName);
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function buildMonthRows(monthName: string, year: number): GridRow[] {
  const count = daysInMonth(monthName, year);
  return Array.from({ length: count }, (_, i) => {
    const day = i + 1;
    return {
      id: `m-${monthName}-${year}-${day}`,
      date: isoDateForDay(monthName, year, day),
      dayLabel: String(day),
      isExtra: false,
      hours: {},
    };
  });
}

function formatDateLabel(iso: string) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
}

export default function RigRateAnalysisCalculator({
  locationLabel,
  wellName,
  companySharePercent,
  rates,
  onApply,
  defaultOpen = false,
}: RigRateAnalysisCalculatorProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(defaultOpen);
  const now = new Date();
  const [month, setMonth] = useState(MONTHS[now.getMonth()]);
  const [year, setYear] = useState(now.getFullYear());
  const [rows, setRows] = useState<GridRow[]>(() => buildMonthRows(MONTHS[now.getMonth()], now.getFullYear()));
  const [splitByRate, setSplitByRate] = useState<Record<number, SplitConfig>>({});
  const [isGenerating, setIsGenerating] = useState(false);

  // Rebuild the calendar-day rows whenever the selected month/year changes.
  // Extra (manually added) rows are left alone so spillover days from an
  // adjacent month survive a month switch.
  useEffect(() => {
    setRows((prev) => [...buildMonthRows(month, year), ...prev.filter((r) => r.isExtra)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, year]);

  const updateHour = (rowId: string, rateId: number, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, hours: { ...r.hours, [rateId]: value } } : r)));
  };

  const addExtraRow = () => {
    setRows((prev) => [
      ...prev,
      { id: `x-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, date: "", dayLabel: "", isExtra: true, hours: {} },
    ]);
  };

  const updateExtraDate = (rowId: string, date: string) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, date, dayLabel: formatDateLabel(date) } : r)));
  };

  const removeExtraRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const splitFor = (rateId: number): SplitConfig => splitByRate[rateId] || { enabled: false, percent: "", exchangeRate: "" };
  const updateSplit = (rateId: number, patch: Partial<SplitConfig>) => {
    setSplitByRate((prev) => ({ ...prev, [rateId]: { ...splitFor(rateId), ...patch } }));
  };

  const totalHoursForRate = (rateId: number) =>
    round(rows.reduce((sum, row) => sum + (parseFloat(row.hours[rateId]) || 0), 0), 2);

  const monthRows = rows.filter((r) => !r.isExtra);
  const extraRows = rows.filter((r) => r.isExtra);
  const singleCurrencyRates = rates.filter((r) => (Number(r.usddailyRate) > 0) !== (Number(r.ngndailyRate) > 0));

  const handleGenerate = async () => {
    const usableRates = rates.filter((rate) => rows.some((r) => r.date && parseFloat(r.hours[rate.id]) > 0));
    if (usableRates.length === 0) {
      toast({ title: "Enter at least one day of hours", variant: "destructive" });
      return;
    }

    setIsGenerating(true);
    try {
      const rateInputsForPdf = usableRates.map((rate) => {
        const hasUsd = Number(rate.usddailyRate) > 0;
        const hasNgn = Number(rate.ngndailyRate) > 0;
        const singleCurrency = hasUsd !== hasNgn;
        const split = splitFor(rate.id);
        const entries: RigRateDayEntry[] = rows
          .filter((r) => r.date && parseFloat(r.hours[rate.id]) > 0)
          .map((r) => ({ date: r.date, hours: parseFloat(r.hours[rate.id]) }));

        const splitPercent = parseFloat(split.percent);
        const splitExchangeRate = parseFloat(split.exchangeRate);
        const currencySplit =
          singleCurrency &&
          split.enabled &&
          splitPercent > 0 &&
          splitPercent <= 100 &&
          splitExchangeRate > 0
            ? { percent: splitPercent, exchangeRate: splitExchangeRate }
            : null;

        return {
          rateId: rate.id,
          rateName: rate.name,
          usddailyRate: rate.usddailyRate,
          ngndailyRate: rate.ngndailyRate,
          entries,
          currencySplit,
        };
      });

      const { pdfFile, results } = await generateRigRateBreakdownPdf({
        locationLabel: locationLabel || "Location",
        wellName,
        periodLabel: `${month} ${year}`,
        companySharePercent,
        rates: rateInputsForPdf,
      });

      const billableDaysByRateId: Record<number, number> = {};
      const splitConfigByRateId: Record<number, { percent: number; exchangeRate: number }> = {};
      for (const result of results) {
        billableDaysByRateId[result.rateId] = result.totalDays;
        const input = rateInputsForPdf.find((r) => r.rateId === result.rateId);
        if (input?.currencySplit) splitConfigByRateId[result.rateId] = input.currencySplit;
      }

      onApply({ billableDaysByRateId, splitConfigByRateId, pdfFile });
      setOpen(false);
    } catch (error) {
      toast({ title: "Failed to generate rig rate breakdown", variant: "destructive" });
      console.log(error)
    } finally {
      setIsGenerating(false);
    }
  };

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Sparkles className="h-4 w-4 mr-2" />
        Rig Rate Analysis
      </Button>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-base">Rig Rate Analysis</CardTitle>
          <p className="text-sm text-muted-foreground">
            Pick a month{locationLabel ? ` for ${locationLabel}` : ""}, then enter hours per day per rate below.
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Close
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {rates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active rates found for this location.</p>
        ) : (
          <>
            <div className="flex gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Month</label>
                <select
                  className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Year</label>
                <Input
                  type="number"
                  className="w-24 h-9"
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-xs uppercase text-muted-foreground">
                    <th className="text-left p-1.5 border-b sticky left-0 bg-background">Day</th>
                    {rates.map((rate) => {
                      const hasUsd = Number(rate.usddailyRate) > 0;
                      const hasNgn = Number(rate.ngndailyRate) > 0;
                      return (
                        <th key={rate.id} className="text-left p-1.5 border-b whitespace-nowrap">
                          {rate.name}
                          <div className="normal-case font-normal text-muted-foreground">
                            {hasUsd ? `US$${rate.usddailyRate}/day` : ""}
                            {hasUsd && hasNgn ? " • " : ""}
                            {hasNgn ? `NGN${rate.ngndailyRate}/day` : ""}
                          </div>
                        </th>
                      );
                    })}
                    <th className="p-1.5 border-b" />
                  </tr>
                </thead>
                <tbody>
                  {monthRows.map((row) => (
                    <tr key={row.id}>
                      <td className="p-1.5 text-xs font-medium sticky left-0 bg-background">{row.dayLabel}</td>
                      {rates.map((rate) => (
                        <td className="p-1.5" key={rate.id}>
                          <Input
                            type="number"
                            min="0"
                            max="24"
                            step="0.25"
                            className="h-8 w-24"
                            value={row.hours[rate.id] || ""}
                            onChange={(e) => updateHour(row.id, rate.id, e.target.value)}
                          />
                        </td>
                      ))}
                      <td />
                    </tr>
                  ))}
                  {extraRows.map((row) => (
                    <tr key={row.id}>
                      <td className="p-1.5 sticky left-0 bg-background">
                        <Input
                          type="date"
                          className="h-8 w-36"
                          value={row.date}
                          onChange={(e) => updateExtraDate(row.id, e.target.value)}
                        />
                      </td>
                      {rates.map((rate) => (
                        <td className="p-1.5" key={rate.id}>
                          <Input
                            type="number"
                            min="0"
                            max="24"
                            step="0.25"
                            className="h-8 w-24"
                            value={row.hours[rate.id] || ""}
                            onChange={(e) => updateHour(row.id, rate.id, e.target.value)}
                          />
                        </td>
                      ))}
                      <td className="p-1.5">
                        <Button aria-label="Delete" type="button" variant="ghost" size="icon" className="text-destructive h-8 w-8" onClick={() => removeExtraRow(row.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t font-medium text-xs">
                    <td className="p-1.5 sticky left-0 bg-background">Total hours</td>
                    {rates.map((rate) => (
                      <td className="p-1.5" key={rate.id}>{totalHoursForRate(rate.id)}</td>
                    ))}
                    <td />
                  </tr>
                  <tr className="text-xs text-muted-foreground">
                    <td className="p-1.5 sticky left-0 bg-background">Effective days ({companySharePercent}%)</td>
                    {rates.map((rate) => {
                      const totalDays = round(totalHoursForRate(rate.id) / 24, 3);
                      return <td className="p-1.5" key={rate.id}>{round(totalDays * (companySharePercent / 100), 3)}</td>;
                    })}
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            <Button type="button" variant="outline" size="sm" onClick={addExtraRow}>
              <Plus className="h-4 w-4 mr-2" />
              Add extra day (previous/next month)
            </Button>

            {singleCurrencyRates.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Currency split (optional, single-currency rates only)</p>
                {singleCurrencyRates.map((rate) => {
                  const hasUsd = Number(rate.usddailyRate) > 0;
                  const split = splitFor(rate.id);
                  return (
                    <div key={rate.id} className="rounded-lg bg-muted/50 p-3 space-y-2">
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={split.enabled}
                          onChange={(e) => updateSplit(rate.id, { enabled: e.target.checked })}
                        />
                        Split {rate.name} across both currencies ({hasUsd ? "USD" : "NGN"} only otherwise)
                      </label>
                      {split.enabled && (
                        <div className="flex flex-col md:flex-row gap-2">
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            placeholder={`% kept in ${hasUsd ? "USD" : "NGN"}`}
                            className="w-48"
                            value={split.percent}
                            onChange={(e) => updateSplit(rate.id, { percent: e.target.value })}
                          />
                          <Input
                            type="number"
                            min="0"
                            step="0.0001"
                            placeholder="Exchange rate (NGN per USD)"
                            className="w-48"
                            value={split.exchangeRate}
                            onChange={(e) => updateSplit(rate.id, { exchangeRate: e.target.value })}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <Button type="button" onClick={handleGenerate} disabled={isGenerating}>
              {isGenerating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Sparkles className="h-4 w-4 mr-2" />}
              Generate & Apply
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}