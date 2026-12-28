import { confirmDialog } from "@/components/feedback";
import { useEffect, useState } from "react";
import {
  useListClients,
  useListLocations,
  useCreateLocation,
  useUpdateLocation,
  useDuplicateLocation,
  useDeleteLocation,
  useGetLocation,
  useCreateLocationRate,
  useUpdateLocationRate,
  useUpdateLocationCateringPrice,
  useCreateLocationPaymentSplit,
  useUpdateLocationPaymentSplit,
  useDeleteLocationPaymentSplit,
  useListBankAccounts,
  getListLocationsQueryKey,
  getGetLocationQueryKey,
  type Location,
  type LocationRate,
  type LocationPaymentSplit,
  type BankAccount,
  useLocationExchangeRate,
  useSetLocationExchangeRate,
  apiErrorMessage,
} from "@/api-client";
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
} from "@/components/ui/dialog";
import { Plus, Pencil, Settings2, Trash2, Copy } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import React from "react";

const CATERING_LABELS: Record<string, string> = {
  EXTRA_BREAKFAST: "Extra breakfast",
  EXTRA_LUNCH_DINNER: "Extra lunch / dinner",
  FULL_ACCOMMODATION: "Full accommodation",
  ACCOMMODATION_WITHOUT_FOOD: "Accommodation without food",
};
const CATERING_ORDER = [
  "EXTRA_BREAKFAST",
  "EXTRA_LUNCH_DINNER",
  "FULL_ACCOMMODATION",
  "ACCOMMODATION_WITHOUT_FOOD",
];

// ── Create/edit location dialog ──
function LocationDialog({
  mode,
  location,
  clientId,
  clientUsesWcc,
  open,
  onOpenChange,
}: {
  mode: "create" | "edit";
  location?: Location;
  clientId: number;
  clientUsesWcc?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const createLocation = useCreateLocation();
  const updateLocation = useUpdateLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [sharePercent, setSharePercent] = useState("");
  const [active, setActive] = useState(true);
  const [wccWellName, setWccWellName] = useState("");
  const [wccNetworkAct, setWccNetworkAct] = useState("");

  useEffect(() => {
    if (open) {
      setName(location?.name || "");
      setSharePercent(location ? String(location.companySharePercent) : "");
      setActive(location?.active ?? true);
      setWccWellName(location?.wccWellName || "");
      setWccNetworkAct(location?.wccNetworkAct || "");
    }
  }, [open, location]);

  const isPending = createLocation.isPending || updateLocation.isPending;

  const handleSave = async () => {
    const share = parseFloat(sharePercent);
    if (!name.trim() || isNaN(share) || share < 0 || share > 100) {
      toast({
        title: "Missing or invalid fields",
        description: "Name and a company share % between 0-100 are required.",
        variant: "destructive",
      });
      return;
    }
    const wccFields = clientUsesWcc
      ? { wccWellName: wccWellName.trim() || null, wccNetworkAct: wccNetworkAct.trim() || null }
      : {};
    try {
      if (mode === "create") {
        await createLocation.mutateAsync({
          data: { clientId, name: name.trim(), companySharePercent: share, active, ...wccFields },
        });
      } else if (location) {
        await updateLocation.mutateAsync({
          id: location.id,
          data: { clientId, name: name.trim(), companySharePercent: share, active, ...wccFields },
        });
      }
      queryClient.invalidateQueries({ queryKey: getListLocationsQueryKey({ clientId }) });
      toast({ title: mode === "create" ? "Location added" : "Location updated" });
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add location" : "Edit location"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Location A" />
          </div>
          <div className="space-y-2">
            <Label>Company share %</Label>
            <Input
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={sharePercent}
              onChange={(e) => setSharePercent(e.target.value)}
              placeholder="e.g. 30"
            />
            <p className="text-xs text-muted-foreground">
              Applies only to rig-rate invoices at this location.
            </p>
          </div>
          {clientUsesWcc && (
            <div className="grid grid-cols-2 gap-3 rounded-md border border-input p-3">
              <div className="col-span-2 space-y-1">
                <Label>WCC defaults</Label>
                <p className="text-xs text-muted-foreground">
                  Prefilled on every new WCC at this location — still editable per WCC.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="location-wcc-well-name">Well name</Label>
                <Input
                  id="location-wcc-well-name"
                  value={wccWellName}
                  onChange={(e) => setWccWellName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="location-wcc-network-act">Network / Act. / Act. El.</Label>
                <Input
                  id="location-wcc-network-act"
                  value={wccNetworkAct}
                  onChange={(e) => setWccNetworkAct(e.target.value)}
                />
              </div>
            </div>
          )}
          <div className="flex items-center justify-between pt-2 border-t">
            <Label htmlFor="location-active">Active</Label>
            <Switch id="location-active" checked={active} onCheckedChange={setActive} />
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

// ── Add/edit a rate, inline row form ──
function RateRow({ locationId, rate, clientUsesWcc }: { locationId: number; rate: LocationRate; clientUsesWcc?: boolean }) {
  const updateRate = useUpdateLocationRate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(rate.name);
  const [agreementNo, setAgreementNo] = useState(rate.agreementNo || "");
  const [usdDailyRate, setUsdDailyRate] = useState(String(rate.usddailyRate || 0));
  const [ngnDailyRate, setNgnDailyRate] = useState(String(rate.ngndailyRate || 0));
  const [active, setActive] = useState(rate.active);

  const handleSave = async () => {
    const usdNum = parseFloat(usdDailyRate);
    const ngnNum = parseFloat(ngnDailyRate);
    if (!name.trim() || isNaN(usdNum) || usdNum < 0 || isNaN(ngnNum) || ngnNum < 0) {
      toast({ title: "Invalid rate values", variant: "destructive" });
      return;
    }
    try {
      await updateRate.mutateAsync({
        id: rate.id,
        data: { 
          name: name.trim(), 
          usddailyRate: usdNum, 
          ngndailyRate: ngnNum, 
          active,
          agreementNo: agreementNo.trim() || null
        },
      });
      queryClient.invalidateQueries({ queryKey: getGetLocationQueryKey(locationId) });
      setEditing(false);
    } catch {
      toast({ title: "Failed to save rate", variant: "destructive" });
    }
  };

  if (editing) {
    return (
      <TableRow>
        <TableCell>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 min-w-[120px]" />
        </TableCell>
        {clientUsesWcc && (
          <TableCell>
            <Input value={agreementNo} onChange={(e) => setAgreementNo(e.target.value)} placeholder="Agrmnt #" className="h-8 min-w-[100px]" />
          </TableCell>
        )}
        <TableCell>
          <Input
            type="number"
            value={usdDailyRate}
            onChange={(e) => setUsdDailyRate(e.target.value)}
            className="h-8 w-24"
          />
        </TableCell>
        <TableCell>
          <Input
            type="number"
            value={ngnDailyRate}
            onChange={(e) => setNgnDailyRate(e.target.value)}
            className="h-8 w-24"
          />
        </TableCell>
        <TableCell>
          <Switch checked={active} onCheckedChange={setActive} />
        </TableCell>
        <TableCell>
          <Button size="sm" onClick={handleSave} disabled={updateRate.isPending}>
            Save
          </Button>
        </TableCell>
      </TableRow>
    );
  }

  return (
    <TableRow>
      <TableCell className="font-medium">{rate.name}</TableCell>
      {clientUsesWcc && (
        <TableCell className="text-muted-foreground">{rate.agreementNo || "—"}</TableCell>
      )}
      <TableCell>${(rate.usddailyRate || 0).toLocaleString()} / day</TableCell>
      <TableCell>₦{(rate.ngndailyRate || 0).toLocaleString()} / day</TableCell>
      <TableCell>
        <Badge variant={rate.active ? "default" : "secondary"}>
          {rate.active ? "Active" : "Inactive"}
        </Badge>
      </TableCell>
      <TableCell>
        <Button aria-label="Edit" variant="ghost" size="icon" onClick={() => setEditing(true)}>
          <Pencil className="h-4 w-4" />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function AddRateRow({ locationId, clientUsesWcc }: { locationId: number; clientUsesWcc?: boolean }) {
  const createRate = useCreateLocationRate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [agreementNo, setAgreementNo] = useState("");
  const [usdDailyRate, setUsdDailyRate] = useState("");
  const [ngnDailyRate, setNgnDailyRate] = useState("");

  const handleAdd = async () => {
    const usdNum = parseFloat(usdDailyRate) || 0;
    const ngnNum = parseFloat(ngnDailyRate) || 0;
    
    if (!name.trim() || (usdNum === 0 && ngnNum === 0)) {
      toast({ title: "Enter a name and at least one valid daily rate", variant: "destructive" });
      return;
    }
    try {
      await createRate.mutateAsync({
        id: locationId,
        data: { 
          name: name.trim(), 
          usddailyRate: usdNum, 
          ngndailyRate: ngnNum, 
          active: true,
          agreementNo: agreementNo.trim() || null
        },
      });
      queryClient.invalidateQueries({ queryKey: getGetLocationQueryKey(locationId) });
      setName("");
      setAgreementNo("");
      setUsdDailyRate("");
      setNgnDailyRate("");
    } catch {
      toast({ title: "Failed to add rate", variant: "destructive" });
    }
  };

  return (
    <TableRow>
      <TableCell>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New rate name"
          className="h-8 min-w-[120px]"
        />
      </TableCell>
      {clientUsesWcc && (
        <TableCell>
          <Input 
            value={agreementNo} 
            onChange={(e) => setAgreementNo(e.target.value)} 
            placeholder="Agrmnt #" 
            className="h-8 min-w-[100px]" 
          />
        </TableCell>
      )}
      <TableCell>
        <Input
          type="number"
          value={usdDailyRate}
          onChange={(e) => setUsdDailyRate(e.target.value)}
          placeholder="USD rate"
          className="h-8 w-24"
        />
      </TableCell>
      <TableCell>
        <Input
          type="number"
          value={ngnDailyRate}
          onChange={(e) => setNgnDailyRate(e.target.value)}
          placeholder="NGN rate"
          className="h-8 w-24"
        />
      </TableCell>
      <TableCell />
      <TableCell>
        <Button size="sm" variant="outline" onClick={handleAdd} disabled={createRate.isPending}>
          <Plus className="h-3 w-3 mr-1" />
          Add
        </Button>
      </TableCell>
    </TableRow>
  );
}

function CateringPriceRow({
  locationId,
  category,
  ngndailyRate,
  usddailyRate,
  id,
  agreementNo,
  clientUsesWcc,
}: {
  locationId: number;
  category: string;
  ngndailyRate: number;
  usddailyRate: number;
  id: number;
  agreementNo?: string;
  clientUsesWcc?: boolean;
}) {
  const updatePrice = useUpdateLocationCateringPrice();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [usdValue, setUsdValue] = useState(String(usddailyRate || 0));
  const [ngnValue, setNgnValue] = useState(String(ngndailyRate || 0));
  const [agrmnt, setAgrmnt] = useState(agreementNo || "");

  const isDirty = parseFloat(usdValue) !== usddailyRate || parseFloat(ngnValue) !== ngndailyRate || agrmnt !== (agreementNo || "");

  const handleSave = async () => {
    const usdNum = parseFloat(usdValue);
    const ngnNum = parseFloat(ngnValue);
    if (isNaN(usdNum) || usdNum < 0 || isNaN(ngnNum) || ngnNum < 0) {
      toast({ title: "Invalid price", variant: "destructive" });
      return;
    }
    try {
      await updatePrice.mutateAsync({ 
        id, 
        data: { 
          usddailyRate: usdNum, 
          ngndailyRate: ngnNum,
          agreementNo: agrmnt.trim() || null
        } 
      });
      queryClient.invalidateQueries({ queryKey: getGetLocationQueryKey(locationId) });
      toast({ title: "Catering price updated" });
    } catch {
      toast({ title: "Failed to save", variant: "destructive" });
    }
  };

  return (
    <TableRow>
      <TableCell className="font-medium">{CATERING_LABELS[category] || category}</TableCell>
      {clientUsesWcc && (
        <TableCell>
          <Input
            value={agrmnt}
            onChange={(e) => setAgrmnt(e.target.value)}
            placeholder="Agrmnt #"
            className="h-8 min-w-[100px]"
          />
        </TableCell>
      )}
      <TableCell>
        <Input
          type="number"
          value={usdValue}
          onChange={(e) => setUsdValue(e.target.value)}
          className="h-8 w-24"
        />
      </TableCell>
      <TableCell>
        <Input
          type="number"
          value={ngnValue}
          onChange={(e) => setNgnValue(e.target.value)}
          className="h-8 w-24"
        />
      </TableCell>
      <TableCell>
        <Button size="sm" variant="outline" onClick={handleSave} disabled={!isDirty || updatePrice.isPending}>
          Save
        </Button>
      </TableCell>
    </TableRow>
  );
}

// ── Payment splits section ──
function AddSplitRow({
  locationId,
  bankAccounts,
  remainingPercent,
  splitType,
  usedCurrencies,
}: {
  locationId: number;
  bankAccounts: BankAccount[];
  remainingPercent: number;
  splitType: "PERCENT" | "CURRENCY";
  usedCurrencies: string[];
}) {
  const createSplit = useCreateLocationPaymentSplit();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [bankAccountId, setBankAccountId] = useState<string>("");
  const [percent, setPercent] = useState("");
  const [payableIn, setPayableIn] = useState<"USD" | "NGN" | "EUR" | "GBP">("USD");

  // Only bank accounts that actually pay out in the selected currency can be
  // attached — a split's payable currency and its bank account's currency
  // must match.
  const filteredAccounts = bankAccounts.filter((a) => a.currency === payableIn);

  const handleAdd = async () => {
    if (!bankAccountId) {
      toast({ title: "Choose a bank account", variant: "destructive" });
      return;
    }
    let pct: number | null = null;
    if (splitType === "PERCENT") {
      pct = parseFloat(percent);
      if (isNaN(pct) || pct <= 0 || pct > 100) {
        toast({ title: "Enter a valid percent", variant: "destructive" });
        return;
      }
    }
    try {
      await createSplit.mutateAsync({
        id: locationId,
        data: {
          bankAccountId: Number(bankAccountId),
          splitType,
          percent: splitType === "PERCENT" ? pct : null,
          payableIn,
        },
      });
      queryClient.invalidateQueries({ queryKey: getGetLocationQueryKey(locationId) });
      setBankAccountId("");
      setPercent("");
      setPayableIn("USD");
    } catch {
      toast({ title: "Failed to add split", variant: "destructive" });
    }
  };

  return (
    <TableRow>
      <TableCell>
        <Select value={payableIn} onValueChange={(value) => { setPayableIn(value as "USD" | "NGN" | "EUR" | "GBP"); setBankAccountId(""); }}>
          <SelectTrigger className="h-8">
            <SelectValue placeholder="Payable in" />
          </SelectTrigger>
          <SelectContent>
            {(["USD", "NGN", "EUR", "GBP"] as const).map((c) => (
              <SelectItem key={c} value={c} disabled={splitType === "CURRENCY" && usedCurrencies.includes(c)}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell>
        <Select value={bankAccountId} onValueChange={setBankAccountId}>
          <SelectTrigger className="h-8">
            <SelectValue placeholder={filteredAccounts.length ? "Bank account" : `No ${payableIn} account`} />
          </SelectTrigger>
          <SelectContent>
            {filteredAccounts.map((a) => (
              <SelectItem key={a.id} value={String(a.id)}>
                {a.bankName} — {a.accountNumber}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell>
        {splitType === "PERCENT" ? (
          <Input
            type="number"
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
            placeholder={`e.g. ${remainingPercent > 0 ? remainingPercent : 100}`}
            className="h-8 w-24"
          />
        ) : (
          <span className="text-xs text-muted-foreground">100% of {payableIn} lines</span>
        )}
      </TableCell>
      <TableCell>
        <Button size="sm" variant="outline" onClick={handleAdd} disabled={createSplit.isPending || !filteredAccounts.length}>
          <Plus className="h-3 w-3 mr-1" />
          Add
        </Button>
      </TableCell>
    </TableRow>
  );
}

function SplitRow({
  locationId,
  split,
  bankAccounts,
}: {
  locationId: number;
  split: LocationPaymentSplit;
  bankAccounts: BankAccount[];
}) {
  const updateSplit = useUpdateLocationPaymentSplit();
  const deleteSplit = useDeleteLocationPaymentSplit();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [bankAccountId, setBankAccountId] = useState(String(split.bankAccountId));
  const [percent, setPercent] = useState(split.percent != null ? String(split.percent) : "");
  const [payableIn, setPayableIn] = useState<"USD" | "NGN" | "EUR" | "GBP">(split.payableIn as "USD" | "NGN" | "EUR" | "GBP");

  const account = bankAccounts.find((a) => a.id === split.bankAccountId);
  const filteredAccounts = bankAccounts.filter((a) => a.currency === payableIn);

  const handleSave = async () => {
    let pct: number | null = null;
    if (split.splitType === "PERCENT") {
      pct = parseFloat(percent);
      if (isNaN(pct) || pct <= 0 || pct > 100) {
        toast({ title: "Invalid percent", variant: "destructive" });
        return;
      }
    }
    if (!bankAccountId) {
      toast({ title: "Choose a bank account", variant: "destructive" });
      return;
    }
    try {
      await updateSplit.mutateAsync({
        id: split.id,
        data: {
          bankAccountId: Number(bankAccountId),
          splitType: split.splitType,
          percent: split.splitType === "PERCENT" ? pct : null,
          payableIn,
        },
      });
      queryClient.invalidateQueries({ queryKey: getGetLocationQueryKey(locationId) });
      setEditing(false);
    } catch {
      toast({ title: "Failed to save split", variant: "destructive" });
    }
  };

  const handleDelete = async () => {
    try {
      await deleteSplit.mutateAsync({ id: split.id });
      queryClient.invalidateQueries({ queryKey: getGetLocationQueryKey(locationId) });
    } catch {
      toast({ title: "Failed to remove split", variant: "destructive" });
    }
  };

  if (editing) {
    return (
      <TableRow>
        <TableCell>
          <Select value={payableIn} onValueChange={(value) => { setPayableIn(value as "USD" | "NGN" | "EUR" | "GBP"); setBankAccountId(""); }}>
            <SelectTrigger className="h-8">
              <SelectValue placeholder="Payable in" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD</SelectItem>
              <SelectItem value="NGN">NGN</SelectItem>
              <SelectItem value="EUR">EUR</SelectItem>
              <SelectItem value="GBP">GBP</SelectItem>
            </SelectContent>
          </Select>
        </TableCell>
        <TableCell>
          <Select value={bankAccountId} onValueChange={setBankAccountId}>
            <SelectTrigger className="h-8">
              <SelectValue placeholder={filteredAccounts.length ? "Bank account" : `No ${payableIn} account`} />
            </SelectTrigger>
            <SelectContent>
              {filteredAccounts.map((a) => (
                <SelectItem key={a.id} value={String(a.id)}>
                  {a.bankName} — {a.accountNumber}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </TableCell>
        <TableCell>
          {split.splitType === "PERCENT" ? (
            <Input
              type="number"
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              className="h-8 w-24"
            />
          ) : (
            <span className="text-xs text-muted-foreground">100% of {payableIn} lines</span>
          )}
        </TableCell>
        <TableCell>
          <Button size="sm" onClick={handleSave} disabled={updateSplit.isPending || !filteredAccounts.length}>
            Save
          </Button>
        </TableCell>
      </TableRow>
    );
  }

  return (
    <TableRow>
      <TableCell>{split.payableIn}</TableCell>
      <TableCell className="font-medium">
        {account ? `${account.bankName} — ${account.accountNumber}` : "Unknown account"}
      </TableCell>
      <TableCell>
        {split.splitType === "PERCENT" ? `${split.percent}%` : "100% of currency"}
      </TableCell>
      <TableCell>
        <div className="flex gap-1">
          <Button aria-label="Edit" variant="ghost" size="icon" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button aria-label="Delete" variant="ghost" size="icon" onClick={handleDelete} disabled={deleteSplit.isPending}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function PaymentSplitsSection({
  location,
}: {
  location: Location & { paymentSplits: LocationPaymentSplit[], rates: LocationRate[] };
}) {
  const { data: bankAccountsResponse } = useListBankAccounts();
  const bankAccounts = Array.isArray(bankAccountsResponse)
    ? bankAccountsResponse.filter((a) => a.active)
    : [];

  // A Location's splits are all PERCENT or all CURRENCY (enforced by the
  // backend). Once any split exists it locks in the mode; an empty Location
  // defaults to PERCENT, which is the common case for single-currency sites.

  const hasUSD = location.rates.some(
  (r) => Number(r.usddailyRate) > 0
);

const hasNGN = location.rates.some(
  (r) => Number(r.ngndailyRate) > 0
);

const dual_mode = hasUSD && hasNGN;

const currentMode: "PERCENT" | "CURRENCY" =
  location.paymentSplits[0]?.splitType === "CURRENCY"
    ? "CURRENCY"
    : location.paymentSplits[0]?.splitType === "PERCENT"
      ? "PERCENT"
      : dual_mode
        ? "CURRENCY"
        : "PERCENT";

  const total = location.paymentSplits.reduce((sum, s) => sum + (s.percent ?? 0), 0);
  const remaining = 100 - total;
  const usedCurrencies = location.paymentSplits.map((s) => s.payableIn);

  const canAddMore =
    currentMode === "PERCENT" ? remaining > 0 : usedCurrencies.length < 4;

  return (
    <div>
      <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
        Payment splits
        {currentMode === "PERCENT" ? (
          <Badge variant={total === 100 || total === 0 ? "default" : "secondary"}>
            {total}% of 100%
          </Badge>
        ) : (
          <Badge variant="default">Currency split</Badge>
        )}
      </h4>
      <p className="text-xs text-muted-foreground mb-2">
        {currentMode === "PERCENT"
          ? "Percentage splits apply when this location's invoices are billed in a single currency. If an invoice ends up mixing NGN and USD line items, each currency is instead routed 100% to its own bank account automatically — no split configuration needed for that case."
          : "This location routes NGN and USD amounts to their own dedicated bank accounts (100% each), for locations that always invoice in both currencies. Delete all splits to switch back to percentage mode."}
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Payable in</TableHead>
            <TableHead>Bank account</TableHead>
            <TableHead>Share</TableHead>
            <TableHead className="w-24" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {location.paymentSplits.map((s) => (
            <SplitRow key={s.id} locationId={location.id} split={s} bankAccounts={bankAccounts} />
          ))}
          {canAddMore && (
            <AddSplitRow
              locationId={location.id}
              bankAccounts={bankAccounts}
              remainingPercent={remaining}
              splitType={currentMode}
              usedCurrencies={usedCurrencies}
            />
          )}
        </TableBody>
      </Table>
    </div>
  );
}


// ── Location detail dialog: rates + catering prices ──
function LocationDetailDialog({
  locationId,
  open,
  onOpenChange,
}: {
  locationId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: location, isLoading } = useGetLocation(locationId ?? 0, {
    query: { enabled: !!locationId && open, queryKey: getGetLocationQueryKey(locationId ?? 0) },
  });
  const { data: clientsResponse } = useListClients();
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];
  const client = location ? clients.find((c) => c.id === location.clientId) : undefined;

  const sortedCateringPrices = location
    ? [...location.cateringPrices].sort(
        (a, b) => CATERING_ORDER.indexOf(a.category) - CATERING_ORDER.indexOf(b.category),
      )
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{location ? location.name : "Location"}</DialogTitle>
        </DialogHeader>
        {isLoading || !location ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="space-y-6">
            {client?.usesWcc && <LocationWccDefaults location={location} />}
            <LocationExchangeRateBox locationId={location.id} />
            <div>
              <h4 className="text-sm font-semibold mb-2">
                Rig rates <span className="text-muted-foreground font-normal">(company share: {location.companySharePercent}%)</span>
              </h4>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    {client?.usesWcc && <TableHead>Agreement No.</TableHead>}
                    <TableHead>USD Rate</TableHead>
                    <TableHead>NGN Rate</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-16" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {location.rates.map((r) => (
                    <RateRow key={r.id} locationId={location.id} rate={r} clientUsesWcc={client?.usesWcc} />
                  ))}
                  <AddRateRow locationId={location.id} clientUsesWcc={client?.usesWcc} />
                </TableBody>
              </Table>
            </div>

            <div>
              <h4 className="text-sm font-semibold mb-2">
                Catering prices <span className="text-muted-foreground font-normal">(company share does not apply)</span>
              </h4>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    {client?.usesWcc && <TableHead>Agreement No.</TableHead>}
                    <TableHead>USD Price</TableHead>
                    <TableHead>NGN Price</TableHead>
                    <TableHead className="w-20" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedCateringPrices.map((c) => (
                    <CateringPriceRow
                      key={c.id}
                      id={c.id}
                      locationId={location.id}
                      category={c.category}
                      usddailyRate={c.usddailyRate}
                      ngndailyRate={c.ngndailyRate}
                      agreementNo={(c as any).agreementNo}
                      clientUsesWcc={client?.usesWcc}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>

            <PaymentSplitsSection location={location} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Inline-editable WCC defaults (well name, network/act) shown in the
// location detail dialog when the location's client uses WCC. Saved
// independently of the rest of the location record.
function LocationWccDefaults({ location }: { location: Location }) {
  const updateLocation = useUpdateLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [wccWellName, setWccWellName] = useState(location.wccWellName || "");
  const [wccNetworkAct, setWccNetworkAct] = useState(location.wccNetworkAct || "");
  const loc = location as Location & { wccToEmails?: string[] | null; wccCcEmails?: string[] | null };
  const [toEmails, setToEmails] = useState((loc.wccToEmails ?? []).join(", "));
  const [ccEmails, setCcEmails] = useState((loc.wccCcEmails ?? []).join(", "));
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setWccWellName(location.wccWellName || "");
    setWccNetworkAct(location.wccNetworkAct || "");
    setToEmails((loc.wccToEmails ?? []).join(", "));
    setCcEmails((loc.wccCcEmails ?? []).join(", "));
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.id, location.wccWellName, location.wccNetworkAct, (loc.wccToEmails ?? []).join(), (loc.wccCcEmails ?? []).join()]);

  const splitEmails = (v: string) => v.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

  const handleSave = async () => {
    try {
      await updateLocation.mutateAsync({
        id: location.id,
        data: {
          clientId: location.clientId,
          name: location.name,
          companySharePercent: location.companySharePercent,
          active: location.active,
          wccWellName: wccWellName.trim() || null,
          wccNetworkAct: wccNetworkAct.trim() || null,
          wccToEmails: splitEmails(toEmails),
          wccCcEmails: splitEmails(ccEmails),
        } as any,
      });
      queryClient.invalidateQueries({ queryKey: getGetLocationQueryKey(location.id) });
      toast({ title: "WCC defaults updated" });
      setDirty(false);
    } catch (err) {
      toast({ title: "Failed to save", variant: "destructive" });
    }
  };

  return (
    <div>
      <h4 className="text-sm font-semibold mb-2">WCC defaults</h4>
      <div className="grid grid-cols-2 gap-3 rounded-md border border-input p-3">
        <div className="space-y-2">
          <Label htmlFor="location-detail-wcc-well-name">Well name</Label>
          <Input
            id="location-detail-wcc-well-name"
            value={wccWellName}
            onChange={(e) => {
              setWccWellName(e.target.value);
              setDirty(true);
            }}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="location-detail-wcc-network-act">Network / Act. / Act. El.</Label>
          <Input
            id="location-detail-wcc-network-act"
            value={wccNetworkAct}
            onChange={(e) => {
              setWccNetworkAct(e.target.value);
              setDirty(true);
            }}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="location-detail-wcc-to">Send WCCs to (To)</Label>
          <Input
            id="location-detail-wcc-to"
            placeholder="name@client.com, other@client.com"
            value={toEmails}
            onChange={(e) => {
              setToEmails(e.target.value);
              setDirty(true);
            }}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="location-detail-wcc-cc">CC</Label>
          <Input
            id="location-detail-wcc-cc"
            placeholder="optional"
            value={ccEmails}
            onChange={(e) => {
              setCcEmails(e.target.value);
              setDirty(true);
            }}
          />
        </div>
        <div className="col-span-2 flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Prefilled on every new WCC at this location — still editable per WCC. Emails: blank To uses the client's usual recipients.
          </p>
          <Button size="sm" variant="outline" onClick={handleSave} disabled={!dirty || updateLocation.isPending}>
            {updateLocation.isPending ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function DeleteLocationButton({ location }: { location: Location }) {
  const deleteLocation = useDeleteLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const handleDelete = async () => {
    if (
      !(await confirmDialog({
        title: `Delete "${location.name}"?`,
        description: "This removes its rates, catering prices, and payment splits. This can't be undone.",
        confirmText: "Delete",
        destructive: true,
      }))
    ) {
      return;
    }
    try {
      await deleteLocation.mutateAsync({ id: location.id });
      queryClient.invalidateQueries({ queryKey: getListLocationsQueryKey({ clientId: location.clientId }) });
      toast({ title: "Location deleted" });
    } catch (err) {
      const message =
        (err as { data?: { error?: string } } | undefined)?.data?.error ||
        "This location may still have generated invoices. Mark it inactive instead.";
      toast({ title: "Failed to delete location", description: message, variant: "destructive" });
    }
  };

  return (
    <Button aria-label="Delete" variant="ghost" size="icon" onClick={handleDelete} disabled={deleteLocation.isPending}>
      <Trash2 className="h-4 w-4" />
    </Button>
  );
}

// Duplicate a location under a new name. The backend copies the company
// share, active flag, WCC defaults, rig rates, catering prices, and payment
// splits from the source onto the new location — the user only needs to
// edit whatever differs (usually just the name and some monetary values)
// afterward, from the detail dialog this opens into.
function DuplicateLocationDialog({
  location,
  open,
  onOpenChange,
  onDuplicated,
}: {
  location?: Location;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDuplicated: (newLocationId: number) => void;
}) {
  const duplicateLocation = useDuplicateLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");

  useEffect(() => {
    if (open && location) {
      setName(`${location.name} copy`);
    }
  }, [open, location]);

  const handleDuplicate = async () => {
    if (!location) return;
    if (!name.trim()) {
      toast({ title: "Enter a name for the new location", variant: "destructive" });
      return;
    }
    try {
      const created = await duplicateLocation.mutateAsync({
        id: location.id,
        data: { name: name.trim() },
      });
      queryClient.invalidateQueries({ queryKey: getListLocationsQueryKey({ clientId: location.clientId }) });
      toast({
        title: "Location duplicated",
        description: "Update rates, catering prices, or splits that differ from the original.",
      });
      onOpenChange(false);
      onDuplicated(created.id);
    } catch (err) {
      toast({ title: "Failed to duplicate location", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Duplicate "{location?.name}"</DialogTitle>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="duplicate-location-name">New location name</Label>
          <Input
            id="duplicate-location-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Location A - Rig 2"
            autoFocus
          />
          <p className="text-xs text-muted-foreground">
            Copies company share, rig rates, catering prices, and payment splits from "{location?.name}".
            You'll be able to edit anything that's different right after.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={handleDuplicate} disabled={duplicateLocation.isPending}>
            {duplicateLocation.isPending ? "Duplicating..." : "Duplicate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LocationsTab() {
  const { data: clientsResponse } = useListClients();
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];

  const [selectedClientId, setSelectedClientId] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!selectedClientId && clients.length > 0) setSelectedClientId(clients[0].id);
  }, [clients, selectedClientId]);

  const { data: locationsResponse, isLoading } = useListLocations(
    selectedClientId ? { clientId: selectedClientId } : undefined,
    {
      query: {
        enabled: !!selectedClientId,
        queryKey: getListLocationsQueryKey(selectedClientId ? { clientId: selectedClientId } : undefined),
      },
    },
  );
  const locations = Array.isArray(locationsResponse) ? locationsResponse : [];

  const [createOpen, setCreateOpen] = useState(false);
  const [detailLocationId, setDetailLocationId] = useState<number | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [editLocation, setEditLocation] = useState<Location | undefined>(undefined);
  const [editOpen, setEditOpen] = useState(false);
  const [duplicateLocationTarget, setDuplicateLocationTarget] = useState<Location | undefined>(undefined);
  const [duplicateOpen, setDuplicateOpen] = useState(false);

  const openDetail = (id: number) => {
    setDetailLocationId(id);
    setDetailOpen(true);
  };

  const openEdit = (loc: Location) => {
    setEditLocation(loc);
    setEditOpen(true);
  };

  const openDuplicate = (loc: Location) => {
    setDuplicateLocationTarget(loc);
    setDuplicateOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="w-56">
          <Select
            value={selectedClientId ? String(selectedClientId) : undefined}
            onValueChange={(v) => setSelectedClientId(Number(v))}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select a client" />
            </SelectTrigger>
            <SelectContent>
              {clients.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)} disabled={!selectedClientId}>
          <Plus className="h-4 w-4 mr-1" />
          Add location
        </Button>
      </div>

      <div className="bg-card border rounded-2xl overflow-hidden">
        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : locations.length === 0 ? (
          <p className="text-sm text-muted-foreground p-6 text-center">
            No locations yet for this client.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Company share</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {locations.map((loc) => (
                <TableRow key={loc.id}>
                  <TableCell className="font-medium">{loc.name}</TableCell>
                  <TableCell>{loc.companySharePercent}%</TableCell>
                  <TableCell>
                    <Badge variant={loc.active ? "default" : "secondary"}>
                      {loc.active ? "Active" : "Inactive"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button aria-label="Edit" variant="ghost" size="icon" onClick={() => openEdit(loc)} title="Edit">
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button aria-label="Duplicate" variant="ghost" size="icon" onClick={() => openDuplicate(loc)} title="Duplicate">
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button aria-label="Rates & pricing" variant="ghost" size="icon" onClick={() => openDetail(loc.id)} title="Rates & pricing">
                        <Settings2 className="h-4 w-4" />
                      </Button>
                      <DeleteLocationButton location={loc} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {selectedClientId && (
        <LocationDialog
          mode="create"
          clientId={selectedClientId}
          clientUsesWcc={clients.find((c) => c.id === selectedClientId)?.usesWcc}
          open={createOpen}
          onOpenChange={setCreateOpen}
        />
      )}
      {editLocation && (
        <LocationDialog
          mode="edit"
          location={editLocation}
          clientId={editLocation.clientId}
          clientUsesWcc={clients.find((c) => c.id === editLocation.clientId)?.usesWcc}
          open={editOpen}
          onOpenChange={setEditOpen}
        />
      )}
      <DuplicateLocationDialog
        location={duplicateLocationTarget}
        open={duplicateOpen}
        onOpenChange={setDuplicateOpen}
        onDuplicated={(newLocationId) => openDetail(newLocationId)}
      />
      <LocationDetailDialog
        locationId={detailLocationId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
      />
    </div>
  );
}

/** Naira per 1 US dollar for this location; WCC currency splits use it. Every change is kept. */
function LocationExchangeRateBox({ locationId }: { locationId: number }) {
  const { data } = useLocationExchangeRate(locationId);
  const setRate = useSetLocationExchangeRate(locationId);
  const { toast } = useToast();
  const [rate, setRateValue] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [showAll, setShowAll] = useState(false);
  const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });

  const save = async () => {
    const n = Number(rate);
    if (!(n > 0)) {
      toast({ title: "Enter the rate", description: "Naira per 1 US dollar, e.g. 1500", variant: "destructive" });
      return;
    }
    try {
      await setRate.mutateAsync({ rate: n, effectiveDate: date || null });
      setRateValue("");
      toast({ title: "Exchange rate saved", description: "New WCC splits for this location use it. Saved WCCs keep their rate." });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const history = data?.history ?? [];
  return (
    <div>
      <h4 className="text-sm font-semibold mb-2">Exchange rate</h4>
      <div className="space-y-3 rounded-md border border-input p-3">
        <p className="text-sm">
          {data?.rate ? (
            <>Current: <b>₦{fmt(data.rate)}</b> per $1{data.date ? ` (from ${data.date})` : ""}</>
          ) : (
            <span className="text-amber-700">No rate yet. WCCs split between dollars and naira need one.</span>
          )}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">New rate (₦ per $1)</Label>
            <Input type="number" step="0.01" className="w-36" value={rate} onChange={(e) => setRateValue(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">From</Label>
            <Input type="date" className="w-40" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <Button size="sm" onClick={save} disabled={setRate.isPending}>Save rate</Button>
        </div>
        {history.length > 0 && (
          <div className="text-xs text-muted-foreground">
            <p className="mb-1 font-medium">Earlier rates</p>
            {(showAll ? history : history.slice(0, 3)).map((h, i) => (
              <p key={i}>{h.date}: ₦{fmt(h.rate)}{h.note ? ` · ${h.note}` : ""}</p>
            ))}
            {history.length > 3 && (
              <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show fewer" : `Show all ${history.length}`}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
