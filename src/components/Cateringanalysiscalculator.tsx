import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Loader2, Wand2 } from "lucide-react";
import {
  CATERING_ANALYSIS_CATEGORIES,
  CateringAnalysisCategory,
  CateringAnalysisCategoryInput,
  computeCateringAnalysis,
  generateCateringAnalysisPdfBlob,
} from "@/lib/generateCateringBreakdownPdf";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const emptyCategoryInput: CateringAnalysisCategoryInput = { breakfast: 0, lunch: 0, dinner: 0, accomm: 0 };

interface Props {
  locationLabel?: string;
  onApply: (result: {
    extraBreakfast: number;
    extraLunchDinner: number;
    personnelFullAccomm: number;
    pdfFile: File;
  }) => void;
}

export default function CateringAnalysisCalculator({ locationLabel, onApply }: Props) {
  const now = new Date();
  const [month, setMonth] = useState(MONTHS[now.getMonth()]);
  const [year, setYear] = useState(now.getFullYear());
  const [commFreeQuota, setCommFreeQuota] = useState(21);
  const [contractManday, setContractManday] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [data, setData] = useState<Record<CateringAnalysisCategory, CateringAnalysisCategoryInput>>({
    "REAC 3RD PARTY": { ...emptyCategoryInput },
    "REAC COMM": { ...emptyCategoryInput },
    "REAC PERSONNEL": { ...emptyCategoryInput },
  });

  const updateCell = (cat: CateringAnalysisCategory, field: keyof CateringAnalysisCategoryInput, value: string) => {
    setData((prev) => ({ ...prev, [cat]: { ...prev[cat], [field]: value === "" ? 0 : Number(value) } }));
  };

  const preview = useMemo(
    () => computeCateringAnalysis({ month, year, data, commFreeQuota, contractManday }),
    [month, year, data, commFreeQuota, contractManday]
  );

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const { blob, result, filename } = await generateCateringAnalysisPdfBlob({
        month,
        year,
        locationLabel,
        data,
        commFreeQuota,
        contractManday,
      });
      const pdfFile = new File([blob], filename, { type: "application/pdf" });
      onApply({
        extraBreakfast: result.extraBreakfastTotal,
        extraLunchDinner: result.extraLunchDinnerTotal,
        personnelFullAccomm: result.personnelFullAccommQty,
        pdfFile,
      });
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Catering Analysis</CardTitle>
        <p className="text-xs text-muted-foreground">
          Enter this month's raw headcounts. This fills Extra Breakfast, Extra Lunch/Dinner and
          Personnel in Full Accommodation below, and attaches the analysis as a backup document.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Month</label>
            <select
              className="w-full h-9 rounded-md border border-input bg-transparent px-2 text-sm"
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
            <Input type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Free-feed quota (Comm B/F & Lunch)</label>
            <Input type="number" value={commFreeQuota} onChange={(e) => setCommFreeQuota(Number(e.target.value) || 0)} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Contracted manday allowance</label>
            <Input type="number" value={contractManday} onChange={(e) => setContractManday(Number(e.target.value) || 0)} />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-xs uppercase text-muted-foreground">
                <th className="text-left p-1.5 border-b">Category</th>
                <th className="text-left p-1.5 border-b">Breakfast</th>
                <th className="text-left p-1.5 border-b">Lunch</th>
                <th className="text-left p-1.5 border-b">Dinner</th>
                <th className="text-left p-1.5 border-b">In Full Accomm</th>
              </tr>
            </thead>
            <tbody>
              {CATERING_ANALYSIS_CATEGORIES.map((cat) => (
                <tr key={cat}>
                  <td className="p-1.5 text-xs font-medium whitespace-nowrap">{cat}</td>
                  {(["breakfast", "lunch", "dinner", "accomm"] as const).map((field) => (
                    <td className="p-1.5 w-28" key={field}>
                      <Input
                        type="number"
                        min="0"
                        className="h-8"
                        value={data[cat][field] || ""}
                        onChange={(e) => updateCell(cat, field, e.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs bg-muted rounded-lg p-3">
          <div>Extra Breakfast: <span className="font-semibold text-foreground">{preview.extraBreakfastTotal}</span></div>
          <div>Extra Lunch/Dinner: <span className="font-semibold text-foreground">{preview.extraLunchDinnerTotal}</span></div>
          <div>Personnel in Full Accomm: <span className="font-semibold text-foreground">{preview.personnelFullAccommQty}</span></div>
        </div>

        <div className="flex justify-end">
          <Button type="button" onClick={handleGenerate} disabled={isGenerating} className="gap-2">
            {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            Generate Analysis PDF &amp; Fill Quantities
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}