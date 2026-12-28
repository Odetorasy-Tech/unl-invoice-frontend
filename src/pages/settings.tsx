import { ClientInvoiceLayoutFields, CompanyProfileEditor } from "@/components/settings-business";
import { clientProfile, type ClientProfile } from "@/lib/business";
import { useEffect, useState } from "react";
import {
  useGetCompanySettings,
  useUpdateCompanySettings,
  useListClients,
  useCreateClient,
  useUpdateClient,
  useListBankAccounts,
  useCreateBankAccount,
  useUpdateBankAccount,
  type BankAccount,
  clientDefaultBank,
  parseEmailList,
  apiErrorMessage,
  useUpdateClientDefaultBanks,
  useClientEmailSettings,
  useClientReportSettings,
  useUpdateClientReportSettings,
  useUpdateClientEmailSettings,
  useHasRole,
} from "@/api-client";
import { EmailTab } from "@/components/settings-email-tab";
import { SapTab } from "@/components/settings-sap-tab";
import { UsersTab } from "@/components/settings-users-tab";
import { AutomationsTab } from "@/components/settings-automations-tab";
import { AuditTab } from "@/components/settings-audit-tab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus, Pencil, Building2, Users, Landmark, MapPin } from "lucide-react";
import { LocationsTab } from "@/components/settings-locations-tab";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCompanySettingsQueryKey,
  getListClientsQueryKey,
  getListBankAccountsQueryKey,
} from "@/api-client";
import { useLocation } from "wouter";

// ── Company tab ──
// Deliberately minimal: just a display name for the Settings area itself.
// The letterhead, TIN and VAT printed on invoices are below it (CompanyProfileEditor).
function CompanyTab() {
  const { data: settings, isLoading } = useGetCompanySettings();
  const updateSettings = useUpdateCompanySettings();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");

  useEffect(() => {
    if (settings) setName(settings.name || "");
  }, [settings]);

  const isDirty = settings ? name !== (settings.name || "") : false;

  const handleSave = async () => {
    try {
      await updateSettings.mutateAsync({ data: { name } });
      queryClient.invalidateQueries({ queryKey: getGetCompanySettingsQueryKey() });
      toast({ title: "Saved", description: "Company name updated." });
    } catch (err) {
      toast({
        title: "Failed to save",
        description: "Something went wrong. Please try again.",
        variant: "destructive",
      });
    }
  };

  if (isLoading) {
    return <Skeleton className="h-32 w-full rounded-2xl" />;
  }

  return (
    <div className="space-y-6">
    <div className="bg-card border rounded-2xl p-6 space-y-4 max-w-md">
      <div className="space-y-2">
        <Label htmlFor="company-name">Company name</Label>
        <Input
          id="company-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Uniterm Nigeria Limited"
        />
        <p className="text-xs text-muted-foreground">
          The name used in emails and on screen.
        </p>
      </div>
      <Button onClick={handleSave} disabled={!isDirty || updateSettings.isPending}>
        {updateSettings.isPending ? "Saving..." : "Save"}
      </Button>
    </div>
    <CompanyProfileEditor />
    </div>
  );
}

// ── Clients tab ──
function ClientDialog({
  mode,
  client,
  open,
  onOpenChange,
}: {
  mode: "create" | "edit";
  client?: { id: number; code: string; name: string; paymentTermsDays: number; addressLines?: string[]; usesWcc?: boolean; usesCateringBreakdown?: boolean; usesRigRateBreakdown?: boolean; wccVendorNumber?: string | null; wccAgreementNo?: string | null };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();
  const updateDefaultBanks = useUpdateClientDefaultBanks();
  const updateClientEmail = useUpdateClientEmailSettings();
  const { data: clientEmail } = useClientEmailSettings(open && client ? client.id : null);
  const updateReportSettings = useUpdateClientReportSettings();
  const { data: reportSettings } = useClientReportSettings(open && client ? client.id : null);
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [statementTo, setStatementTo] = useState("");
  const [statementCc, setStatementCc] = useState("");
  const [reportLabel, setReportLabel] = useState("");
  const [reportSplits, setReportSplits] = useState("");
  const { data: bankAccountsData } = useListBankAccounts();
  const activeBanks: BankAccount[] = Array.isArray(bankAccountsData) ? bankAccountsData.filter((a) => a.active) : [];
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // NEW: default bank account per currency, and who receives emailed documents.
  const [defaultNgn, setDefaultNgn] = useState<string>("none");
  const [defaultUsd, setDefaultUsd] = useState<string>("none");
  const [emailTo, setEmailTo] = useState("");
  const [emailCc, setEmailCc] = useState("");

  const [code, setCode] = useState(client?.code || "");
  const [name, setName] = useState(client?.name || "");
  const [paymentTermsDays, setPaymentTermsDays] = useState(
    client ? String(client.paymentTermsDays) : "15",
  );
  const [addressLinesText, setAddressLinesText] = useState(
    client?.addressLines ? client.addressLines.join("\n") : ""
  );
  const [usesWcc, setUsesWcc] = useState(client?.usesWcc ?? false);
  const [usesCateringBreakdown, setUsesCateringBreakdown] = useState(client?.usesCateringBreakdown ?? false);
  const [usesRigRateBreakdown, setUsesRigRateBreakdown] = useState(client?.usesRigRateBreakdown ?? false);
  const [wccVendorNumber, setWccVendorNumber] = useState(client?.wccVendorNumber || "");
  const [wccAgreementNo, setWccAgreementNo] = useState(client?.wccAgreementNo || "");
  const [invoiceProfile, setInvoiceProfile] = useState<ClientProfile>(clientProfile(client as any));

  useEffect(() => {
    if (open) {
      setCode(client?.code || "");
      setName(client?.name || "");
      setPaymentTermsDays(client ? String(client.paymentTermsDays) : "15");
      setAddressLinesText(client?.addressLines ? client.addressLines.join("\n") : "");
      setUsesWcc(client?.usesWcc ?? false);
      setUsesCateringBreakdown(client?.usesCateringBreakdown ?? false);
      setUsesRigRateBreakdown(client?.usesRigRateBreakdown ?? false);
      setWccVendorNumber(client?.wccVendorNumber || "");
      setWccAgreementNo(client?.wccAgreementNo || "");
      setInvoiceProfile(clientProfile(client as any));
      setDefaultNgn(String(clientDefaultBank(client, "NGN") ?? "none"));
      setDefaultUsd(String(clientDefaultBank(client, "USD") ?? "none"));
    }
  }, [open, client]);

  useEffect(() => {
    if (!open) return;
    setEmailTo((clientEmail?.toEmails ?? []).join(", "));
    setEmailCc((clientEmail?.ccEmails ?? []).join(", "));
    setRemindersEnabled(clientEmail?.remindersEnabled ?? true);
    setStatementTo((clientEmail?.statementToEmails ?? []).join(", "));
    setStatementCc((clientEmail?.statementCcEmails ?? []).join(", "));
  }, [open, clientEmail]);

  useEffect(() => {
    if (!open) return;
    setReportLabel(reportSettings?.label ?? "");
    setReportSplits((reportSettings?.splitKeywords ?? []).join(", "));
  }, [open, reportSettings]);

  // Catering/rig-rate breakdown can only be on while WCC is on — mirrors the
  // server-side invariant in routes/clients.ts so the switch can't be left
  // in a state the save would silently override.
  const handleUsesWccChange = (checked: boolean) => {
    setUsesWcc(checked);
    if (!checked) {
      setUsesCateringBreakdown(false);
      setUsesRigRateBreakdown(false);
    }
  };

  const isPending =
    createClient.isPending ||
    updateClient.isPending ||
    updateDefaultBanks.isPending ||
    updateClientEmail.isPending ||
    updateReportSettings.isPending;

  const handleSave = async () => {
    const days = parseInt(paymentTermsDays, 10);
    if (!code.trim() || !name.trim() || isNaN(days) || days < 0) {
      toast({
        title: "Missing or invalid fields",
        description: "Code, name, and a valid payment terms (days) are required.",
        variant: "destructive",
      });
      return;
    }

    const lines = addressLinesText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const payload = {
      code: code.trim(),
      name: name.trim(),
      paymentTermsDays: days,
      addressLines: lines,
      usesWcc,
      usesCateringBreakdown: usesWcc ? usesCateringBreakdown : false,
      usesRigRateBreakdown: usesWcc ? usesRigRateBreakdown : false,
      wccVendorNumber: usesWcc ? (wccVendorNumber.trim() || null) : null,
      wccAgreementNo: usesWcc ? (wccAgreementNo.trim() || null) : null,
      invoiceProfile,
    } as any;

    try {
      let savedId: number | undefined = client?.id;
      if (mode === "create") {
        const created = await createClient.mutateAsync({ data: payload });
        savedId = (created as { id?: number })?.id;
      } else if (client) {
        await updateClient.mutateAsync({ id: client.id, data: payload });
      }
      if (savedId) {
        await updateDefaultBanks.mutateAsync({
          clientId: savedId,
          data: {
            NGN: defaultNgn === "none" ? null : Number(defaultNgn),
            USD: defaultUsd === "none" ? null : Number(defaultUsd),
          },
        });
        await updateClientEmail.mutateAsync({
          clientId: savedId,
          data: {
            toEmails: parseEmailList(emailTo),
            ccEmails: parseEmailList(emailCc),
            remindersEnabled,
            statementToEmails: parseEmailList(statementTo),
            statementCcEmails: parseEmailList(statementCc),
          },
        });
        await updateReportSettings.mutateAsync({
          clientId: savedId,
          data: {
            label: reportLabel.trim(),
            splitKeywords: reportSplits.split(",").map((k) => k.trim()).filter(Boolean),
          },
        });
      }
      queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
      toast({ title: mode === "create" ? "Client added" : "Client updated" });
      onOpenChange(false);
    } catch (err) {
      toast({
        title: "Failed to save",
        description: apiErrorMessage(err, "Something went wrong. Please try again."),
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add client" : "Edit client"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="client-code">Code</Label>
            <Input
              id="client-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="e.g. BORR"
            />
            <p className="text-xs text-muted-foreground">
              Short, stable identifier used internally — changing this on an
              existing client can affect invoice numbering rules.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="client-name">Display name</Label>
            <Input
              id="client-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Borr International"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="client-address">Billing Address</Label>
            <textarea
              id="client-address"
              className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              value={addressLinesText}
              onChange={(e) => setAddressLinesText(e.target.value)}
              placeholder="Enter each line of the address on a new line"
            />
            <p className="text-xs text-muted-foreground">
              Enter each line of the address on a new line. The "Attention:" line is appended automatically on PDF generation.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="client-payment-terms">Payment terms (days)</Label>
            <Input
              id="client-payment-terms"
              type="number"
              min={0}
              value={paymentTermsDays}
              onChange={(e) => setPaymentTermsDays(e.target.value)}
              placeholder="e.g. 15"
            />
            <p className="text-xs text-muted-foreground">
              Days after an invoice is sent before it's due.
            </p>
          </div>
          <div className="space-y-3 rounded-md border border-input p-3">
            <div>
              <Label>Default bank accounts</Label>
              <p className="text-xs text-muted-foreground">
                Used automatically on new invoices for this client. You can still pick a
                different account on any invoice.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {([
                ["NGN", defaultNgn, setDefaultNgn],
                ["USD", defaultUsd, setDefaultUsd],
              ] as const).map(([cur, value, setValue]) => (
                <div key={cur} className="space-y-1">
                  <Label className="text-xs">{cur}</Label>
                  <Select value={value} onValueChange={setValue}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No default</SelectItem>
                      {activeBanks
                        .filter((a) => a.currency === cur)
                        .map((a) => (
                          <SelectItem key={a.id} value={String(a.id)}>
                            {a.bankName} — {a.accountNumber}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-3 rounded-md border border-input p-3">
            <div>
              <Label>Invoice email recipients</Label>
              <p className="text-xs text-muted-foreground">
                Filled in when you email a document "to client". Separate addresses with commas.
                The general CC (Settings → Email) is added automatically.
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="client-email-to" className="text-xs">To</Label>
              <Input id="client-email-to" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="ap@client.com" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="client-email-cc" className="text-xs">Extra CC for this client</Label>
              <Input id="client-email-cc" value={emailCc} onChange={(e) => setEmailCc(e.target.value)} placeholder="Optional" />
            </div>
            <div className="flex items-center justify-between pt-1">
              <div>
                <Label htmlFor="client-reminders" className="text-xs">Overdue reminders</Label>
                <p className="text-xs text-muted-foreground">Include this client in the weekly overdue reminder emails.</p>
              </div>
              <Switch id="client-reminders" checked={remindersEnabled} onCheckedChange={setRemindersEnabled} />
            </div>
          </div>
          <div className="space-y-3 rounded-md border border-input p-3">
            <div>
              <Label>Statement / ageing recipients (vendor services)</Label>
              <p className="text-xs text-muted-foreground">
                Where statements of account go. Leave empty to use the invoice recipients above.
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="client-statement-to" className="text-xs">To</Label>
              <Input id="client-statement-to" value={statementTo} onChange={(e) => setStatementTo(e.target.value)} placeholder="vendorservices@client.com" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="client-statement-cc" className="text-xs">CC</Label>
              <Input id="client-statement-cc" value={statementCc} onChange={(e) => setStatementCc(e.target.value)} placeholder="Optional" />
            </div>
          </div>
          <div className="space-y-2 rounded-md border border-input p-3">
            <p className="text-sm font-medium">Monday report</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="client-report-label" className="text-xs">Name in the report</Label>
                <Input id="client-report-label" value={reportLabel} onChange={(e) => setReportLabel(e.target.value)} placeholder="Blank = client code" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="client-report-splits" className="text-xs">Split by (comma separated)</Label>
                <Input id="client-report-splits" value={reportSplits} onChange={(e) => setReportSplits(e.target.value)} placeholder="e.g. NATT, Q7000" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              A split word found in the rig/well, location, PO or description shows the invoice as "Name Word".
            </p>
          </div>
          <div className="space-y-2 rounded-md border border-input p-3">
            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="client-uses-wcc">Uses Work Completion Certificates (WCC)</Label>
                <p className="text-xs text-muted-foreground">
                  Turn this on if this client requires WCCs. Enables WCC as a
                  document type for this client and lets you set vendor
                  defaults below, reused on every new WCC.
                </p>
              </div>
              <Switch id="client-uses-wcc" checked={usesWcc} onCheckedChange={handleUsesWccChange} />
            </div>
            {usesWcc && (
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="space-y-2">
                  <Label htmlFor="client-wcc-vendor-number">Vendor number</Label>
                  <Input
                    id="client-wcc-vendor-number"
                    value={wccVendorNumber}
                    onChange={(e) => setWccVendorNumber(e.target.value)}
                    placeholder="Assigned by this client"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="client-wcc-agreement-no">Agreement no.</Label>
                  <Input
                    id="client-wcc-agreement-no"
                    value={wccAgreementNo}
                    onChange={(e) => setWccAgreementNo(e.target.value)}
                    placeholder="Uniterm agreement no."
                  />
                </div>
                <p className="col-span-2 text-xs text-muted-foreground">
                  Prefilled on every new WCC for this client — still editable per WCC.
                </p>

                <div className="col-span-2 flex items-center justify-between rounded-md border border-input p-3 mt-1">
                  <div>
                    <Label htmlFor="client-uses-catering-breakdown">Uses catering analysis breakdown</Label>
                    <p className="text-xs text-muted-foreground">
                      For CATERING WCCs, enter raw monthly headcounts and derive
                      Extra Breakfast / Extra Lunch-Dinner / Personnel in Full
                      Accommodation instead of entering quantities directly.
                    </p>
                  </div>
                  <Switch
                    id="client-uses-catering-breakdown"
                    checked={usesCateringBreakdown}
                    onCheckedChange={setUsesCateringBreakdown}
                  />
                </div>

                <div className="col-span-2 flex items-center justify-between rounded-md border border-input p-3 mt-1">
                  <div>
                    <Label htmlFor="client-uses-rig-rate-breakdown">Uses rig rate analysis breakdown</Label>
                    <p className="text-xs text-muted-foreground">
                      For RIG_RATE WCCs, enter day-by-day hours per rate and
                      derive billable days instead of entering hours worked /
                      billable days directly.
                    </p>
                  </div>
                  <Switch
                    id="client-uses-rig-rate-breakdown"
                    checked={usesRigRateBreakdown}
                    onCheckedChange={setUsesRigRateBreakdown}
                  />
                </div>
              </div>
            )}
          </div>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Invoice layout and form defaults</summary>
            <p className="mt-1 mb-3 text-xs text-muted-foreground">
              How this client's invoices look and what the invoice form fills in for them.
            </p>
            <ClientInvoiceLayoutFields value={invoiceProfile} onChange={setInvoiceProfile} />
          </details>
        </div>
        <DialogFooter>
          <Button onClick={handleSave} disabled={isPending}>
            {isPending ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ClientsTab() {
  const { data: clientsResponse, isLoading } = useListClients();
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<
    { id: number; code: string; name: string; paymentTermsDays: number; addressLines?: string[]; usesWcc?: boolean; wccVendorNumber?: string | null; wccAgreementNo?: string | null } | undefined
  >(undefined);

  const openCreate = () => {
    setEditingClient(undefined);
    setDialogOpen(true);
  };
  const openEdit = (c: { id: number; code: string; name: string; paymentTermsDays: number; addressLines?: string[]; usesWcc?: boolean; wccVendorNumber?: string | null; wccAgreementNo?: string | null }) => {
    setEditingClient(c);
    setDialogOpen(true);
  };

  if (isLoading) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  return (
    <div className="bg-card border rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between p-4 border-b">
        <p className="text-sm text-muted-foreground">
          {clients.length} client{clients.length === 1 ? "" : "s"}
        </p>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4 mr-1" />
          Add client
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Display name</TableHead>
            <TableHead>Payment terms</TableHead>
            <TableHead>WCC</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {clients.map((c) => (
            <TableRow key={c.id}>
              <TableCell className="font-medium">{c.code}</TableCell>
              <TableCell>{c.name}</TableCell>
              <TableCell>{c.paymentTermsDays} days</TableCell>
              <TableCell>
                {c.usesWcc && <Badge variant="secondary">WCC</Badge>}
              </TableCell>
              <TableCell>
                <Button aria-label="Edit" variant="ghost" size="icon" onClick={() => openEdit(c)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <ClientDialog
        mode={editingClient ? "edit" : "create"}
        client={editingClient}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </div>
  );
}

// ── Bank Accounts tab ──
type BankAccountFormState = {
  bankName: string;
  bankAddress: string;
  branch: string;
  accountName: string;
  accountNumber: string;
  sortCode: string;
  swiftCode: string;
  abaNumber: string;
  correspondentBankName: string;
  correspondentBankAddress: string;
  correspondentAccountNumber: string;
  correspondentSwiftCode: string;
  currency: "NGN" | "USD";
  active: boolean;
};

const EMPTY_BANK_ACCOUNT_FORM: BankAccountFormState = {
  bankName: "",
  bankAddress: "",
  branch: "",
  accountName: "",
  accountNumber: "",
  sortCode: "",
  swiftCode: "",
  abaNumber: "",
  correspondentBankName: "",
  correspondentBankAddress: "",
  correspondentAccountNumber: "",
  correspondentSwiftCode: "",
  currency: "NGN",
  active: true,
};

function toFormState(account?: BankAccount): BankAccountFormState {
  if (!account) return EMPTY_BANK_ACCOUNT_FORM;
  return {
    bankName: account.bankName,
    bankAddress: account.bankAddress || "",
    branch: account.branch || "",
    accountName: account.accountName,
    accountNumber: account.accountNumber,
    sortCode: account.sortCode || "",
    swiftCode: account.swiftCode || "",
    abaNumber: account.abaNumber || "",
    correspondentBankName: account.correspondentBankName || "",
    correspondentBankAddress: account.correspondentBankAddress || "",
    correspondentAccountNumber: account.correspondentAccountNumber || "",
    correspondentSwiftCode: account.correspondentSwiftCode || "",
    currency: (account.currency as "NGN" | "USD") || "NGN",
    active: account.active,
  };
}

function BankAccountDialog({
  mode,
  account,
  open,
  onOpenChange,
}: {
  mode: "create" | "edit";
  account?: BankAccount;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const createAccount = useCreateBankAccount();
  const updateAccount = useUpdateBankAccount();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<BankAccountFormState>(EMPTY_BANK_ACCOUNT_FORM);

  useEffect(() => {
    if (open) setForm(toFormState(account));
  }, [open, account]);

  const set = <K extends keyof BankAccountFormState>(key: K, value: BankAccountFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const isPending = createAccount.isPending || updateAccount.isPending;

  const handleSave = async () => {
    if (!form.bankName.trim() || !form.accountName.trim() || !form.accountNumber.trim()) {
      toast({
        title: "Missing fields",
        description: "Bank name, account name, and account number are required.",
        variant: "destructive",
      });
      return;
    }
    const payload = {
      bankName: form.bankName.trim(),
      bankAddress: form.bankAddress.trim() || null,
      branch: form.branch.trim() || null,
      accountName: form.accountName.trim(),
      accountNumber: form.accountNumber.trim(),
      sortCode: form.sortCode.trim() || null,
      swiftCode: form.swiftCode.trim() || null,
      abaNumber: form.abaNumber.trim() || null,
      correspondentBankName: form.correspondentBankName.trim() || null,
      correspondentBankAddress: form.correspondentBankAddress.trim() || null,
      correspondentAccountNumber: form.correspondentAccountNumber.trim() || null,
      correspondentSwiftCode: form.correspondentSwiftCode.trim() || null,
      currency: form.currency,
      active: form.active,
    };
    try {
      if (mode === "create") {
        await createAccount.mutateAsync({ data: payload });
      } else if (account) {
        await updateAccount.mutateAsync({ id: account.id, data: payload });
      }
      queryClient.invalidateQueries({ queryKey: getListBankAccountsQueryKey() });
      toast({ title: mode === "create" ? "Bank account added" : "Bank account updated" });
      onOpenChange(false);
    } catch (err) {
      toast({
        title: "Failed to save",
        description: "Something went wrong. Please try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add bank account" : "Edit bank account"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Bank name</Label>
              <Input value={form.bankName} onChange={(e) => set("bankName", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Currency</Label>
              <Select value={form.currency} onValueChange={(v) => set("currency", v as "NGN" | "USD")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NGN">NGN</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label>Bank address</Label>
            <Input value={form.bankAddress} onChange={(e) => set("bankAddress", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Branch</Label>
              <Input value={form.branch} onChange={(e) => set("branch", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Sort code</Label>
              <Input value={form.sortCode} onChange={(e) => set("sortCode", e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Account name</Label>
              <Input value={form.accountName} onChange={(e) => set("accountName", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Account number</Label>
              <Input value={form.accountNumber} onChange={(e) => set("accountNumber", e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Swift code</Label>
              <Input value={form.swiftCode} onChange={(e) => set("swiftCode", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>ABA / routing number</Label>
              <Input value={form.abaNumber} onChange={(e) => set("abaNumber", e.target.value)} />
            </div>
          </div>

          <p className="text-xs font-medium text-muted-foreground pt-2 border-t">
            Correspondent bank (optional — for international wires routed
            through an intermediary bank)
          </p>
          <div className="space-y-2">
            <Label>Correspondent bank name</Label>
            <Input
              value={form.correspondentBankName}
              onChange={(e) => set("correspondentBankName", e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Correspondent bank address</Label>
            <Input
              value={form.correspondentBankAddress}
              onChange={(e) => set("correspondentBankAddress", e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Correspondent account number</Label>
              <Input
                value={form.correspondentAccountNumber}
                onChange={(e) => set("correspondentAccountNumber", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Correspondent swift code</Label>
              <Input
                value={form.correspondentSwiftCode}
                onChange={(e) => set("correspondentSwiftCode", e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t">
            <Label htmlFor="account-active">Active</Label>
            <Switch
              id="account-active"
              checked={form.active}
              onCheckedChange={(checked) => set("active", checked)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSave} disabled={isPending}>
            {isPending ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BankAccountsTab() {
  const { data: accountsResponse, isLoading } = useListBankAccounts();
  const accounts = Array.isArray(accountsResponse) ? accountsResponse : [];

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | undefined>(undefined);

  const openCreate = () => {
    setEditingAccount(undefined);
    setDialogOpen(true);
  };
  const openEdit = (a: BankAccount) => {
    setEditingAccount(a);
    setDialogOpen(true);
  };

  if (isLoading) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  return (
    <div className="bg-card border rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between p-4 border-b">
        <p className="text-sm text-muted-foreground">
          {accounts.length} account{accounts.length === 1 ? "" : "s"} — not yet used by
          invoice generation
        </p>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4 mr-1" />
          Add account
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Bank</TableHead>
            <TableHead>Account name</TableHead>
            <TableHead>Account number</TableHead>
            <TableHead>Currency</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.map((a) => (
            <TableRow key={a.id}>
              <TableCell className="font-medium">{a.bankName}</TableCell>
              <TableCell>{a.accountName}</TableCell>
              <TableCell className="font-mono text-sm">{a.accountNumber}</TableCell>
              <TableCell>{a.currency}</TableCell>
              <TableCell>
                <Badge variant={a.active ? "default" : "secondary"}>
                  {a.active ? "Active" : "Inactive"}
                </Badge>
              </TableCell>
              <TableCell>
                <Button aria-label="Edit" variant="ghost" size="icon" onClick={() => openEdit(a)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <BankAccountDialog
        mode={editingAccount ? "edit" : "create"}
        account={editingAccount}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </div>
  );
}

export default function SettingsPage() {
  const [location, navigate] = useLocation();

  const section = (() => {
    const path = location.replace(/\/+$/, "");

    switch (path) {
      case "/settings/clients":
        return "clients";

      case "/settings/bank-accounts":
        return "bank-accounts";

      case "/settings/locations":
        return "locations";

      case "/settings/email":
        return "email";

      case "/settings/sap":
        return "sap";

      case "/settings/automations":
        return "automations";

      case "/settings/users":
        return "users";

      case "/settings/audit":
        return "audit";

      case "/settings/company":
      case "/settings":
      default:
        return "company";
    }
  })();

  const isAdmin = useHasRole("ADMIN");

  const handleSectionChange = (value: string) => {
    navigate(
      value === "company"
        ? "/settings"
        : `/settings/${value}`
    );
  };

  return (
      <div className="space-y-6">
      <Tabs
        value={section}
        onValueChange={handleSectionChange}
      >
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <TabsList className="w-max">
          <TabsTrigger value="company">
            Company
          </TabsTrigger>

          <TabsTrigger value="clients">
            Clients
          </TabsTrigger>

          <TabsTrigger value="bank-accounts">
            Bank Accounts
          </TabsTrigger>

          <TabsTrigger value="locations">
            Locations
          </TabsTrigger>

          <TabsTrigger value="email">
            Email
          </TabsTrigger>

          <TabsTrigger value="sap">
            SAP
          </TabsTrigger>

          <TabsTrigger value="automations">
            Automations
          </TabsTrigger>

          {isAdmin && (
            <TabsTrigger value="users">
              Users & roles
            </TabsTrigger>
          )}

          {isAdmin && (
            <TabsTrigger value="audit">
              Audit log
            </TabsTrigger>
          )}
        </TabsList>
        </div>

        <TabsContent value="company" className="mt-6">
  <CompanyTab />
</TabsContent>

<TabsContent value="clients" className="mt-6">
  <ClientsTab />
</TabsContent>

<TabsContent value="bank-accounts" className="mt-6">
  <BankAccountsTab />
</TabsContent>

<TabsContent value="locations" className="mt-6">
  <LocationsTab />
</TabsContent>

<TabsContent value="email" className="mt-6">
  <EmailTab />
</TabsContent>

<TabsContent value="sap" className="mt-6">
  <SapTab />
</TabsContent>

<TabsContent value="automations" className="mt-6">
  <AutomationsTab />
</TabsContent>

{isAdmin && (
  <TabsContent value="users" className="mt-6">
    <UsersTab />
  </TabsContent>
)}

{isAdmin && (
  <TabsContent value="audit" className="mt-6">
    <AuditTab />
  </TabsContent>
)}
      </Tabs>
    </div>
  );
}