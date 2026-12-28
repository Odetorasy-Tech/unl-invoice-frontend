// "Ready to invoice": what the WCC can be invoiced on (a service entry from the client, or the
// signed WCC) and when it arrived. The "WCCs to invoice" report counts days from that date.
import { refreshAfterChange } from "@/api-client/refresh";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";
import { apiErrorMessage, customFetch } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

export function WccInvoicingSource({
  wccId,
  type,
  date,
}: {
  wccId: number;
  type?: string | null;
  date?: string | null;
}) {
  const [t, setT] = useState(type || "");
  const [d, setD] = useState((date || "").slice(0, 10));
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();
  useEffect(() => {
    setT(type || "");
    setD((date || "").slice(0, 10));
  }, [type, date]);

  const save = async () => {
    setSaving(true);
    try {
      await customFetch(`/api/wccs/${wccId}/invoicing-source`, {
        method: "PATCH",
        body: JSON.stringify({ invoicingSourceType: t, invoicingSourceDate: d }),
      });
      await refreshAfterChange(qc);
      toast({ title: "Saved", description: "This WCC is marked ready to invoice." });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          {type && <CheckCircle2 className="h-4 w-4 text-green-600" />} Ready to invoice
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label>Invoice on</Label>
          <Select value={t} onValueChange={setT}>
            <SelectTrigger aria-label="Invoice on"><SelectValue placeholder="Not ready yet" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="SERVICE_ENTRY">Service entry received</SelectItem>
              <SelectItem value="SIGNED_WCC">Signed WCC received</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`src-date-${wccId}`}>Received on</Label>
          <Input id={`src-date-${wccId}`} type="date" value={d} onChange={(e) => setD(e.target.value)} />
        </div>
        <Button onClick={save} disabled={saving || !t || !d}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
        </Button>
      </CardContent>
    </Card>
  );
}
