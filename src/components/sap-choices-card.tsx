// SAP posting box on an invoice: one sales unit for the whole invoice, and the SAP product of each
// line (or of the location invoice). Blank = automatic (the client / location defaults), shown pre-filled.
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

const AUTO = "__auto__";

export function SapChoicesCard({ docType, id, posted }: { docType: PostingDocType; id: number; posted?: boolean }) {
  const { toast } = useToast();
  const { data, isLoading } = useInvoiceSapChoices(docType, id);
  const { data: catalog } = useSapCatalog();
  const save = useSaveInvoiceSapChoices(docType, id);

  const [unit, setUnit] = useState("");
  const [markup, setMarkup] = useState("");
  const [lineProducts, setLineProducts] = useState<string[]>([]);
  const [product, setProduct] = useState("");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!data) return;
    setUnit(data.salesUnit || "");
    setMarkup(data.markupProduct || "");
    setLineProducts((data.lines ?? []).map((l) => l.sapProduct || ""));
    setProduct(data.product || "");
    setDirty(false);
  }, [data]);

  const units = (catalog?.salesUnits ?? []).filter((u) => u.active);
  const autoOrder = data?.plan.salesOrder;
  const autoUnit = autoOrder?.salesUnit || "";
  const effectiveUnit = unit || autoUnit;
  const products = useMemo(
    () => (catalog?.products ?? []).filter((p) => p.active && (!effectiveUnit || p.salesUnitCode === effectiveUnit)),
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
          : { salesUnit: unit || null, product: product || null };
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

  const productSelect = (value: string, onChange: (v: string) => void, placeholder: string) => (
    <Select
      value={value || AUTO}
      onValueChange={(v) => {
        onChange(v === AUTO ? "" : v);
        setDirty(true);
      }}
      disabled={posted}
    >
      <SelectTrigger className="h-8 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={AUTO}>{placeholder}</SelectItem>
        {products.map((p) => (
          <SelectItem key={p.code} value={p.code}>
            {p.code} — {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const problems = data.plan.problems;
  const autoProducts = autoOrder?.items.map((i) => i.productId).join(" + ");

  return (
    <DetailCard
      title="SAP posting"
      icon={<Landmark className="h-4 w-4 text-muted-foreground" />}
      description="One sales unit for the whole invoice. Leave a box on Automatic to use the client's or location's defaults."
    >
      <div className="space-y-4">
        <div
          className={`flex items-start gap-2 rounded-md p-2 text-xs ${problems.length ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`}
        >
          {problems.length ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
          <span>
            {problems.length
              ? problems.join("; ")
              : `Will post as ${autoOrder?.salesUnit} · ${autoProducts}${posted ? " (already in SAP)" : ""}`}
          </span>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Sales unit</Label>
          <Select
            value={unit || AUTO}
            onValueChange={(v) => {
              setUnit(v === AUTO ? "" : v);
              setDirty(true);
            }}
            disabled={posted}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO}>Automatic{autoUnit && !unit ? ` (${autoUnit})` : ""}</SelectItem>
              {units.map((u) => (
                <SelectItem key={u.code} value={u.code}>
                  {u.code} — {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {docType === "INVOICE" ? (
          <div className="space-y-2">
            <Label className="text-xs">Product per line</Label>
            {(data.lines ?? []).map((l, i) => (
              <div key={i} className="space-y-1">
                <p className="truncate text-xs text-muted-foreground" title={l.description}>
                  {l.serialNo}. {l.description}
                </p>
                {productSelect(lineProducts[i] ?? "", (v) => setLineProducts((arr) => arr.map((x, n) => (n === i ? v : x))), "Automatic")}
              </div>
            ))}
            {data.hasMarkup && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Service charge (mark-up)</p>
                {productSelect(markup, setMarkup, "Automatic (client's mark-up product)")}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            <Label className="text-xs">Product</Label>
            {productSelect(product, setProduct, "Automatic (location default)")}
          </div>
        )}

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
