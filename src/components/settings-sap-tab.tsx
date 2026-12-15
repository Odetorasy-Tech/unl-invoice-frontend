import { useEffect, useState } from "react";
import {
  apiErrorMessage,
  useConnectSap,
  useDisconnectSap,
  useSapConnection,
  useSapClientConfigs,
  useSapSettings,
  useUpdateSapClientConfig,
  useUpdateSapSettings,
  type SapClientConfig,
  type SapSettings,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

const GLOBAL_FIELDS: [keyof SapSettings, string][] = [
  ["shipFrom", "Ship-from"],
  ["itemType", "Item type"],
  ["locationSalesUnit", "Sales unit (location invoices)"],
  ["cateringProductUsd", "Catering product (USD)"],
  ["cateringProductNgn", "Catering product (NGN)"],
  ["rigRateProductUsd", "Rig rate product (USD)"],
  ["rigRateProductNgn", "Rig rate product (NGN)"],
];

const CLIENT_FIELDS: [keyof SapClientConfig, string, string?][] = [
  ["accountId", "SAP account ID *"],
  ["salesUnit", "Sales unit (general invoices)", "e.g. U1110"],
  ["mainProduct", "Main product", "used with a service charge"],
  ["markupProduct", "Service-charge product", "second line when there is a markup"],
  ["noMarkupProduct", "Product when no markup"],
  ["locationSalesUnit", "Location sales unit", "blank = global"],
  ["cateringProductUsd", "Catering product USD", "blank = global"],
  ["cateringProductNgn", "Catering product NGN", "blank = global"],
  ["rigRateProductUsd", "Rig rate product USD", "blank = global"],
  ["rigRateProductNgn", "Rig rate product NGN", "blank = global"],
];

const EMPTY_CLIENT: SapClientConfig = {
  accountId: "", salesUnit: "", mainProduct: "", markupProduct: "", noMarkupProduct: "",
  locationSalesUnit: "", cateringProductUsd: "", cateringProductNgn: "", rigRateProductUsd: "", rigRateProductNgn: "",
};

function GlobalDefaults() {
  const { data, isLoading } = useSapSettings();
  const update = useUpdateSapSettings();
  const { toast } = useToast();
  const [form, setForm] = useState<SapSettings | null>(null);
  useEffect(() => { if (data) setForm(data); }, [data]);
  if (isLoading || !form) return <Skeleton className="h-40 w-full rounded-2xl" />;

  const save = async () => {
    try {
      await update.mutateAsync(form);
      toast({ title: "SAP defaults saved" });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="bg-card border rounded-2xl p-6 space-y-4">
      <div>
        <h3 className="font-semibold">SAP defaults</h3>
        <p className="text-sm text-muted-foreground">Used on every sales order upload file unless a client overrides them.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {GLOBAL_FIELDS.map(([key, label]) => (
          <div key={key} className="space-y-1">
            <Label className="text-xs">{label}</Label>
            <Input value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
          </div>
        ))}
      </div>
      <Button onClick={save} disabled={update.isPending}>{update.isPending ? "Saving..." : "Save"}</Button>
    </div>
  );
}

function ClientConfigs() {
  const { data = [], isLoading } = useSapClientConfigs();
  const update = useUpdateSapClientConfig();
  const { toast } = useToast();
  const [editing, setEditing] = useState<{ clientId: number; label: string } | null>(null);
  const [form, setForm] = useState<SapClientConfig>(EMPTY_CLIENT);

  if (isLoading) return <Skeleton className="h-64 w-full rounded-2xl" />;

  const open = (row: (typeof data)[number]) => {
    setForm({ ...EMPTY_CLIENT, ...(row.config ?? {}) });
    setEditing({ clientId: row.clientId, label: `${row.clientCode} — ${row.clientName}` });
  };

  const save = async () => {
    if (!editing) return;
    try {
      await update.mutateAsync({ clientId: editing.clientId, data: form });
      toast({ title: "Saved" });
      setEditing(null);
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="bg-card border rounded-2xl overflow-hidden">
      <div className="p-4 border-b">
        <h3 className="font-semibold">Clients in SAP</h3>
        <p className="text-sm text-muted-foreground">A client needs at least its SAP account ID before its invoices can go into an upload file.</p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
            <TableHead>Account</TableHead>
            <TableHead>Sales unit</TableHead>
            <TableHead>Products</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((row) => (
            <TableRow key={row.clientId}>
              <TableCell className="font-medium">{row.clientCode}<div className="text-xs text-muted-foreground">{row.clientName}</div></TableCell>
              <TableCell>{row.config?.accountId || <Badge variant="outline">Not set</Badge>}</TableCell>
              <TableCell>{row.config?.salesUnit || "—"}</TableCell>
              <TableCell className="text-xs">
                {row.config
                  ? [row.config.mainProduct, row.config.markupProduct].filter(Boolean).join(" + ") || "—"
                  : "—"}
              </TableCell>
              <TableCell><Button variant="outline" size="sm" onClick={() => open(row)}>Edit</Button></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>SAP details — {editing?.label}</DialogTitle>
            <DialogDescription>
              General invoices: main + service-charge product when there's a markup, otherwise the no-markup product.
              Location invoices: one catering / rig-rate product by currency.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {CLIENT_FIELDS.map(([key, label, hint]) => (
              <div key={key} className="space-y-1">
                <Label className="text-xs">{label}</Label>
                <Input value={form[key] ?? ""} placeholder={hint} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={save} disabled={update.isPending || !form.accountId.trim()}>{update.isPending ? "Saving..." : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SapConnectionCard() {
  const { data, isLoading } = useSapConnection();
  const connect = useConnectSap();
  const disconnect = useDisconnectSap();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [endpointUrl, setEndpointUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (data?.endpointUrl) setEndpointUrl(data.endpointUrl);
    if (data?.username) setUsername(data.username);
  }, [data]);

  if (isLoading || !data) return <Skeleton className="h-32 w-full rounded-2xl" />;

  const save = async () => {
    try {
      await connect.mutateAsync({ endpointUrl: endpointUrl.trim(), username: username.trim(), password });
      setPassword("");
      setEditing(false);
      toast({ title: "SAP connected" });
    } catch (err) {
      toast({ title: "Not connected", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const showForm = !data.connected || editing;
  return (
    <div className="bg-card border rounded-2xl p-6 space-y-4">
      <div>
        <h3 className="font-semibold">Send straight to SAP</h3>
        <p className="text-sm text-muted-foreground">
          Log in to SAP once. "Send to SAP" on Postings &amp; Payments then creates the sales orders directly, no Excel upload.
        </p>
      </div>
      {data.connected && !editing && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge variant="secondary">Connected</Badge>
          <span>as <span className="font-medium">{data.username}</span></span>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Change login</Button>
          <Button size="sm" variant="ghost" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>Disconnect</Button>
          {data.lastError && <p className="w-full text-destructive">Last problem: {data.lastError}</p>}
        </div>
      )}
      {showForm && (
        <div className="grid gap-3">
          <div className="space-y-1">
            <Label className="text-xs">SAP sales order service address</Label>
            <Input value={endpointUrl} onChange={(e) => setEndpointUrl(e.target.value)} placeholder="https://myXXXXXX.sapbydesign.com/sap/bc/srt/scs/sap/..." />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">SAP username</Label>
              <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">SAP password</Label>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={save} disabled={connect.isPending || !endpointUrl.trim() || !username.trim() || !password}>
              {connect.isPending ? "Checking with SAP..." : "Connect SAP"}
            </Button>
            {editing && <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
          <p className="text-xs text-muted-foreground">The password is stored encrypted. If you change it in SAP, connect again here.</p>
        </div>
      )}
    </div>
  );
}

export function SapTab() {
  return (
    <div className="space-y-6">
      <SapConnectionCard />
      <GlobalDefaults />
      <ClientConfigs />
    </div>
  );
}
