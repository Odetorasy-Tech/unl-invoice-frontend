// Payment advices: every payment has one, with our own ID (PA-2026-0001).
// - Client advice: logged here by hand, even before the client's number is known. Money is still
//   knocked off on Receive Payment; the advice number used there links the receipt to it.
// - Knocked off: made when a bank receipt is knocked off with no logged advice to link to.
// - Recorded on document: made when a payment is entered straight on an invoice or debit note.
// Advices made from a payment keep their items; only the client's number, date and note change.
import { ExcelLink } from "@/components/excel-link";
import { Link } from "wouter";
import { useMemo, useState } from "react";
import { Ban, Loader2, Plus, Printer } from "lucide-react";
import {
  apiErrorMessage,
  useCancelPaymentAdvice,
  useListClients,
  useOpenItems,
  paymentAdvicePdfUrl,
  usePaymentAdvices,
  useSavePaymentAdvice,
  type AdviceSource,
  type PaymentAdvice,
} from "@/api-client";
import { prettyDate, ToneBadge } from "@/components/detail-ui";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Line = { on: boolean; gross: string; vat: string; wht: string; ncd: string };

function AdviceDialog({ open, onClose, edit }: { open: boolean; onClose: () => void; edit?: PaymentAdvice | null }) {
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];
  const [clientId, setClientId] = useState<number | null>(edit?.clientId ?? null);
  const [currency, setCurrency] = useState<"USD" | "NGN">(edit?.currency ?? "NGN");
  const [number, setNumber] = useState(edit?.clientAdviceNumber ?? "");
  const [adviceDate, setAdviceDate] = useState(edit?.adviceDate ?? new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const [lines, setLines] = useState<Record<string, Line>>(() => {
    const out: Record<string, Line> = {};
    for (const it of edit?.items ?? []) out[`${it.documentType}:${it.documentId}`] = { on: true, gross: String(it.gross), vat: String(it.vat || ""), wht: String(it.wht || ""), ncd: String(it.ncd || "") };
    return out;
  });
  const fromPayment = !!edit && edit.source !== "LOGGED";
  const { data: open_, isLoading } = useOpenItems(fromPayment ? null : clientId, currency);
  const save = useSavePaymentAdvice(edit?.id);
  const { toast } = useToast();

  const items = useMemo(() => {
    const list = [...(open_?.items ?? [])];
    for (const it of edit?.items ?? []) {
      if (!list.some((o) => o.type === it.documentType && o.id === it.documentId)) {
        list.push({ type: it.documentType, id: it.documentId, number: it.number ?? "", outstanding: it.gross, amountDue: it.gross, description: "" } as any);
      }
    }
    return list;
  }, [open_, edit]);

  const line = (k: string, outstanding: number): Line => lines[k] ?? { on: false, gross: String(outstanding), vat: "", wht: "", ncd: "" };
  const set = (k: string, outstanding: number, patch: Partial<Line>) => setLines((s) => ({ ...s, [k]: { ...line(k, outstanding), ...patch } }));
  const num = (v: string) => Number(String(v).replace(/,/g, "")) || 0;
  const chosen = items.filter((o) => line(`${o.type}:${o.id}`, o.outstanding).on);
  const total = chosen.reduce((t, o) => {
    const l = line(`${o.type}:${o.id}`, o.outstanding);
    return t + num(l.gross) - num(l.vat) - num(l.wht) - num(l.ncd);
  }, 0);

  const submit = async () => {
    if (!clientId) return errorDialog({ title: "Pick a client", message: "Pick the client whose advice this is." });
    if (!chosen.length) return errorDialog({ title: "Nothing ticked", message: "Tick the invoices or debit notes this advice pays." });
    try {
      const a = await save.mutateAsync({
        clientId, currency, clientAdviceNumber: number.trim(), adviceDate: adviceDate || null, notes,
        items: chosen.map((o) => {
          const l = line(`${o.type}:${o.id}`, o.outstanding);
          return { documentType: o.type as any, documentId: o.id, gross: num(l.gross), vat: num(l.vat), wht: num(l.wht), ncd: num(l.ncd) };
        }),
      });
      toast({ title: `Payment advice ${a.internalId} saved` });
      onClose();
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{edit ? `Payment advice ${edit.internalId}` : "Log a payment advice"}</DialogTitle>
          <DialogDescription>
            {fromPayment
              ? `${edit?.sourceLabel}${edit?.paymentId ? ` · payment ${edit.paymentId}` : ""}. The documents and amounts follow the payment; you can add the client's advice number, the date and a note.`
              : "The app gives it its own ID. Add the client's advice number now or later. Logging it does not mark anything paid: knock the money off on Receive Payment."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="space-y-1 sm:col-span-2">
            <Label>Client</Label>
            <Select value={clientId ? String(clientId) : ""} onValueChange={(v) => setClientId(Number(v))} disabled={!!edit}>
              <SelectTrigger><SelectValue placeholder="Pick a client" /></SelectTrigger>
              <SelectContent>{clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Currency</Label>
            <Select value={currency} onValueChange={(v) => setCurrency(v as "USD" | "NGN")} disabled={fromPayment}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="NGN">NGN</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Advice date</Label>
            <Input type="date" value={adviceDate ?? ""} onChange={(e) => setAdviceDate(e.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Client's advice number (optional)</Label>
            <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Add when you have it" />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Note (optional)</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="max-h-[45vh] overflow-y-auto rounded-xl border">
          {isLoading && clientId ? <Skeleton className="m-3 h-24" /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead />
                  <TableHead>Document</TableHead>
                  <TableHead className="text-right">Owed</TableHead>
                  <TableHead>Gross paid</TableHead>
                  <TableHead>VAT withheld</TableHead>
                  <TableHead>WHT</TableHead>
                  <TableHead>NCD</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!clientId && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Pick a client first.</TableCell></TableRow>}
                {clientId && items.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Nothing owed in {currency}.</TableCell></TableRow>}
                {items.map((o) => {
                  const k = `${o.type}:${o.id}`;
                  const l = line(k, o.outstanding);
                  return (
                    <TableRow key={k}>
                      <TableCell><Checkbox checked={l.on} disabled={fromPayment} onCheckedChange={(v) => set(k, o.outstanding, { on: !!v })} /></TableCell>
                      <TableCell>
                        <div className="font-mono text-sm">{o.number}</div>
                        <div className="max-w-[220px] truncate text-xs text-muted-foreground">{o.description}</div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-sm">{money(o.outstanding)}</TableCell>
                      <TableCell><Input className="h-8 w-28" inputMode="decimal" disabled={fromPayment} value={l.gross} onChange={(e) => set(k, o.outstanding, { gross: e.target.value, on: true })} /></TableCell>
                      <TableCell><Input className="h-8 w-24" inputMode="decimal" disabled={fromPayment} value={l.vat} onChange={(e) => set(k, o.outstanding, { vat: e.target.value, on: true })} /></TableCell>
                      <TableCell><Input className="h-8 w-24" inputMode="decimal" disabled={fromPayment} value={l.wht} onChange={(e) => set(k, o.outstanding, { wht: e.target.value, on: true })} /></TableCell>
                      <TableCell><Input className="h-8 w-24" inputMode="decimal" disabled={fromPayment} value={l.ncd} onChange={(e) => set(k, o.outstanding, { ncd: e.target.value, on: true })} /></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
        <DialogFooter className="items-center gap-3">
          <span className="mr-auto text-sm text-muted-foreground">Net on this advice: {currency} {money(total)}</span>
          {edit && (
            <Button asChild variant="outline" className="gap-2">
              <a href={paymentAdvicePdfUrl(edit.id)} target="_blank" rel="noopener noreferrer"><Printer className="h-4 w-4" /> Print</a>
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save advice
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Tab = AdviceSource | "ALL" | "CANCELLED";
const SOURCE_TABS: { value: Tab; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "LOGGED", label: "Client advices" },
  { value: "RECEIPT", label: "Knocked off" },
  { value: "CANCELLED", label: "Cancelled" },
];
const SOURCE_TONE = { LOGGED: "blue", RECEIPT: "green", DOCUMENT: "violet" } as const;

export default function PaymentAdvicesPage() {
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get("q") ?? ""); // ?q= from search
  const [source, setSource] = useState<Tab>("ALL");
  const cancelledTab = source === "CANCELLED";
  const { data, isLoading } = usePaymentAdvices(
    undefined, q.trim() || undefined, source === "ALL" || cancelledTab ? undefined : source, cancelledTab ? "cancelled" : undefined,
  );
  const cancel = useCancelPaymentAdvice();
  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<PaymentAdvice | null>(null);

  const doCancel = async (a: PaymentAdvice) => {
    const ok = await confirmDialog({ title: `Cancel ${a.internalId}?`, description: "It stays in the list, marked cancelled.", confirmText: "Cancel advice" });
    if (!ok) return;
    try {
      await cancel.mutateAsync(a.id);
      toast({ title: `${a.internalId} cancelled` });
    } catch (err) {
      errorDialog({ title: "Not cancelled", message: apiErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-heading font-semibold">Payment <span className="font-accent text-primary">advices</span></h1>
          <p className="text-sm text-muted-foreground">Every payment knocked off on Receive Payment has an advice with our own ID. Client advices can also be logged here before the money arrives.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExcelLink path={`/api/payment-advices?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(cancelledTab ? { status: "cancelled" } : source !== "ALL" ? { source } : {}) })}`} />
          <Button onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" /> Log an advice</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs className="min-w-0 max-w-full" value={source} onValueChange={(v) => setSource(v as Tab)}>
          <TabsList>
            {SOURCE_TABS.map((t) => <TabsTrigger key={t.value} value={t.value}>{t.label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <Input className="max-w-sm" placeholder="Search by our ID or the client's number" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Card className="rounded-2xl">
        <CardContent className="p-0">
          {isLoading ? <Skeleton className="m-4 h-40" /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Our ID</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Client's number</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                  <TableHead>Pays</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data ?? []).length === 0 && <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">No payment advices here yet.</TableCell></TableRow>}
                {(data ?? []).map((a) => (
                  <TableRow key={a.id} className={a.cancelledAt ? "opacity-50" : "cursor-pointer"} onClick={() => !a.cancelledAt && setEditing(a)}>
                    <TableCell className="whitespace-nowrap font-mono font-medium">{a.internalId}{a.cancelledAt && <Badge variant="outline" className="ml-2">Cancelled</Badge>}</TableCell>
                    <TableCell><ToneBadge tone={SOURCE_TONE[a.source] ?? "gray"} className="whitespace-nowrap">{a.sourceLabel}</ToneBadge></TableCell>
                    <TableCell className="font-mono">{a.clientAdviceNumber || <span className="text-muted-foreground">not yet</span>}</TableCell>
                    <TableCell>{a.clientCode}</TableCell>
                    <TableCell className="whitespace-nowrap">{a.adviceDate ? prettyDate(a.adviceDate) : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono">{a.currency} {money(a.amount)}</TableCell>
                    <TableCell className="max-w-[260px] truncate text-xs">{(a.items ?? []).map((i) => i.number).join(", ")}</TableCell>
                    <TableCell onClick={(e) => a.receiptId && e.stopPropagation()}>
                      {a.receiptId ? (
                        <Link href={`/payments/${a.receiptId}`} className="whitespace-nowrap font-mono text-sm text-primary hover:underline">{a.paymentId ?? "Open payment"}</Link>
                      ) : a.source === "DOCUMENT" ? (
                        <span className="text-xs text-muted-foreground">on the document</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">waiting</span>
                      )}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()} className="whitespace-nowrap">
                      <Button asChild aria-label="Print" size="icon" variant="ghost" title="Print">
                        <a href={paymentAdvicePdfUrl(a.id)} target="_blank" rel="noopener noreferrer"><Printer className="h-4 w-4" /></a>
                      </Button>
                      {!a.cancelledAt && !a.receiptId && a.source === "LOGGED" && (
                        <Button aria-label="Cancel" size="icon" variant="ghost" title="Cancel" onClick={() => doCancel(a)}><Ban className="h-4 w-4" /></Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {creating && <AdviceDialog open={creating} onClose={() => setCreating(false)} />}
      {editing && <AdviceDialog key={editing.id} open={!!editing} onClose={() => setEditing(null)} edit={editing} />}
    </div>
  );
}
