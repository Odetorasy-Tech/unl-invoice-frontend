// New invoice: the SAP sales unit and products it will post with. The person must press Confirm
// (on the defaults or after changing them) before the invoice can be saved, so nobody forgets.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Landmark, Loader2, Pencil } from "lucide-react";
import { customFetch, useSapCatalog } from "@/api-client";
import { ChoiceSelect } from "@/components/sap-choices-card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export type SapPicks = { salesUnit: string; markupProduct: string; lineProducts: string[] };
type Preview = {
  hasMarkup: boolean;
  defaults: { salesUnit: string; markupProduct: string; lineProduct: string };
  problems: string[];
};

export function SapConfirmBox({
  clientId, description, markupPercent, markupAmount, lineDescriptions, confirmed, onConfirm,
}: {
  clientId: number;
  description: string;
  markupPercent: number;
  markupAmount: number | null;
  lineDescriptions: string[];
  /** the confirmed picks, or null while not confirmed */
  confirmed: SapPicks | null;
  onConfirm: (picks: SapPicks | null) => void;
}) {
  const body = useMemo(
    () => ({ clientId, description, markupPercent, markupAmount, lineDescriptions }),
    [clientId, description, markupPercent, markupAmount, lineDescriptions],
  );
  const key = JSON.stringify(body);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["sap-preview", key],
    enabled: clientId > 0,
    queryFn: () => customFetch<Preview>("/api/invoices/sap-preview", { method: "POST", body: key }),
    staleTime: 60_000,
  });
  const { data: catalog } = useSapCatalog();
  const [unit, setUnit] = useState("");
  const [markup, setMarkup] = useState("");
  const [lines, setLines] = useState<string[]>([]);

  // the client, lines or charges changed: the earlier confirmation no longer fits
  const [confirmedKey, setConfirmedKey] = useState("");
  useEffect(() => {
    if (confirmed && confirmedKey && confirmedKey !== key) onConfirm(null);
    setLines((arr) => lineDescriptions.map((_, i) => arr[i] ?? ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    setUnit("");
    setMarkup("");
    setLines(lineDescriptions.map(() => ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const effectiveUnit = unit || data?.defaults.salesUnit || "";
  const units = (catalog?.salesUnits ?? []).filter((u) => u.active).map((u) => ({ code: u.code, name: u.name }));
  const products = (catalog?.products ?? [])
    .filter((p) => p.active && (!effectiveUnit || p.salesUnitCode === effectiveUnit))
    .map((p) => ({ code: p.code, name: p.name }));

  const confirm = () => {
    onConfirm({ salesUnit: unit, markupProduct: markup, lineProducts: lines });
    setConfirmedKey(key);
  };

  const shown = (v: string, fallback: string) => v || fallback || "not set";

  return (
    <div id="sap-confirm" className={`scroll-mt-24 space-y-3 rounded-xl border p-3 ${confirmed ? "border-emerald-500/40 bg-emerald-500/5" : "border-amber-500/50 bg-amber-500/5"}`}>
      <div className="flex items-center gap-2 text-sm font-medium">
        <Landmark className="h-4 w-4 text-muted-foreground" /> SAP posting
      </div>
      {!clientId ? (
        <p className="text-xs text-muted-foreground">Pick the client first.</p>
      ) : isLoading || !data ? (
        isError ? <p className="text-xs text-destructive">Could not load the SAP defaults. Check the connection.</p>
          : <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : confirmed ? (
        <div className="space-y-2">
          <p className="flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Confirmed: sales unit {shown(confirmed.salesUnit, data.defaults.salesUnit)}, product{" "}
              {[...new Set(lineDescriptions.map((_, i) => shown(confirmed.lineProducts[i] ?? "", data.defaults.lineProduct)))].join(", ")}
              {data.hasMarkup ? `, service charge ${shown(confirmed.markupProduct, data.defaults.markupProduct)}` : ""}.
            </span>
          </p>
          {(!(confirmed.salesUnit || data.defaults.salesUnit) || lineDescriptions.some((_, i) => !(confirmed.lineProducts[i] || data.defaults.lineProduct))) && (
            <p className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Some SAP values are not set. The invoice saves, but it can't go to SAP until they are (Settings &gt; SAP, or on the invoice).
            </p>
          )}
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onConfirm(null)}>
            <Pencil className="mr-1.5 h-3 w-3" /> Change
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {data.problems.length > 0 && (
            <p className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {data.problems.join(" ")}
            </p>
          )}
          <div className="space-y-1">
            <Label className="text-xs">Sales unit</Label>
            <ChoiceSelect value={unit} fallback={data.defaults.salesUnit} options={units} onChange={setUnit} />
          </div>
          <div className="space-y-2">
            <Label className="text-xs">Product per line</Label>
            {lineDescriptions.map((d, i) => (
              <div key={i} className="space-y-1">
                <p className="truncate text-xs text-muted-foreground" title={d}>{i + 1}. {d || "(no description yet)"}</p>
                <ChoiceSelect
                  value={lines[i] ?? ""}
                  fallback={data.defaults.lineProduct}
                  options={products}
                  onChange={(v) => setLines((arr) => arr.map((x, n) => (n === i ? v : x)))}
                />
              </div>
            ))}
            {data.hasMarkup && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Service charge (mark-up)</p>
                <ChoiceSelect value={markup} fallback={data.defaults.markupProduct} options={products} onChange={setMarkup} />
              </div>
            )}
          </div>
          <Button type="button" size="sm" className="w-full" onClick={confirm}>
            <CheckCircle2 className="mr-2 h-4 w-4" /> Confirm SAP choices
          </Button>
          <p className="text-xs text-muted-foreground">Check the defaults and press Confirm. You can't save the invoice until you do.</p>
        </div>
      )}
    </div>
  );
}
