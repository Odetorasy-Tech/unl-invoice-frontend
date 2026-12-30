// Receive payment: log the money, then knock it off against invoices (with VAT / WHT / NCD),
// or keep it waiting for the client's payment advice.
import { ExcelLink } from "@/components/excel-link";
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { ChevronRight, Loader2, Mail, RotateCcw, Sparkles, Trash2, Wallet } from "lucide-react";
import {
  apiErrorMessage,
  pickForAmount,
  rowDeductions,
  useCreateReceipt,
  useDeleteReceipt,
  useKnockOffReceipt,
  useListClients,
  useOpenItems,
  useReceipts,
  useRequestAdvice,
  useSavePaymentSettings,
  useUndoReceipt,
  type KnockOffItem,
  type PaymentSettings,
  type Receipt,
  type RowChoice,
  type WhtOn,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { DetailCard, ToneBadge, prettyDate } from "@/components/detail-ui";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const today = () => new Date().toISOString().slice(0, 10);
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const keyOf = (i: { type: string; id: number }) => `${i.type}:${i.id}`;
const docHref = (i: { type: string; id: number }) =>
  i.type === "INVOICE" ? `/invoices/${i.id}` : i.type === "LOCATION_INVOICE" ? `/location-invoices/${i.id}` : `/debit-notes/${i.id}`;

export default function ReceivePaymentPage() {
  const { toast } = useToast();
  const { data: clientsData } = useListClients();
  const clients = (Array.isArray(clientsData) ? clientsData : []).slice().sort((a, b) => a.code.localeCompare(b.code));

  // the money
  const [receiptId, setReceiptId] = useState<number | null>(null); // a logged payment being knocked off
  // ?clientId= (e.g. from Needs attention) opens with that client chosen
  const [clientId, setClientId] = useState<number | null>(() => {
    const v = Number(new URLSearchParams(window.location.search).get("clientId"));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const [currency, setCurrency] = useState("NGN");
  const [amount, setAmount] = useState("");
  const [receivedDate, setReceivedDate] = useState(today());
  const [bankRef, setBankRef] = useState("");
  const [paNumber, setPaNumber] = useState("");
  const [mode, setMode] = useState<"SETTLE" | "ACTUAL">("SETTLE");
  const [askAdvice, setAskAdvice] = useState(true);

  // invoices
  const open = useOpenItems(clientId, currency);
  const items = open.data?.items ?? [];
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [choices, setChoices] = useState<Record<string, RowChoice>>({});
  const [preselect, setPreselect] = useState<string[] | null>(null);

  // fresh defaults whenever the list changes
  useEffect(() => {
    const next: Record<string, RowChoice> = {};
    for (const it of items) next[keyOf(it)] = { deductVat: it.deductVat, whtPercent: it.whtPercent, whtOn: it.whtOn, ncdPercent: it.ncdPercent };
    setChoices(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open.data]);
  // a logged payment opened from "waiting": tick the invoices it was logged with
  useEffect(() => {
    if (!preselect || !open.data) return;
    setSelected(new Set(preselect.filter((k) => items.some((it) => keyOf(it) === k))));
    setPreselect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect, open.data]);

  const rows = useMemo(
    () =>
      items.map((it) => {
        const c = choices[keyOf(it)] ?? { deductVat: it.deductVat, whtPercent: it.whtPercent, whtOn: it.whtOn, ncdPercent: it.ncdPercent };
        return { it, c, d: rowDeductions(it, c) };
      }),
    [items, choices],
  );
  const picked = rows.filter((r) => selected.has(keyOf(r.it)));
  const received = Number(amount) || 0;
  const netPayable = picked.reduce((a, r) => a + r.d.net, 0);
  const netGiven = picked.reduce((a, r) => a + (Number(r.c.net) || 0), 0);
  const diff = Math.round(((mode === "ACTUAL" ? netGiven : netPayable) - received) * 100) / 100;

  const setChoice = (k: string, patch: Partial<RowChoice>) =>
    setChoices((prev) => ({ ...prev, [k]: { ...prev[k], ...patch } }));
  const toggle = (k: string, on: boolean) =>
    setSelected((prev) => {
      const n = new Set(prev);
      on ? n.add(k) : n.delete(k);
      return n;
    });

  const autoPick = () => {
    if (!received) return errorDialog({ title: "Enter the amount received first" });
    const keys = pickForAmount(rows.map((r) => ({ key: keyOf(r.it), net: r.d.net })), received);
    setSelected(new Set(keys));
    if (!keys.length) toast({ title: "No invoices fit that amount" });
  };

  // ACTUAL mode: start each "paid" box at its net payable
  useEffect(() => {
    if (mode !== "ACTUAL") return;
    setChoices((prev) => {
      const n = { ...prev };
      for (const r of rows) {
        const k = keyOf(r.it);
        if (n[k] && (n[k].net === undefined || n[k].net === null)) n[k] = { ...n[k], net: r.d.net };
      }
      return n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, items.length]);

  const create = useCreateReceipt();
  const knock = useKnockOffReceipt();
  const busy = create.isPending || knock.isPending;

  const reset = () => {
    setReceiptId(null);
    setAmount("");
    setBankRef("");
    setPaNumber("");
    setSelected(new Set());
    setMode("SETTLE");
  };

  const payload = (): KnockOffItem[] =>
    picked.map((r) => ({
      type: r.it.type,
      id: r.it.id,
      deductVat: r.c.deductVat,
      whtPercent: r.c.whtPercent || 0,
      whtOn: r.c.whtOn,
      ncdPercent: r.c.ncdPercent || 0,
      net: mode === "ACTUAL" ? Number(r.c.net) || 0 : undefined,
    }));

  const checkMoney = () => {
    if (!clientId) return "Pick the client.";
    if (!(received > 0)) return "Enter the amount received.";
    if (!receivedDate) return "Enter the date the money came in.";
    return null;
  };

  const doKnockOff = async () => {
    const problem = checkMoney() ?? (picked.length ? null : "Tick the invoices this money paid for.");
    if (problem) return errorDialog({ title: problem });
    if (mode === "ACTUAL" && Math.abs(diff) >= 0.01) {
      return errorDialog({
        title: "The amounts don't add up",
        message: `The amounts paid per invoice add up to ${money(netGiven)}, but ${money(received)} was received.`,
      });
    }
    if (mode === "SETTLE" && Math.abs(diff) >= 0.01) {
      const ok = await confirmDialog({
        title: diff > 0 ? "Less was received than is payable" : "More was received than is payable",
        description: `Net payable ${money(netPayable)}, received ${money(received)}. The ${money(Math.abs(diff))} difference is kept as bank charges and every ticked invoice is marked fully paid.`,
        confirmText: "Knock off",
      });
      if (!ok) return;
    }
    try {
      const res = receiptId
        ? await knock.mutateAsync({ id: receiptId, items: payload(), mode, paymentAdviceNumber: paNumber })
        : await create.mutateAsync({
            clientId: clientId!, currency, amount: received, receivedDate, bankReference: bankRef,
            items: payload(), knockOff: true, mode, paymentAdviceNumber: paNumber,
          });
      const r = res.result;
      toast({ title: "Payment knocked off", description: r ? `${r.paid} paid${r.partPaid ? `, ${r.partPaid} part-paid` : ""}.` : undefined });
      reset();
    } catch (err) {
      errorDialog({ title: "Not knocked off", message: apiErrorMessage(err) });
    }
  };

  const doLog = async () => {
    const problem = checkMoney();
    if (problem) return errorDialog({ title: problem });
    try {
      const res = await create.mutateAsync({
        clientId: clientId!, currency, amount: received, receivedDate, bankReference: bankRef,
        items: payload().map(({ type, id }) => ({ type, id, deductVat: false, whtPercent: 0, whtOn: "BOTH" as const, ncdPercent: 0 })),
        requestAdvice: askAdvice,
      });
      toast({
        title: "Payment logged, waiting for the payment advice",
        description: res.adviceSentTo?.length
          ? `Asked ${res.adviceSentTo.join(", ")} for the payment advice.`
          : res.adviceError || undefined,
      });
      reset();
    } catch (err) {
      errorDialog({ title: "Not logged", message: apiErrorMessage(err) });
    }
  };

  const loadReceipt = (r: Receipt) => {
    setReceiptId(r.id);
    setClientId(r.clientId);
    setCurrency(r.currency);
    setAmount(String(r.amount));
    setReceivedDate(r.receivedDate);
    setBankRef(r.bankReference);
    setPaNumber(r.paymentAdviceNumber);
    setPreselect(r.items.map(keyOf));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const sym = currency === "USD" ? "$" : "₦";

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-heading font-semibold">Receive <span className="font-accent text-primary">payment</span></h1>
        <p className="text-sm text-muted-foreground">
          Enter the money, tick the invoices it paid, check the deductions, knock off. No payment advice yet? Log it and
          ask the client for it.
        </p>
      </div>
        <ExcelLink path="/api/payments/receipts" label="Payments received (Excel)" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <DetailCard
            title={receiptId ? "Knock off a logged payment" : "Money received"}
            icon={<Wallet className="h-4 w-4 text-muted-foreground" />}
            action={receiptId ? <Button variant="ghost" size="sm" onClick={reset}>New payment instead</Button> : undefined}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="col-span-2 space-y-1 sm:col-span-1">
                <Label className="text-xs">Client</Label>
                <Select
                  value={clientId ? String(clientId) : undefined}
                  onValueChange={(v) => { setClientId(Number(v)); setSelected(new Set()); }}
                  disabled={!!receiptId}
                >
                  <SelectTrigger><SelectValue placeholder="Pick client" /></SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>{c.code} — {c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Currency</Label>
                <Select value={currency} onValueChange={(v) => { setCurrency(v); setSelected(new Set()); }} disabled={!!receiptId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NGN">NGN</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Amount received</Label>
                <Input type="number" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!!receiptId} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Date received</Label>
                <Input type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} disabled={!!receiptId} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bank reference</Label>
                <Input value={bankRef} onChange={(e) => setBankRef(e.target.value)} placeholder="optional" disabled={!!receiptId} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Payment advice no.</Label>
                <Input value={paNumber} onChange={(e) => setPaNumber(e.target.value)} placeholder="when you have it" />
              </div>
            </div>
            {clientId && open.data && <ClientDefaults settings={open.data.settings} />}
          </DetailCard>

          {clientId && (
            <DetailCard
              title="Invoices it paid"
              description="Change VAT, WHT % (and whether it is on the mark-up, the reimbursable part or both) or NCD % on any line. Net payable = owed − VAT kept − WHT − NCD."
              contentClassName="p-0 pt-0"
              action={
                <Button size="sm" variant="outline" className="gap-1.5" onClick={autoPick} disabled={!items.length}>
                  <Sparkles className="h-3.5 w-3.5" /> Pick to match amount
                </Button>
              }
            >
              {open.isLoading ? (
                <div className="p-5"><Skeleton className="h-32" /></div>
              ) : !items.length ? (
                <p className="p-5 text-sm text-muted-foreground">Nothing unpaid in {currency} for this client.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-xs text-muted-foreground">
                      <tr>
                        <th className="w-8 p-2 pl-4">
                          <Checkbox
                            checked={picked.length === rows.length && rows.length > 0}
                            onCheckedChange={(v) => setSelected(v === true ? new Set(rows.map((r) => keyOf(r.it))) : new Set())}
                          />
                        </th>
                        <th className="p-2 text-left">Invoice</th>
                        <th className="p-2 text-right">Owed</th>
                        <th className="p-2 text-center">VAT kept</th>
                        <th className="p-2 text-right">WHT % · on</th>
                        <th className="p-2 text-right">NCD %</th>
                        <th className="p-2 text-right">Net payable</th>
                        {mode === "ACTUAL" && <th className="p-2 pr-4 text-right">Paid</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {rows.map(({ it, c, d }) => {
                        const k = keyOf(it);
                        const on = selected.has(k);
                        return (
                          <tr key={k} className={cn(on && "bg-primary/5")}>
                            <td className="p-2 pl-4"><Checkbox checked={on} onCheckedChange={(v) => toggle(k, v === true)} /></td>
                            <td className="min-w-48 p-2">
                              <Link href={docHref(it)} className="font-mono text-xs font-medium hover:underline">{it.number}</Link>
                              <p className="line-clamp-1 text-xs text-muted-foreground">
                                {prettyDate(it.sentDate || it.date)} · {it.description}
                              </p>
                              {it.paidSoFar > 0 && <p className="text-[11px] text-amber-700">part-paid {money(it.paidSoFar)}</p>}
                            </td>
                            <td className="p-2 text-right tabular-nums">{money(it.outstanding)}</td>
                            <td className="p-2 text-center">
                              <div className="flex flex-col items-center">
                                <Checkbox
                                  checked={c.deductVat && !it.noDeductions}
                                  disabled={!it.vat || it.noDeductions}
                                  onCheckedChange={(v) => setChoice(k, { deductVat: v === true })}
                                />
                                {d.vat > 0 && <span className="text-[11px] text-muted-foreground">{money(d.vat)}</span>}
                              </div>
                            </td>
                            <td className="p-2 text-right">
                              {it.noDeductions ? (
                                <span className="text-xs text-muted-foreground">none</span>
                              ) : (
                                <>
                                  <div className="flex items-center justify-end gap-1">
                                    <Input
                                      type="number" step="0.5" className="h-8 w-16 text-right"
                                      value={c.whtPercent}
                                      onChange={(e) => setChoice(k, { whtPercent: Number(e.target.value) })}
                                    />
                                    <select
                                      className="h-8 rounded-md border bg-background px-1 text-xs"
                                      value={c.whtOn}
                                      title="What WHT is taken on"
                                      onChange={(e) => setChoice(k, { whtOn: e.target.value as WhtOn })}
                                    >
                                      <option value="MARKUP" disabled={!it.markupPart}>Mark-up</option>
                                      <option value="REIM" disabled={!it.reimPart}>Reimb.</option>
                                      <option value="BOTH">Both</option>
                                    </select>
                                  </div>
                                  {d.wht > 0 && <span className="text-[11px] text-muted-foreground">{money(d.wht)}</span>}
                                </>
                              )}
                            </td>
                            <td className="p-2 text-right">
                              <Input
                                type="number" step="0.5" className="ml-auto h-8 w-16 text-right"
                                disabled={it.noDeductions}
                                value={c.ncdPercent}
                                onChange={(e) => setChoice(k, { ncdPercent: Number(e.target.value) })}
                              />
                              {d.ncd > 0 && <span className="text-[11px] text-muted-foreground">{money(d.ncd)}</span>}
                            </td>
                            <td className="p-2 text-right font-medium tabular-nums">
                              {money(d.net)}
                              <p className="text-[11px] font-normal text-muted-foreground">
                                {it.noDeductions
                                  ? "debit note: no deductions"
                                  : it.markupPart > 0
                                    ? `mark-up ${money(it.markupPart)} · reimb. ${money(it.reimPart)}`
                                    : "no mark-up"}
                              </p>
                            </td>
                            {mode === "ACTUAL" && (
                              <td className="p-2 pr-4 text-right">
                                <Input
                                  type="number" step="0.01" className="ml-auto h-8 w-28 text-right"
                                  disabled={!on}
                                  value={c.net ?? ""}
                                  onChange={(e) => setChoice(k, { net: e.target.value === "" ? null : Number(e.target.value) })}
                                />
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </DetailCard>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <DetailCard title="Check and finish">
            <div className="space-y-4">
              <div className="space-y-1.5 text-sm">
                <Row label={`Ticked (${picked.length})`} value={`${sym}${money(picked.reduce((a, r) => a + r.it.outstanding, 0))}`} />
                <Row label="VAT kept" value={`− ${sym}${money(picked.reduce((a, r) => a + r.d.vat, 0))}`} />
                <Row label="WHT" value={`− ${sym}${money(picked.reduce((a, r) => a + r.d.wht, 0))}`} />
                <Row label="NCD" value={`− ${sym}${money(picked.reduce((a, r) => a + r.d.ncd, 0))}`} />
                <Row label={mode === "ACTUAL" ? "Paid per invoice" : "Net payable"} value={`${sym}${money(mode === "ACTUAL" ? netGiven : netPayable)}`} strong />
                <Row label="Received" value={`${sym}${money(received)}`} strong />
                <div
                  className={cn(
                    "flex justify-between rounded-md px-2 py-1.5 font-semibold",
                    Math.abs(diff) < 0.01 ? "bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300" : "bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300",
                  )}
                >
                  <span>{Math.abs(diff) < 0.01 ? "Balanced" : diff > 0 ? "Short by" : "Over by"}</span>
                  <span className="tabular-nums">{sym}{money(Math.abs(diff))}</span>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">If it doesn't balance</p>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input type="radio" className="mt-1" checked={mode === "SETTLE"} onChange={() => setMode("SETTLE")} />
                  <span>Let it go: mark the ticked invoices fully paid; the difference is kept as bank charges</span>
                </label>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input type="radio" className="mt-1" checked={mode === "ACTUAL"} onChange={() => setMode("ACTUAL")} />
                  <span>Enter what was paid on each invoice (short ones stay part-paid)</span>
                </label>
              </div>

              <Button className="w-full gap-2" onClick={doKnockOff} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Knock off
              </Button>

              {!receiptId && (
                <div className="space-y-2 border-t pt-4">
                  <p className="text-xs text-muted-foreground">
                    No payment advice yet? Log the money now (tick the invoices you think it covers, if you know) and knock
                    it off when the advice comes.
                  </p>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={askAdvice} onCheckedChange={(v) => setAskAdvice(v === true)} />
                    Email the client's vendor services for the payment advice
                  </label>
                  <Button variant="outline" className="w-full gap-2" onClick={doLog} disabled={busy}>
                    <Mail className="h-4 w-4" /> Log payment, wait for advice
                  </Button>
                </div>
              )}
            </div>
          </DetailCard>

          <Waiting onPick={loadReceipt} activeId={receiptId} />
        </div>
      </div>

      <RecentReceipts />
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", strong && "font-semibold")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function ClientDefaults({ settings }: { settings: PaymentSettings }) {
  const save = useSavePaymentSettings();
  const { toast } = useToast();
  const [s, setS] = useState(settings);
  const [openPanel, setOpenPanel] = useState(false);
  useEffect(() => setS(settings), [settings]);
  const summary = [
    s.deductsVat ? "keeps VAT" : "pays VAT",
    `WHT ${s.whtPercent}% on ${s.whtOn === "MARKUP" ? "mark-up" : s.whtOn === "REIM" ? "reimbursable" : "both"}`,
    s.ncdApplies ? `NCD ${s.ncdPercent}% on ${s.deductionBase === "NET" ? "amount before VAT" : "mark-up"}` : "no NCD",
  ].join(" · ");
  return (
    <div className="mt-4 rounded-lg border bg-muted/20 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Client's usual deductions: {summary}</span>
        <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setOpenPanel((o) => !o)}>
          {openPanel ? "Close" : "Change"}
        </Button>
      </div>
      {openPanel && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <label className="flex items-center gap-2 text-xs">
            <Checkbox checked={s.deductsVat} onCheckedChange={(v) => setS({ ...s, deductsVat: v === true })} /> Keeps VAT
          </label>
          <div className="space-y-1">
            <Label className="text-xs">WHT %</Label>
            <Input type="number" step="0.5" className="h-8" value={s.whtPercent} onChange={(e) => setS({ ...s, whtPercent: Number(e.target.value) })} />
          </div>
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={s.ncdApplies} onCheckedChange={(v) => setS({ ...s, ncdApplies: v === true })} /> NCD %
            </label>
            <Input type="number" step="0.5" className="h-8" disabled={!s.ncdApplies} value={s.ncdPercent} onChange={(e) => setS({ ...s, ncdPercent: Number(e.target.value) })} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">WHT on</Label>
            <Select value={s.whtOn} onValueChange={(v) => setS({ ...s, whtOn: v as WhtOn })}>
              <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="MARKUP">Mark-up</SelectItem>
                <SelectItem value="REIM">Reimbursable</SelectItem>
                <SelectItem value="BOTH">Both (amount before VAT)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">NCD on</Label>
            <Select value={s.deductionBase} onValueChange={(v) => setS({ ...s, deductionBase: v as PaymentSettings["deductionBase"] })}>
              <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="MARKUP_ELSE_NET">Mark-up (else amount before VAT)</SelectItem>
                <SelectItem value="NET">Amount before VAT</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-full flex justify-end">
            <Button
              size="sm"
              disabled={save.isPending}
              onClick={async () => {
                try {
                  await save.mutateAsync(s);
                  toast({ title: "Defaults saved for this client" });
                  setOpenPanel(false);
                } catch (err) {
                  errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
                }
              }}
            >
              Save as this client's defaults
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Waiting({ onPick, activeId }: { onPick: (r: Receipt) => void; activeId: number | null }) {
  const { data = [], isLoading } = useReceipts("AWAITING_ADVICE");
  const ask = useRequestAdvice();
  const del = useDeleteReceipt();
  const { toast } = useToast();
  return (
    <DetailCard title="Waiting for payment advice" description="Click one when the advice comes, to knock it off." contentClassName="p-0 pt-0">
      {isLoading ? (
        <div className="p-5"><Skeleton className="h-16" /></div>
      ) : !data.length ? (
        <p className="p-5 text-sm text-muted-foreground">Nothing waiting.</p>
      ) : (
        <div className="max-h-96 divide-y overflow-y-auto">
          {data.map((r) => (
            <div key={r.id} className={cn("flex items-center gap-2 px-4 py-2.5", activeId === r.id && "bg-primary/5")}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onPick(r)}>
                <p className="text-sm font-medium"><span className="font-mono text-xs text-muted-foreground">{r.internalId}</span> · {r.clientCode} · {r.currency} {money(r.amount)}</p>
                <p className="text-xs text-muted-foreground">
                  {prettyDate(r.receivedDate)}{r.bankReference ? ` · ${r.bankReference}` : ""} ·{" "}
                  {r.adviceRequestedAt ? `asked ${prettyDate(r.adviceRequestedAt)}` : "not asked yet"}
                </p>
              </button>
              <Button aria-label="Ask for the payment advice"
                variant="ghost" size="icon" className="h-8 w-8" title="Ask for the payment advice"
                onClick={async () => {
                  try {
                    const res = await ask.mutateAsync(r.id);
                    toast({ title: "Payment advice requested", description: res.sentTo.join(", ") });
                  } catch (err) {
                    errorDialog({ title: "Not sent", message: apiErrorMessage(err) });
                  }
                }}
              >
                <Mail className="h-4 w-4" />
              </Button>
              <Button aria-label="Delete"
                variant="ghost" size="icon" className="h-8 w-8 text-destructive" title="Delete"
                onClick={async () => {
                  const ok = await confirmDialog({ title: "Delete this logged payment?", description: "Nothing was knocked off with it.", confirmText: "Delete", destructive: true });
                  if (!ok) return;
                  try { await del.mutateAsync(r.id); } catch (err) { errorDialog({ title: "Not deleted", message: apiErrorMessage(err) }); }
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </DetailCard>
  );
}

function RecentReceipts() {
  const { data = [] } = useReceipts("ALLOCATED");
  const undo = useUndoReceipt();
  const { toast } = useToast();
  if (!data.length) return null;
  return (
    <DetailCard title="Knocked off" description="Undo puts the invoices back to unpaid and the payment back to waiting." contentClassName="p-0 pt-0">
      <div className="max-h-96 divide-y overflow-y-auto">
        {data.slice(0, 50).map((r) => (
          <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <Link href={`/payments/${r.id}`} className="nudge-on-hover min-w-0 flex-1 rounded-lg hover:text-primary">
              <p className="font-medium">
                <span className="font-mono text-xs text-muted-foreground">{r.internalId}</span> · {r.clientCode} · {r.currency} {money(r.amount)} <ToneBadge tone="green" className="ml-1">{r.items.length} doc{r.items.length === 1 ? "" : "s"}</ToneBadge>
                <ChevronRight className="nudge ml-1 inline h-4 w-4 text-muted-foreground" aria-hidden />
              </p>
              <p className="text-xs text-muted-foreground">
                {prettyDate(r.receivedDate)}{r.paymentAdviceNumber ? ` · PA ${r.paymentAdviceNumber}` : ""}{r.bankReference ? ` · ${r.bankReference}` : ""} · open for totals and print
              </p>
            </Link>
            <Button
              variant="outline" size="sm" className="gap-1.5"
              onClick={async () => {
                const ok = await confirmDialog({ title: "Undo this knock-off?", description: "Its payments are removed from the invoices.", confirmText: "Undo" });
                if (!ok) return;
                try {
                  await undo.mutateAsync(r.id);
                  toast({ title: "Undone. The payment is back under waiting." });
                } catch (err) {
                  errorDialog({ title: "Not undone", message: apiErrorMessage(err) });
                }
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Undo
            </Button>
          </div>
        ))}
      </div>
    </DetailCard>
  );
}

