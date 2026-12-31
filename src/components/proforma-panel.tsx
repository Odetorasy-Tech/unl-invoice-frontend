// Side panel on a pro forma's page: what a pro forma is, and "Convert to invoice".
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { FileCheck2, Info, Loader2, Plus, Trash2 } from "lucide-react";
import {
  apiErrorMessage,
  clientDefaultBank,
  useConvertProforma,
  useListBankAccounts,
  useListClients,
  useListInvoices,
  useListLocationInvoices,
} from "@/api-client";
import { allocateInvoiceNumbers, buildInvoicePrefix } from "@/lib/invoice-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { useToast } from "@/hooks/use-toast";

const list = (res: unknown): any[] => (Array.isArray(res) ? res : ((res as any)?.data ?? []));
type Cur = "USD" | "NGN";
type SplitRow = { percent: string; payableIn: Cur; bankAccountId: string };

export function ProformaPanel({ invoice }: { invoice: any }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const convert = useConvertProforma();
  const { data: clientsRes } = useListClients();
  const { data: invoicesRes } = useListInvoices();
  const { data: locRes } = useListLocationInvoices();
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const { data: banksRes } = useListBankAccounts();
  const banks = useMemo(() => list(banksRes).filter((b) => b.active), [banksRes]);
  const cur: Cur = invoice.currency === "NGN" ? "NGN" : "USD";
  const other: Cur = cur === "USD" ? "NGN" : "USD";
  // a pro forma that is not split yet can become a split invoice; one already split keeps its split
  const [mode, setMode] = useState<"single" | "split">("single");
  const [rows, setRows] = useState<SplitRow[]>([
    { percent: "60", payableIn: cur, bankAccountId: "" },
    { percent: "40", payableIn: other, bankAccountId: "" },
  ]);
  const client = list(clientsRes).find((c) => c.id === invoice.clientId);
  const pctTotal = rows.reduce((t, r) => t + (Number(r.percent) || 0), 0);
  const base = Number(invoice.subTotalB ?? 0);
  const fmt = (n: number) => `${cur === "USD" ? "$" : "₦"}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const setRow = (i: number, patch: Partial<SplitRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const clientCode = useMemo(
    () => list(clientsRes).find((c) => c.id === invoice.clientId)?.code ?? "",
    [clientsRes, invoice.clientId],
  );
  const suggest = (isoDate: string) => {
    if (!clientCode) return "";
    const prefix = buildInvoicePrefix(clientCode, isoDate, list(clientsRes).find((c) => c.id === invoice.clientId));
    const used = [...list(invoicesRes), ...list(locRes)].map((i) => i.invoiceNumber as string);
    return allocateInvoiceNumbers(prefix, used, 1)[0];
  };

  const openDialog = () => {
    setNumber(suggest(date));
    setOpen(true);
  };

  const run = async () => {
    if (!number.trim()) {
      errorDialog({ title: "Invoice number needed", message: "Type the invoice number to use." });
      return;
    }
    const splitting = mode === "split" && !invoice.isSplit;
    if (splitting && Math.abs(pctTotal - 100) > 0.001) {
      errorDialog({ title: "Split must total 100%", message: `The parts add up to ${pctTotal}%.` });
      return;
    }
    const ok = await confirmDialog({
      title: "Convert to a real invoice?",
      description: splitting
        ? `It becomes ${rows.length} split invoices from ${number.trim()}, each with its own bank. It then shows in invoices, tracking, SAP posting and reports. This can't be undone.`
        : `It becomes invoice ${number.trim()} with the client's default bank details. It then shows in invoices, tracking, SAP posting and reports. This can't be undone.`,
      confirmText: "Convert",
    });
    if (!ok) return;
    try {
      const res = await convert.mutateAsync({
        id: invoice.id, invoiceNumber: number.trim(), invoiceDate: date,
        ...(splitting ? { splits: rows.map((r) => ({ percent: Number(r.percent), payableIn: r.payableIn, bankAccountId: r.bankAccountId ? Number(r.bankAccountId) : null })) } : {}),
      });
      setOpen(false);
      toast({ title: `Now invoice ${res.map((r) => r.invoiceNumber).join(", ")}` });
      setLocation(`/invoices/${invoice.id}`);
    } catch (err) {
      errorDialog({ title: "Not converted", message: apiErrorMessage(err) });
    }
  };

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="text-base flex items-center gap-2">
          <Info className="h-5 w-5 text-muted-foreground" />
          Pro forma
        </CardTitle>
        <CardDescription className="text-xs">
          No bank details. Not tracked, not posted to SAP, not in reports. Email it the usual way.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <Button className="w-full" onClick={openDialog}>
          <FileCheck2 className="mr-2 h-4 w-4" /> Convert to invoice
        </Button>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Convert {invoice.invoiceNumber} to an invoice</DialogTitle>
            <DialogDescription>
              The invoice number is the next free one for this client and month. Change it if needed.
              {invoice.isSplit ? " Its split part gets the next number too." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Invoice date</Label>
              <Input
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (e.target.value) setNumber(suggest(e.target.value));
                }}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Invoice number</Label>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} className="font-mono" />
            </div>
            {!invoice.isSplit && (
              <div className="space-y-2">
                <Label className="text-xs">Payment</Label>
                <Select value={mode} onValueChange={(v) => setMode(v as "single" | "split")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">One invoice</SelectItem>
                    <SelectItem value="split">Split payment (e.g. part in USD, part in NGN)</SelectItem>
                  </SelectContent>
                </Select>
                {mode === "split" && (
                  <div className="space-y-2 rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">
                      Amounts stay in {cur}. "Payable in" picks the bank the part is paid into. Each part gets the next number.
                    </p>
                    {rows.map((r, i) => {
                      const defId = clientDefaultBank(client as never, r.payableIn);
                      const def = banks.find((b) => b.id === defId);
                      const options = banks.filter((b) => b.currency === r.payableIn);
                      return (
                        <div key={i} className="grid grid-cols-[4.5rem_6rem_1fr_auto] items-end gap-2">
                          <div className="space-y-1">
                            <Label className="text-[11px]">%</Label>
                            <Input inputMode="decimal" value={r.percent} onChange={(e) => setRow(i, { percent: e.target.value })} />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px]">Payable in</Label>
                            <Select value={r.payableIn} onValueChange={(v) => setRow(i, { payableIn: v as Cur, bankAccountId: "" })}>
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent><SelectItem value="USD">USD</SelectItem><SelectItem value="NGN">NGN</SelectItem></SelectContent>
                            </Select>
                          </div>
                          <div className="min-w-0 space-y-1">
                            <Label className="text-[11px]">Bank · {fmt((base * (Number(r.percent) || 0)) / 100)}</Label>
                            <Select value={r.bankAccountId || "default"} onValueChange={(v) => setRow(i, { bankAccountId: v === "default" ? "" : v })}>
                              <SelectTrigger className="truncate"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="default">{def ? `Client default (${def.bankName})` : `Client default ${r.payableIn} (none set)`}</SelectItem>
                                {options.map((b) => (
                                  <SelectItem key={b.id} value={String(b.id)}>{b.bankName} · {b.accountNumber}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <Button type="button" variant="ghost" size="icon" aria-label="Remove part" disabled={rows.length <= 2}
                            onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between">
                      <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, { percent: "0", payableIn: cur, bankAccountId: "" }])}>
                        <Plus className="mr-1 h-3.5 w-3.5" /> Add part
                      </Button>
                      <span className={`text-xs ${Math.abs(pctTotal - 100) > 0.001 ? "text-destructive" : "text-muted-foreground"}`}>Total {pctTotal}%</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={run} disabled={convert.isPending}>
              {convert.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Convert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
