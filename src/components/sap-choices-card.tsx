// SAP posting box on every invoice and location invoice: one sales unit for the whole invoice and the
// SAP product of each line. Every box starts on the default (client / location settings); change any of
// them here. Picking the default again goes back to following the settings.
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Landmark, Loader2 } from "lucide-react";
import {
  apiErrorMessage,
  useInvoiceSapChoices,
  useSapCatalog,
  useSaveInvoiceSapChoices,
  type PostingDocType,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { DetailCard } from "@/components/detail-ui";
import { errorDialog } from "@/components/feedback";
import { useToast } from "@/hooks/use-toast";

const NONE = "__none__";

type Option = { code: string; name: string };

/** A select that shows the default as chosen until something else is picked. "" = the default. */
export function ChoiceSelect({
  value,
  fallback,
  options,
  onChange,
  disabled,
}: {
  value: string;
  fallback: string;
  options: Option[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const shown = value || fallback;
  const list = useMemo(() => {
    const out = [...options];
    // the default and the current pick are always listed, even if outside the filtered list
    for (const code of [fallback, value]) {
      if (code && !out.some((o) => o.code === code)) out.unshift({ code, name: "" });
    }
    return out;
  }, [options, fallback, value]);
  return (
    <Select value={shown || NONE} onValueChange={(v) => onChange(v === NONE || v === fallback ? "" : v)} disabled={disabled}>
      <SelectTrigger className="h-8 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {!fallback && <SelectItem value={NONE}>Not set: pick one</SelectItem>}
        {list.map((o) => (
          <SelectItem key={o.code} value={o.code}>
            {o.code}
            {o.name ? ` — ${o.name}` : ""}
            {o.code === fallback ? " (default)" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function SapChoicesCard({ docType, id, posted }: { docType: PostingDocType; id: number; posted?: boolean }) {
  const { toast } = useToast();
  const { data, isLoading } = useInvoiceSapChoices(docType, id);
  const { data: catalog } = useSapCatalog();
  const save = useSaveInvoiceSapChoices(docType, id);

  const [unit, setUnit] = useState("");
  const [markup, setMarkup] = useState("");
  const [lineProducts, setLineProducts] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!data) return;
    setUnit(data.salesUnit || "");
    setMarkup(data.markupProduct || "");
    setLineProducts((data.lines ?? []).map((l) => l.sapProduct || ""));
    setDirty(false);
  }, [data]);

  const units: Option[] = (catalog?.salesUnits ?? []).filter((u) => u.active).map((u) => ({ code: u.code, name: u.name }));
  const defaultUnit = data?.defaults?.salesUnit || "";
  const effectiveUnit = unit || defaultUnit;
  const products: Option[] = useMemo(
    () =>
      (catalog?.products ?? [])
        .filter((p) => p.active && (!effectiveUnit || p.salesUnitCode === effectiveUnit))
        .map((p) => ({ code: p.code, name: p.name })),
    [catalog, effectiveUnit],
  );

  if (isLoading || !data) {
    return (
      <DetailCard title="SAP posting" icon={<Landmark className="h-4 w-4 text-muted-foreground" />}>
        <Skeleton className="h-24" />
      </DetailCard>
    );
  }

  const onSave = async () => {
    try {
      const body =
        docType === "INVOICE"
          ? { salesUnit: unit || null, markupProduct: markup || null, lineProducts: lineProducts.map((p) => p || null) }
          : { salesUnit: unit || null, lineProducts: lineProducts.map((p) => p || null) };
      const res = await save.mutateAsync(body);
      setDirty(false);
      toast({
        title: "SAP choices saved",
        description: res.plan.problems.length ? `Still missing: ${res.plan.problems.join("; ")}` : "Ready to post.",
      });
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    }
  };

  const problems = data.plan.problems;
  const order = data.plan.salesOrder;
  const lines = data.lines ?? [];

  return (
    <DetailCard
      title="SAP posting"
      icon={<Landmark className="h-4 w-4 text-muted-foreground" />}
      description="One sales unit for the whole invoice and a product for each line. They start on the defaults; change any of them here."
    >
      <div className="space-y-4">
        <div
          className={`flex items-start gap-2 rounded-md p-2 text-xs ${problems.length ? "bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300" : "bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300"}`}
        >
          {problems.length ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
          <span>
            {problems.length
              ? problems.join("; ")
              : `Will post as ${order?.salesUnit} · ${order?.items.map((i) => i.productId).join(" + ")}${posted ? " (already in SAP)" : ""}`}
          </span>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Sales unit</Label>
          <ChoiceSelect
            value={unit}
            fallback={defaultUnit}
            options={units}
            onChange={(v) => {
              setUnit(v);
              setDirty(true);
            }}
            disabled={posted}
          />
        </div>

        <div className="space-y-2">
          <Label className="text-xs">Product per line</Label>
          {lines.length === 0 && <p className="text-xs text-muted-foreground">This invoice has no lines.</p>}
          {lines.map((l, i) => (
            <div key={i} className="space-y-1">
              <p className="truncate text-xs text-muted-foreground" title={l.description}>
                {l.serialNo}. {l.description}
              </p>
              <ChoiceSelect
                value={lineProducts[i] ?? ""}
                fallback={l.defaultProduct}
                options={products}
                onChange={(v) => {
                  setLineProducts((arr) => arr.map((x, n) => (n === i ? v : x)));
                  setDirty(true);
                }}
                disabled={posted}
              />
            </div>
          ))}
          {docType === "INVOICE" && data.hasMarkup && (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Service charge (mark-up)</p>
              <ChoiceSelect
                value={markup}
                fallback={data.defaults?.markupProduct || ""}
                options={products}
                onChange={(v) => {
                  setMarkup(v);
                  setDirty(true);
                }}
                disabled={posted}
              />
            </div>
          )}
        </div>

        {!posted && (
          <Button size="sm" className="w-full" onClick={onSave} disabled={!dirty || save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save SAP choices
          </Button>
        )}
      </div>
    </DetailCard>
  );
}
