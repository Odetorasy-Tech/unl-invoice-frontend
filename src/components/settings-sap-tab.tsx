import { useEffect, useState } from "react";
import {
  apiErrorMessage,
  useConnectSap,
  useDeleteSapProduct,
  useDeleteSapSalesUnit,
  useSapCatalog,
  useSaveSapProduct,
  useSaveSapProjectTask,
  useDeleteSapProjectTask,
  type SapProjectTask,
  useSaveSapSalesUnit,
  type SapCategory,
  type SapProduct,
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
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

type ProductField = "mainProduct" | "markupProduct" | "noMarkupProduct" | "cateringProductUsd" | "cateringProductNgn" | "rigRateProductUsd" | "rigRateProductNgn";

// Which product goes where, and which category the picker shows.
const PRODUCT_FIELDS: [ProductField, string, SapCategory, string][] = [
  ["mainProduct", "Reimbursable", "REIMBURSABLE", "normal invoices: the reimbursement line"],
  ["markupProduct", "Markup", "MARKUP", "second line when there is a markup; also 'Markup on...' invoices"],
  ["noMarkupProduct", "Direct service", "SERVICE", "a service we provide, no reimbursement"],
  ["cateringProductUsd", "Catering (USD)", "CATERING", "location catering invoices"],
  ["cateringProductNgn", "Catering (NGN)", "CATERING", "location catering invoices"],
  ["rigRateProductUsd", "Rig rate (USD)", "RIG_RATE", "location rig rate invoices"],
  ["rigRateProductNgn", "Rig rate (NGN)", "RIG_RATE", "location rig rate invoices"],
];

const EMPTY_CLIENT: SapClientConfig = {
  accountId: "", salesUnit: "", mainProduct: "", markupProduct: "", noMarkupProduct: "",
  locationSalesUnit: "", rigRateSalesUnit: "", cateringProductUsd: "", cateringProductNgn: "", rigRateProductUsd: "", rigRateProductNgn: "",
};

const NONE = "__none__";

// SAP item types (the upload template's list). Every line uses the one chosen in Defaults.
const ITEM_TYPES = [
  "Service - fixed price without actuals",
  "Service - fixed price",
  "Service - time and material",
  "Service - fixed price (project)",
  "Service - time and material (project)",
  "Expense - fixed price without actuals",
];

function TaskSelect({ value, onChange, tasks }: { value: string; onChange: (v: string) => void; tasks: SapProjectTask[] }) {
  const options = tasks.filter((t) => t.active);
  const known = options.some((t) => t.code === value);
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>No project task</SelectItem>
        {options.map((t) => (
          <SelectItem key={t.id} value={t.code}>{t.name} ({t.code})</SelectItem>
        ))}
        {value && !known && <SelectItem value={value}>{value} (not in the list)</SelectItem>}
      </SelectContent>
    </Select>
  );
}

function ProjectTasks() {
  const { data, isLoading } = useSapCatalog();
  const save = useSaveSapProjectTask();
  const del = useDeleteSapProjectTask();
  const { toast } = useToast();
  const [form, setForm] = useState<{ id?: number; code: string; name: string; active: boolean } | null>(null);
  if (isLoading || !data) return null;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast({ title: ok });
      setForm(null);
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="bg-card border rounded-2xl overflow-hidden">
      <div className="p-4 border-b flex items-center justify-between">
        <div>
          <h3 className="font-semibold">Project tasks</h3>
          <p className="text-xs text-muted-foreground">
            The task ID must match SAP exactly. Pick which task each client's product goes to under Clients in SAP.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setForm({ code: "", name: "", active: true })}>Add</Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Task ID</TableHead><TableHead>Name</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {data.projectTasks.length === 0 && (
            <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground py-6">No project tasks yet.</TableCell></TableRow>
          )}
          {data.projectTasks.map((t) => (
            <TableRow key={t.id} className="cursor-pointer" onClick={() => setForm({ id: t.id, code: t.code, name: t.name, active: t.active })}>
              <TableCell className="font-mono">{t.code}</TableCell>
              <TableCell>{t.name}</TableCell>
              <TableCell className="text-right">{!t.active && <Badge variant="outline">Not in use</Badge>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form?.id ? "Edit project task" : "Add project task"}</DialogTitle></DialogHeader>
          {form && (
            <div className="grid gap-3">
              <div className="space-y-1"><Label className="text-xs">Task ID (as in SAP)</Label>
                <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="UNL-SPDCDRILL-2020" maxLength={24} /></div>
              <div className="space-y-1"><Label className="text-xs">Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="SPDC Land Rig Drilling Project" /></div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
                In use
              </label>
            </div>
          )}
          <DialogFooter>
            {form?.id && (
              <Button variant="ghost" className="text-destructive mr-auto" onClick={() => run(() => del.mutateAsync(form.id!), "Deleted")}>Delete</Button>
            )}
            <Button
              disabled={!form?.code.trim() || !form?.name.trim() || save.isPending}
              onClick={() => form && run(() => save.mutateAsync({ id: form.id, data: { code: form.code, name: form.name, active: form.active } }), "Saved")}
            >Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProductSelect({
  value, onChange, category, products, allowGlobal,
}: {
  value: string; onChange: (v: string) => void; category: SapCategory; products: SapProduct[]; allowGlobal?: boolean;
}) {
  const options = products.filter((p) => p.active && p.categories.includes(category));
  const known = options.some((p) => p.code === value);
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{allowGlobal ? "Use the default" : "None"}</SelectItem>
        {options.map((p) => (
          <SelectItem key={p.id} value={p.code}>{p.code} — {p.name} ({p.salesUnitName})</SelectItem>
        ))}
        {value && !known && <SelectItem value={value}>{value} (not in the product list)</SelectItem>}
      </SelectContent>
    </Select>
  );
}

function Catalog() {
  const { data, isLoading } = useSapCatalog();
  const saveUnit = useSaveSapSalesUnit();
  const delUnit = useDeleteSapSalesUnit();
  const saveProduct = useSaveSapProduct();
  const delProduct = useDeleteSapProduct();
  const { toast } = useToast();
  const [unitForm, setUnitForm] = useState<{ id?: number; code: string; name: string } | null>(null);
  const [productForm, setProductForm] = useState<{ id?: number; code: string; name: string; salesUnitId: number; categories: SapCategory[] } | null>(null);

  if (isLoading || !data) return <Skeleton className="h-64 w-full rounded-2xl" />;
  const catName = (c: string) => data.categories.find((x) => x.code === c)?.name ?? c;

  const run = async (fn: () => Promise<unknown>, ok: string, close: () => void) => {
    try {
      await fn();
      toast({ title: ok });
      close();
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
      <div className="bg-card border rounded-2xl overflow-hidden">
        <div className="p-4 border-b flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Sales units</h3>
            <p className="text-xs text-muted-foreground">The project type in SAP.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setUnitForm({ code: "", name: "" })}>Add</Button>
        </div>
        <Table>
          <TableBody>
            {data.salesUnits.map((u) => (
              <TableRow key={u.id} className="cursor-pointer" onClick={() => setUnitForm({ id: u.id, code: u.code, name: u.name })}>
                <TableCell className="font-mono">{u.code}</TableCell>
                <TableCell>{u.name}</TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">
                  {data.products.filter((p) => p.salesUnitId === u.id).length} products
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="bg-card border rounded-2xl overflow-hidden">
        <div className="p-4 border-b flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Products</h3>
            <p className="text-xs text-muted-foreground">Each product belongs to a sales unit and one or more categories.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setProductForm({ code: "", name: "", salesUnitId: data.salesUnits[0]?.id ?? 0, categories: [] })}>Add</Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Sales unit</TableHead>
              <TableHead>Categories</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.products.map((p) => (
              <TableRow key={p.id} className="cursor-pointer" onClick={() => setProductForm({ id: p.id, code: p.code, name: p.name, salesUnitId: p.salesUnitId, categories: p.categories })}>
                <TableCell className="font-mono">{p.code}</TableCell>
                <TableCell>{p.name}</TableCell>
                <TableCell>{p.salesUnitName}</TableCell>
                <TableCell className="space-x-1">{p.categories.map((c) => <Badge key={c} variant="secondary">{catName(c)}</Badge>)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!unitForm} onOpenChange={(o) => !o && setUnitForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{unitForm?.id ? "Edit sales unit" : "Add sales unit"}</DialogTitle></DialogHeader>
          {unitForm && (
            <div className="grid gap-3">
              <div className="space-y-1"><Label className="text-xs">Code</Label>
                <Input value={unitForm.code} onChange={(e) => setUnitForm({ ...unitForm, code: e.target.value })} placeholder="U1110" /></div>
              <div className="space-y-1"><Label className="text-xs">Name</Label>
                <Input value={unitForm.name} onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })} placeholder="Drilling" /></div>
            </div>
          )}
          <DialogFooter>
            {unitForm?.id && (
              <Button variant="ghost" className="text-destructive mr-auto" onClick={() => run(() => delUnit.mutateAsync(unitForm.id!), "Deleted", () => setUnitForm(null))}>Delete</Button>
            )}
            <Button
              disabled={!unitForm?.code.trim() || !unitForm?.name.trim() || saveUnit.isPending}
              onClick={() => unitForm && run(() => saveUnit.mutateAsync({ id: unitForm.id, data: { code: unitForm.code, name: unitForm.name } }), "Saved", () => setUnitForm(null))}
            >Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!productForm} onOpenChange={(o) => !o && setProductForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{productForm?.id ? "Edit product" : "Add product"}</DialogTitle></DialogHeader>
          {productForm && (
            <div className="grid gap-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1"><Label className="text-xs">Product ID</Label>
                  <Input value={productForm.code} onChange={(e) => setProductForm({ ...productForm, code: e.target.value })} placeholder="6066" /></div>
                <div className="space-y-1 col-span-2"><Label className="text-xs">Name</Label>
                  <Input value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} /></div>
              </div>
              <div className="space-y-1"><Label className="text-xs">Sales unit</Label>
                <Select value={String(productForm.salesUnitId || "")} onValueChange={(v) => setProductForm({ ...productForm, salesUnitId: Number(v) })}>
                  <SelectTrigger><SelectValue placeholder="Pick a sales unit" /></SelectTrigger>
                  <SelectContent>
                    {data.salesUnits.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.code} — {u.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label className="text-xs">Categories</Label>
                <div className="flex flex-wrap gap-3">
                  {data.categories.map((c) => (
                    <label key={c.code} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={productForm.categories.includes(c.code)}
                        onCheckedChange={(v) => setProductForm({
                          ...productForm,
                          categories: v === true ? [...productForm.categories, c.code] : productForm.categories.filter((x) => x !== c.code),
                        })}
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            {productForm?.id && (
              <Button variant="ghost" className="text-destructive mr-auto" onClick={() => run(() => delProduct.mutateAsync(productForm.id!), "Deleted", () => setProductForm(null))}>Delete</Button>
            )}
            <Button
              disabled={!productForm?.code.trim() || !productForm?.name.trim() || !productForm?.salesUnitId || !productForm?.categories.length || saveProduct.isPending}
              onClick={() => productForm && run(() => saveProduct.mutateAsync({ id: productForm.id, data: productForm }), "Saved", () => setProductForm(null))}
            >Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function GlobalDefaults() {
  const { data, isLoading } = useSapSettings();
  const { data: catalog } = useSapCatalog();
  const update = useUpdateSapSettings();
  const { toast } = useToast();
  const [form, setForm] = useState<SapSettings | null>(null);
  useEffect(() => { if (data) setForm(data); }, [data]);
  if (isLoading || !form) return <Skeleton className="h-40 w-full rounded-2xl" />;
  const products = catalog?.products ?? [];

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
        <h3 className="font-semibold">Defaults</h3>
        <p className="text-sm text-muted-foreground">Used for any client that doesn't pick its own. The sales unit comes from the product.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1"><Label className="text-xs">Ship-from</Label>
          <Input value={form.shipFrom} onChange={(e) => setForm({ ...form, shipFrom: e.target.value })} placeholder="UN1000" /></div>
        <div className="space-y-1"><Label className="text-xs">Item type (every line)</Label>
          <Select value={form.itemType} onValueChange={(v) => setForm({ ...form, itemType: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {[...new Set([form.itemType, ...ITEM_TYPES].filter(Boolean))].map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select></div>
        {PRODUCT_FIELDS.filter(([k]) => k.startsWith("catering") || k.startsWith("rigRate")).map(([key, label, cat]) => (
          <div key={key} className="space-y-1">
            <Label className="text-xs">{label}</Label>
            <ProductSelect value={(form as Record<string, string>)[key] ?? ""} onChange={(v) => setForm({ ...form, [key]: v })} category={cat} products={products} />
          </div>
        ))}
      </div>
      <Button onClick={save} disabled={update.isPending}>{update.isPending ? "Saving..." : "Save"}</Button>
    </div>
  );
}

function ClientConfigs() {
  const { data = [], isLoading } = useSapClientConfigs();
  const { data: catalog } = useSapCatalog();
  const { data: globals } = useSapSettings();
  const update = useUpdateSapClientConfig();
  const { toast } = useToast();
  const [editing, setEditing] = useState<{ clientId: number; label: string } | null>(null);
  const [form, setForm] = useState<SapClientConfig>(EMPTY_CLIENT);

  if (isLoading) return <Skeleton className="h-64 w-full rounded-2xl" />;
  const products = catalog?.products ?? [];
  const tasks = catalog?.projectTasks ?? [];
  const unitOf = (code: string) => products.find((p) => p.code === code)?.salesUnitName;
  const productName = (code: string) => products.find((p) => p.code === code)?.name ?? "";
  // every product this client's invoices can use (its own, or the default for location invoices)
  const usedProducts = (f: SapClientConfig) => {
    const codes = PRODUCT_FIELDS.map(([key]) => {
      const own = f[key] ?? "";
      const isLocation = key.startsWith("catering") || key.startsWith("rigRate");
      return own || (isLocation ? ((globals as Record<string, string> | undefined)?.[key] ?? "") : "");
    });
    return [...new Set(codes.filter(Boolean))];
  };
  const setTask = (code: string, task: string) =>
    setForm({ ...form, projectTasks: { ...(form.projectTasks ?? {}), [code]: task } });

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
        <p className="text-sm text-muted-foreground">Each client: its SAP account ID, then pick its products. Nothing else to type.</p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
            <TableHead>Account</TableHead>
            <TableHead>Sales unit</TableHead>
            <TableHead>Products</TableHead>
            <TableHead>Project tasks</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((row) => (
            <TableRow key={row.clientId}>
              <TableCell className="font-medium">{row.clientCode}<div className="text-xs text-muted-foreground">{row.clientName}</div></TableCell>
              <TableCell>{row.config?.accountId || <Badge variant="outline">Not set</Badge>}</TableCell>
              <TableCell>{(row.config && (unitOf(row.config.mainProduct) || unitOf(row.config.rigRateProductUsd) || unitOf(row.config.cateringProductUsd))) || "—"}</TableCell>
              <TableCell className="text-xs">
                {row.config
                  ? [row.config.mainProduct, row.config.markupProduct, row.config.noMarkupProduct, row.config.rigRateProductUsd, row.config.cateringProductUsd]
                      .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ") || "Defaults"
                  : "—"}
              </TableCell>
              <TableCell className="text-xs">
                {[...new Set(Object.values(row.config?.projectTasks ?? {}).filter(Boolean))].join(", ") || "—"}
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
              Pick from your products (Settings → SAP → Products). The sales unit follows the product.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">SAP account ID *</Label>
            <Input value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })} placeholder="e.g. UNC103" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PRODUCT_FIELDS.map(([key, label, cat, hint]) => (
              <div key={key} className="space-y-1">
                <Label className="text-xs">{label}</Label>
                <ProductSelect value={form[key] ?? ""} onChange={(v) => setForm({ ...form, [key]: v })} category={cat} products={products}
                  allowGlobal={key.startsWith("catering") || key.startsWith("rigRate")} />
                <p className="text-[11px] text-muted-foreground">{hint}</p>
              </div>
            ))}
          </div>
          <div className="space-y-2 border-t pt-3">
            <div>
              <Label className="text-sm font-semibold">Project tasks</Label>
              <p className="text-[11px] text-muted-foreground">
                Which SAP project task each product's line goes to for this client. You can still change it before sending.
              </p>
            </div>
            {usedProducts(form).length === 0 && <p className="text-xs text-muted-foreground">Pick the products above first.</p>}
            {usedProducts(form).map((code) => (
              <div key={code} className="grid grid-cols-[1fr_1.4fr] items-center gap-3">
                <span className="text-sm"><span className="font-mono">{code}</span> <span className="text-muted-foreground">{productName(code)}</span></span>
                <TaskSelect value={form.projectTasks?.[code] ?? ""} onChange={(v) => setTask(code, v)} tasks={tasks} />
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
      <Catalog />
      <ProjectTasks />
      <GlobalDefaults />
      <ClientConfigs />
    </div>
  );
}
