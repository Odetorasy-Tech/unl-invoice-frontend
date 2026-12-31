// Settings for values that used to be typed into the code: the letterhead, TIN, VAT and
// defaults (company), and each client's invoice layout and form defaults.
import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { apiErrorMessage, customFetch } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  COMPANY_DEFAULTS,
  clientProfile,
  forgetCompanyProfile,
  loadCompanyProfile,
  type ClientProfile,
  type CompanyProfile,
} from "@/lib/business";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Letterhead, footer, TIN, VAT and defaults used on every invoice and in the forms. */
export function CompanyProfileEditor() {
  const { toast } = useToast();
  const [p, setP] = useState<CompanyProfile | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    forgetCompanyProfile();
    void loadCompanyProfile().then(setP);
  }, []);

  if (!p) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  const set = <K extends keyof CompanyProfile>(k: K, v: CompanyProfile[K]) => setP({ ...p, [k]: v });
  const office = (i: number) => p.offices[i] ?? COMPANY_DEFAULTS.offices[i] ?? { lines: [], email: "", extra: "" };
  const setOffice = (i: number, patch: Partial<CompanyProfile["offices"][number]>) => {
    const offices = [0, 1].map((n) => (n === i ? { ...office(n), ...patch } : office(n)));
    set("offices", offices);
  };

  const save = async () => {
    setSaving(true);
    try {
      // one company name: the legal name is also the name shown on screen and in emails
      await customFetch("/api/settings/company", { method: "PUT", body: JSON.stringify({ profile: p, name: p.legalName }) });
      forgetCompanyProfile();
      await loadCompanyProfile();
      toast({ title: "Saved", description: "New invoices and PDFs use these settings." });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 rounded-2xl border bg-card p-6">
      <div>
        <h3 className="text-base font-semibold">Invoice letterhead and tax</h3>
        <p className="text-sm text-muted-foreground">
          Printed on every invoice, debit note and location invoice. Changing VAT affects new invoices only.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="space-y-3 rounded-lg border p-4">
            <p className="text-sm font-medium">{i === 0 ? "Left office" : "Right office"}</p>
            <Field label="Address lines (up to 4)">
              <Textarea
                rows={4}
                value={office(i).lines.join("\n")}
                onChange={(e) => setOffice(i, { lines: e.target.value.split("\n").slice(0, 4) })}
              />
            </Field>
            <Field label="Email (shown as a link)">
              <Input value={office(i).email} onChange={(e) => setOffice(i, { email: e.target.value })} />
            </Field>
            <Field label="Bold line (used when there is no email)" hint="e.g. RC: 504498">
              <Input value={office(i).extra} onChange={(e) => setOffice(i, { extra: e.target.value })} />
            </Field>
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Company legal name">
          <Input value={p.legalName} onChange={(e) => set("legalName", e.target.value)} />
        </Field>
        <Field label="Footer: directors line">
          <Input value={p.directorsLine} onChange={(e) => set("directorsLine", e.target.value)} />
        </Field>
        <Field label="Footer: form revision">
          <Input value={p.formRevision} onChange={(e) => set("formRevision", e.target.value)} />
        </Field>
        <Field label="Attention line under the client's address">
          <Input value={p.attentionLine} onChange={(e) => set("attentionLine", e.target.value)} />
        </Field>
        <Field label="Company TIN">
          <Input value={p.tinNumber} onChange={(e) => set("tinNumber", e.target.value)} />
        </Field>
        <Field label="VAT registration number">
          <Input value={p.vatNumber} onChange={(e) => set("vatNumber", e.target.value)} />
        </Field>
        <Field label="VAT rate (%)" hint="Saved on each new invoice; older invoices keep their rate.">
          <Input type="number" step="0.01" min={0} max={100} value={p.vatRatePercent}
            onChange={(e) => set("vatRatePercent", Number(e.target.value))} />
        </Field>
        <Field label="Default markup (%)">
          <Input type="number" step="0.01" min={0} max={100} value={p.defaultMarkupPercent}
            onChange={(e) => set("defaultMarkupPercent", Number(e.target.value))} />
        </Field>
        <Field label="Invoice number prefix" hint="Numbers look like <prefix><client code>INV<yy><mm><nn>">
          <Input value={p.numberPrefix} onChange={(e) => set("numberPrefix", e.target.value.trim())} />
        </Field>
        <Field label="Payment ID prefix" hint="Payment IDs look like <prefix>-<year>-0001. Changing it only affects new payments.">
          <Input value={p.paymentIdPrefix} onChange={(e) => set("paymentIdPrefix", e.target.value.trim().toUpperCase())} />
        </Field>
        <Field label="Client selected first on a new invoice (code)">
          <Input value={p.defaultClientCode} onChange={(e) => set("defaultClientCode", e.target.value.trim())} />
        </Field>
      </div>
      <Button onClick={save} disabled={saving}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Save letterhead and tax settings
      </Button>
    </div>
  );
}

/** A client's invoice layout and form defaults, edited inside the client dialog. */
export function ClientInvoiceLayoutFields({
  value,
  onChange,
}: {
  value: ClientProfile;
  onChange: (next: ClientProfile) => void;
}) {
  const set = <K extends keyof ClientProfile>(k: K, v: ClientProfile[K]) => onChange({ ...value, [k]: v });
  const sites = value.sites;
  const setSite = (i: number, patch: Partial<ClientProfile["sites"][number]>) =>
    set("sites", sites.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const toggle = (k: keyof ClientProfile, label: string, hint?: string) => (
    <div className="flex items-center justify-between gap-3 rounded-md border p-3">
      <div>
        <Label>{label}</Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch checked={!!value[k]} onCheckedChange={(v) => set(k, v as never)} aria-label={label} />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Invoice number style">
          <Select value={value.numberStyle} onValueChange={(v) => set("numberStyle", v as ClientProfile["numberStyle"])}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="WITH_INV">With "INV" (e.g. UNLBORRINV261201)</SelectItem>
              <SelectItem value="NO_INV">Without "INV" (e.g. UNLSNEPCO261201)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="TIN printed on invoices" hint="Empty: the company TIN">
          <Input value={value.tinNumber} onChange={(e) => set("tinNumber", e.target.value)} />
        </Field>
        <Field label="PO label">
          <Input value={value.poLabel} onChange={(e) => set("poLabel", e.target.value)} />
        </Field>
        <Field label="Rig label (right column)" hint='e.g. "Vessel:". Empty hides it'>
          <Input value={value.rigLabel} onChange={(e) => set("rigLabel", e.target.value)} />
        </Field>
        <Field label="Default currency">
          <Select value={value.defaultCurrency} onValueChange={(v) => set("defaultCurrency", v as "NGN" | "USD")}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="NGN">NGN</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Default rig / well / vessel">
          <Input value={value.defaultRig} onChange={(e) => set("defaultRig", e.target.value)} />
        </Field>
        <Field label="Default contract number">
          <Input value={value.defaultContractNo} onChange={(e) => set("defaultContractNo", e.target.value)} />
        </Field>
        <Field label="Rig field name on the form">
          <Input value={value.rigFieldLabel} onChange={(e) => set("rigFieldLabel", e.target.value)} />
        </Field>
        <Field label="Service entry field name">
          <Input value={value.seFieldLabel} onChange={(e) => set("seFieldLabel", e.target.value)} />
        </Field>
        <Field label="Period example">
          <Input value={value.periodPlaceholder} onChange={(e) => set("periodPlaceholder", e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {toggle("wellNameInBillTo", "Well name under the address")}
        {toggle("showSeBesidePo", "Leave the rig / location row off", "The service entry prints once, above the PO, for every client")}
        {toggle("showPeriod", "Print the PERIOD line")}
        {toggle("autoPeriod", "Fill PERIOD from the month")}
        {toggle("showSeField", "Service entry on Non-PO invoices too", "PO invoices always ask for it")}
        {toggle("rigOptional", "Rig field is optional")}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Sites to pick from (each fills its PO and contract)</Label>
          <Button type="button" variant="outline" size="sm"
            onClick={() => set("sites", [...sites, { name: "", poNumber: "", contractNo: "" }])}>
            <Plus className="mr-1 h-4 w-4" /> Add site
          </Button>
        </div>
        {sites.map((s, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
            <Input aria-label="Site name" placeholder="Name" value={s.name} onChange={(e) => setSite(i, { name: e.target.value.toUpperCase() })} />
            <Input aria-label="PO number" placeholder="PO number" value={s.poNumber} onChange={(e) => setSite(i, { poNumber: e.target.value })} />
            <Input aria-label="Contract number" placeholder="Contract no" value={s.contractNo} onChange={(e) => setSite(i, { contractNo: e.target.value })} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove site ${s.name || i + 1}`}
              onClick={() => set("sites", sites.filter((_, n) => n !== i))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

export { clientProfile };
