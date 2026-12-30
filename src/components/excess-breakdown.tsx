// Where a WCC's (or PFI's) excess came from, line by line: what the document allowed against what
// its SEs billed (quantity, rate, amount), which SE went past the allowance, and a log of the
// explained excess (e.g. "2 days x $10,000 = $20,000 on Operating rate, SE 123").
// Suggestions come from the comparison; a person logs them (or adds their own) so it is on record.
import { ExcelLink } from "@/components/excel-link";
import { useState } from "react";
import { Link } from "wouter";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  apiErrorMessage,
  recMoney,
  useExcessBreakdown,
  useRemoveExcessItem,
  useSaveExcessItem,
  useSetLineLink,
  useAddLineCover,
  useRemoveLineCover,
  type Cur,
  type DocKind,
  type ExcessBreakdown as Breakdown,
  type ExcessLine,
  type ExcessItemInput,
  type ExcessReason,
  type ExcessSuggestion,
} from "@/api-client";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";

const SYM: Record<Cur, string> = { USD: "$", NGN: "₦" };
const money = (c: Cur, n: number | null | undefined) => (n == null ? "—" : `${SYM[c]}${recMoney(n)}`);
const qty = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: 4 });

const STATE: Record<string, { label: string; cls: string }> = {
  MATCH: { label: "Matches", cls: "border-transparent bg-green-500/15 text-green-700 dark:text-green-400" },
  EXCESS: { label: "Billed more", cls: "border-transparent bg-violet-500/15 text-violet-700 dark:text-violet-400" },
  SHORT: { label: "Billed less", cls: "border-transparent bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  NOT_BILLED: { label: "Not billed yet", cls: "border-transparent bg-muted text-muted-foreground" },
  COVERED: { label: "Covered by excess", cls: "border-transparent bg-sky-500/15 text-sky-700 dark:text-sky-400" },
  USED: { label: "Excess used on other lines", cls: "border-transparent bg-sky-500/15 text-sky-700 dark:text-sky-400" },
};

/** Excess still free on a line, and what a line still needs (not billed, not covered). */
const lineFree = (data: Breakdown, l: ExcessLine) =>
  data.suggestions.filter((s) => s.lineKey === l.key).reduce((t, s) => t + s.amount, 0);
const lineGap = (l: ExcessLine) => Math.max(l.allowedAmount - l.billedAmount - l.coveredIn, 0);

/** Use the excess on one line to cover another line of the same document. Never automatic. */
function CoverDialog({ kind, docId, data, from, onClose }: {
  kind: DocKind; docId: number; data: Breakdown; from: ExcessLine; onClose: () => void;
}) {
  const add = useAddLineCover(kind, docId);
  const targets = data.lines.filter((l) => l.key !== from.key && l.currency === from.currency && lineGap(l) > 1);
  const free = lineFree(data, from);
  const [toKey, setToKey] = useState(targets[0]?.key ?? "");
  const to = targets.find((l) => l.key === toKey);
  const most = to ? Math.min(free, lineGap(to)) : 0;
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const submit = async () => {
    try {
      await add.mutateAsync({ fromKey: from.key, toKey, amount: amount.trim() ? Number(amount.replace(/,/g, "")) : null, note });
      onClose();
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Use this excess to cover another line</DialogTitle>
          <DialogDescription>
            "{from.description}" has {money(from.currency, free)} excess free. If the SE line also stands for another {kind} line, pick it here.
            A line you don't pick stays "not invoiced".
          </DialogDescription>
        </DialogHeader>
        {targets.length === 0 ? (
          <p className="text-sm text-muted-foreground">No other {from.currency} line on this {kind} still needs billing.</p>
        ) : (
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label>Line it covers</Label>
              <Select value={toKey} onValueChange={(v) => { setToKey(v); setAmount(""); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {targets.map((l) => (
                    <SelectItem key={l.key} value={l.key}>{l.description} (needs {money(l.currency, lineGap(l))})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Amount ({from.currency})</Label>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`${recMoney(most)} (the most allowed)`} />
              <p className="text-xs text-muted-foreground">Leave empty to use the most allowed: {money(from.currency, most)}.</p>
            </div>
            <div className="space-y-1">
              <Label>Note (optional)</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. SE line 3 covers accommodation and breakfast" />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={add.isPending || !to}>
            {add.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Use it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const REASONS: { value: ExcessReason; label: string }[] = [
  { value: "QTY", label: "More quantity than allowed" },
  { value: "RATE", label: "Higher rate than allowed" },
  { value: "NOT_ON_DOC", label: "Not on the WCC" },
  { value: "AMOUNT", label: "Billed more on the line" },
  { value: "OTHER", label: "Other" },
];

function pick(s: ExcessSuggestion): ExcessItemInput {
  const { seId, wccLineId, component, reason, currency, unit, allowedQty, billedQty, excessQty, unitRate, amount, note } = s;
  return { seId, wccLineId, component, reason, currency, unit, allowedQty, billedQty, excessQty, unitRate, amount, note };
}

function ItemDialog({ kind, docId, data, onClose }: { kind: DocKind; docId: number; data: Breakdown; onClose: () => void }) {
  const save = useSaveExcessItem(kind, docId);
  const { toast } = useToast();
  const withExcess = data.perSe.find((p) => p.excess.USD > 0 || p.excess.NGN > 0);
  const [seId, setSeId] = useState(String(withExcess?.seId ?? data.ses[0]?.id ?? ""));
  const [lineKey, setLineKey] = useState("none");
  const [component, setComponent] = useState("");
  const [reason, setReason] = useState<ExcessReason>("QTY");
  const [currency, setCurrency] = useState<Cur>(data.excess.NGN > 0 && !data.excess.USD ? "NGN" : "USD");
  const [unit, setUnit] = useState("");
  const [extra, setExtra] = useState("");
  const [rate, setRate] = useState("");
  const [note, setNote] = useState("");
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));
  const amount = (num(extra) ?? 0) * (num(rate) ?? 0);
  // only lines this SE billed on an invoice can carry its excess
  const sid = Number(seId);
  const seLines = data.lines.filter((l) => l.billedBy.some((b) => b.seId === sid));
  const seHasInvoice = seLines.length > 0 || data.notOnDoc.some((b) => b.seId === sid);
  const pickSe = (v: string) => {
    setSeId(v);
    if (!data.lines.some((l) => l.key === lineKey && l.billedBy.some((b) => b.seId === Number(v)))) setLineKey("none");
  };

  const chooseLine = (key: string) => {
    setLineKey(key);
    const l = data.lines.find((x) => x.key === key);
    if (!l) return;
    setComponent(l.description);
    setCurrency(l.currency);
    setUnit(l.unit);
    setRate(String(l.allowedRate || ""));
    if (l.extraQty > 0) setExtra(String(l.extraQty));
  };

  const submit = async () => {
    if (!seId) return errorDialog({ title: "Pick the SE", message: "Pick the SE that carries this excess." });
    if (!seHasInvoice) return errorDialog({ title: "No invoice on this SE", message: "Only lines billed on an invoice can have an excess. Invoice the SE first." });
    if (!component.trim()) return errorDialog({ title: "What was it?", message: "Name the line or component, e.g. Operating rate." });
    if (!(amount > 0)) return errorDialog({ title: "Amount missing", message: "Enter the extra quantity and the unit rate." });
    const line = data.lines.find((x) => x.key === lineKey);
    try {
      await save.mutateAsync({
        body: {
          seId: Number(seId), wccLineId: line?.wccLineId ?? null, component: component.trim(), reason, currency, unit,
          allowedQty: line?.allowedQty ?? null, billedQty: line?.billedQty ?? null,
          excessQty: num(extra), unitRate: num(rate), note,
        },
      });
      toast({ title: "Excess line logged" });
      onClose();
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Log where excess came from</DialogTitle>
          <DialogDescription>For example: 2 extra days of operating rate at $10,000 a day.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>SE</Label>
            <Select value={seId} onValueChange={pickSe}>
              <SelectTrigger><SelectValue placeholder="Pick the SE" /></SelectTrigger>
              <SelectContent>{data.ses.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.seNumber}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{kind} line</Label>
            <Select value={lineKey} onValueChange={chooseLine}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not on the {kind} / other</SelectItem>
                {seLines.map((l) => <SelectItem key={l.key} value={l.key}>{l.description} ({l.currency})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {!seHasInvoice && (
            <p className="text-xs text-amber-700 dark:text-amber-300 sm:col-span-2">
              This SE has no invoice yet. Only lines billed on an invoice can have an excess.
            </p>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label>Component</Label>
            <Input value={component} onChange={(e) => setComponent(e.target.value)} placeholder="e.g. Operating rate" />
          </div>
          <div className="space-y-1">
            <Label>Why</Label>
            <Select value={reason} onValueChange={(v) => setReason(v as ExcessReason)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Currency</Label>
            <Select value={currency} onValueChange={(v) => setCurrency(v as Cur)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="USD">USD</SelectItem><SelectItem value="NGN">NGN</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Extra quantity</Label>
            <Input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="2" />
          </div>
          <div className="space-y-1">
            <Label>Unit</Label>
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="days" />
          </div>
          <div className="space-y-1">
            <Label>Unit rate</Label>
            <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="10000" />
          </div>
          <div className="space-y-1">
            <Label>Note (optional)</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter className="items-center gap-3">
          <span className="mr-auto text-sm">Excess: <span className="font-mono font-medium">{money(currency, amount)}</span></span>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Log it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Which WCC / PFI line an invoice line bills: automatic, a line of the same currency, or not on the document. */
function LinePicker({ kind, docId, data, line, onDone }: {
  kind: DocKind; docId: number; data: Breakdown;
  line: { lineRef: string; currency: Cur; matchedKey?: string; byHand: boolean };
  onDone?: () => void;
}) {
  const setLink = useSetLineLink(kind, docId);
  const options = data.docLines.filter((d) => d.currency === line.currency);
  const value = line.byHand ? (line.matchedKey || "none") : "auto";
  const choose = async (v: string) => {
    try {
      await setLink.mutateAsync({ lineRef: line.lineRef, docLineKey: v === "auto" ? null : v === "none" ? "" : v });
      onDone?.();
    } catch (err) {
      errorDialog({ title: "Not changed", message: apiErrorMessage(err) });
    }
  };
  const auto = data.docLines.find((d) => d.key === line.matchedKey);
  return (
    <Select value={value} onValueChange={choose} disabled={setLink.isPending}>
      <SelectTrigger className="h-8 w-full min-w-[12rem] text-xs" aria-label="Which line of the document this invoice line bills">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="auto">Automatic{!line.byHand ? (auto ? `: ${auto.description}` : `: not on the ${kind}`) : ""}</SelectItem>
        {options.map((d) => (
          <SelectItem key={d.key} value={d.key}>{d.description} ({d.currency} {d.rate ? money(d.currency, d.rate) : "amount"})</SelectItem>
        ))}
        <SelectItem value="none">Not on the {kind}</SelectItem>
      </SelectContent>
    </Select>
  );
}

export function ExcessBreakdown({ kind, docId }: { kind: DocKind; docId: number }) {
  const { data, isLoading } = useExcessBreakdown(kind, docId);
  const save = useSaveExcessItem(kind, docId);
  const remove = useRemoveExcessItem(kind, docId);
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [coverFrom, setCoverFrom] = useState<ExcessLine | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  const removeCover = useRemoveLineCover(kind, docId);

  if (isLoading) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (!data) return null;
  const curs = (["USD", "NGN"] as Cur[]).filter((c) => data.excess[c] > 0 || data.explained[c] > 0);
  const open = data.suggestions.filter((s) => !s.logged);

  const logOne = async (s: ExcessSuggestion) => {
    try {
      await save.mutateAsync({ body: pick(s) });
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    }
  };
  const logAll = async () => {
    setBusy(true);
    try {
      for (const s of open) await save.mutateAsync({ body: pick(s) });
      toast({ title: `${open.length} excess line${open.length === 1 ? "" : "s"} logged` });
    } catch (err) {
      errorDialog({ title: "Not all saved", message: apiErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  const dropCover = async (id: number, label: string) => {
    if (!(await confirmDialog({ title: "Take this cover back?", description: `${label}. The excess goes back to its line and the other line counts as not invoiced again.`, confirmText: "Take back" }))) return;
    try {
      await removeCover.mutateAsync(id);
    } catch (err) {
      errorDialog({ title: "Not removed", message: apiErrorMessage(err) });
    }
  };
  const drop = async (id: number, label: string) => {
    if (!(await confirmDialog({ title: "Remove this excess line?", description: `${label}. It stays in the SE's history.`, confirmText: "Remove" }))) return;
    try {
      await remove.mutateAsync(id);
    } catch (err) {
      errorDialog({ title: "Not removed", message: apiErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Where the excess came from</p>
          <p className="text-xs text-muted-foreground">The rate is the same on the {kind}, the SE and the invoice; the units are compared. Extra units × rate = excess.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {curs.map((c) => {
            // every excess comes from a line; "logged" = someone recorded those lines with a reason
            const done = data.explained[c] >= data.excess[c] - 1;
            return (
              <Badge key={c} variant="outline" className={done ? "border-transparent bg-green-500/15 text-green-700 dark:text-green-400" : ""}>
                {money(c, data.excess[c])} excess · {done ? "all logged" : `${money(c, data.explained[c])} logged, rest shown below to log`}
              </Badge>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{kind} line</TableHead>
              <TableHead className="text-right">Allowed</TableHead>
              <TableHead className="text-right">Billed</TableHead>
              <TableHead className="text-right">Extra</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.lines.length === 0 && (
              <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground">This {kind} has no priced lines to compare.</TableCell></TableRow>
            )}
            {data.lines.map((l) => (
              <TableRow key={l.key} className="align-top">
                <TableCell className="min-w-[160px]">
                  <div className="text-sm font-medium">{l.description}</div>
                  {l.billedBy.length > 0 && (
                    <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
                      {l.billedBy.map((b, i) => (
                        <div key={i}>
                          <Link href={`/reconcile?se=${b.seId}`} className="font-mono text-primary hover:underline">{b.seNumber}</Link>
                          {` · ${qty(b.qty)} ${l.unit}`}
                          {b.extraQty > 0 && <span className="font-medium text-violet-700 dark:text-violet-400"> · {qty(b.extraQty)} over</span>}
                          {b.byHand && <Badge variant="outline" className="ml-1.5 px-1 py-0 text-[10px]">set by hand</Badge>}
                          {b.lineRef && (
                            <button type="button" className="ml-2 text-primary hover:underline"
                              onClick={() => setSwitching(switching === b.lineRef ? null : b.lineRef)}>
                              {switching === b.lineRef ? "Close" : "Switch line"}
                            </button>
                          )}
                          {b.lineRef && switching === b.lineRef && (
                            <div className="mt-1 max-w-xs">
                              <p className="mb-1 text-[11px]">Invoice line "{b.description}" ({b.invoiceNumber}) bills:</p>
                              <LinePicker kind={kind} docId={docId} data={data}
                                line={{ lineRef: b.lineRef, currency: l.currency, matchedKey: l.key, byHand: b.byHand }}
                                onDone={() => setSwitching(null)} />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {l.coveredBy.map((c) => (
                    <div key={c.coverId} className="mt-0.5 text-xs text-sky-700 dark:text-sky-400">
                      {money(l.currency, c.amount)} covered by excess on "{c.fromDescription}"
                      {c.bySe.length > 0 && <> ({c.bySe.map((s) => s.seNumber).join(", ")})</>}
                    </div>
                  ))}
                  {l.coveredOut > 0 && (
                    <div className="mt-0.5 text-xs text-sky-700 dark:text-sky-400">{money(l.currency, l.coveredOut)} of its excess covers other lines</div>
                  )}
                  {lineFree(data, l) > 1 && data.lines.some((t) => t.key !== l.key && t.currency === l.currency && lineGap(t) > 1) && (
                    <Button variant="outline" size="sm" className="mt-1.5 h-7 text-xs" onClick={() => setCoverFrom(l)}>
                      Use excess to cover another line
                    </Button>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-mono text-sm">
                  {qty(l.allowedQty)} {l.unit}
                  <div className="text-xs text-muted-foreground">@ {money(l.currency, l.allowedRate)}</div>
                  <div className="text-xs text-muted-foreground">{money(l.currency, l.allowedAmount)}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-mono text-sm">
                  {qty(l.billedQty)} {l.unit}
                  <div className="text-xs text-muted-foreground">@ {money(l.currency, l.billedRate)}</div>
                  <div className="text-xs text-muted-foreground">{money(l.currency, l.billedAmount)}</div>
                </TableCell>
                <TableCell className={`whitespace-nowrap text-right font-mono text-sm ${l.extraQty > 0 ? "font-semibold text-violet-700 dark:text-violet-400" : ""}`}>
                  {l.extraQty > 0 ? `+${qty(l.extraQty)} ${l.unit}` : l.extraQty < 0 ? `${qty(l.extraQty)} ${l.unit}` : "—"}
                </TableCell>
                <TableCell className={`whitespace-nowrap text-right font-mono text-sm ${l.difference > 0 ? "font-semibold" : ""}`}>
                  {l.difference ? `${l.difference > 0 ? "+" : ""}${money(l.currency, l.difference)}` : "—"}
                </TableCell>
                <TableCell><Badge className={`whitespace-nowrap ${STATE[l.state]?.cls ?? ""}`}>{STATE[l.state]?.label ?? l.state}</Badge></TableCell>
              </TableRow>
            ))}
            {data.notOnDoc.map((b, i) => (
              <TableRow key={`x${i}`} className="align-top">
                <TableCell>
                  <div className="text-sm font-medium">{b.description}</div>
                  <div className="text-xs text-muted-foreground">
                    <Link href={`/reconcile?se=${b.seId}`} className="font-mono text-primary hover:underline">{b.seNumber}</Link> · {b.invoiceNumber}
                  </div>
                </TableCell>
                <TableCell className="text-right text-sm text-muted-foreground">not on the {kind}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-mono text-sm">
                  {qty(b.qty)} {b.unit}
                  <div className="text-xs text-muted-foreground">@ {money(b.currency, b.rate)}</div>
                  <div className="text-xs text-muted-foreground">{money(b.currency, b.amount)}</div>
                </TableCell>
                <TableCell className="text-right font-mono text-sm">—</TableCell>
                <TableCell className="whitespace-nowrap text-right font-mono text-sm font-semibold">+{money(b.currency, b.amount)}</TableCell>
                <TableCell className="space-y-1.5">
                  <Badge className={STATE.EXCESS.cls}>Not on {kind}</Badge>
                  {b.lineRef && (
                    <div>
                      <p className="mb-1 text-[11px] text-muted-foreground">Which {kind} line is it?</p>
                      <LinePicker kind={kind} docId={docId} data={data} line={{ ...b, matchedKey: "" }} />
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {data.covers.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Lines covered by excess on another line ({data.covers.length})</p>
          <div className="divide-y rounded-xl border">
            {data.covers.map((c) => (
              <div key={c.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
                <div className="min-w-0">
                  <p>
                    <span className="font-medium">{c.fromDescription || "(line removed)"}</span> covers{" "}
                    <span className="font-medium">{c.toDescription || "(line removed)"}</span>:{" "}
                    <span className="font-mono">{money(c.currency, c.applied)}</span>
                    {c.applied < c.amount - 1 && <span className="text-muted-foreground"> of {money(c.currency, c.amount)}</span>}
                  </p>
                  {c.bySe.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      From {c.bySe.map((s) => `${s.seNumber} (${money(c.currency, s.amount)})`).join(", ")}
                    </p>
                  )}
                  {c.note && <p className="text-xs text-muted-foreground">{c.note}</p>}
                  {c.problem && <p className="text-xs text-amber-700 dark:text-amber-300">{c.problem}</p>}
                </div>
                <Button variant="ghost" size="sm" className="h-8 text-destructive" disabled={removeCover.isPending}
                  onClick={() => dropCover(c.id, `${c.fromDescription} covers ${c.toDescription}: ${money(c.currency, c.applied)}`)}>
                  <Trash2 className="mr-1 h-3.5 w-3.5" /> Take back
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {coverFrom && <CoverDialog kind={kind} docId={docId} data={data} from={coverFrom} onClose={() => setCoverFrom(null)} />}

      {data.invoiceLines.length > 0 && (
        <details className="rounded-xl border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Invoice lines and the {kind} line each one bills ({data.invoiceLines.length}
            {data.invoiceLines.some((l) => l.byHand) ? `, ${data.invoiceLines.filter((l) => l.byHand).length} set by hand` : ""})
          </summary>
          <p className="mt-1 text-xs text-muted-foreground">
            The app matches each invoice line to a {kind} line by its rate and description. If a description was edited and it
            picked wrong (or found nothing), choose the right line here. Back to "Automatic" any time.
          </p>
          <div className="mt-3 divide-y">
            {data.invoiceLines.map((l) => (
              <div key={l.lineRef} className="grid gap-2 py-2 sm:grid-cols-[1fr_minmax(14rem,20rem)] sm:items-center">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium" title={l.description}>{l.description || "(no description)"}</p>
                  <p className="text-xs text-muted-foreground">
                    <Link href={`/reconcile?se=${l.seId}`} className="font-mono text-primary hover:underline">{l.seNumber}</Link>
                    {" · "}{l.invoiceNumber} · {qty(l.qty)} × {money(l.currency, l.rate)} = {money(l.currency, l.amount)}
                    {l.byHand && <Badge variant="outline" className="ml-2 px-1 py-0 text-[10px]">set by hand</Badge>}
                  </p>
                </div>
                <LinePicker kind={kind} docId={docId} data={data} line={l} />
              </div>
            ))}
          </div>
        </details>
      )}

      {open.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Suggested from the comparison ({open.length})</p>
            <Button size="sm" onClick={logAll} disabled={busy || save.isPending}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Log all
            </Button>
          </div>
          {open.map((s, i) => (
            <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm">
              <span>
                <Link href={`/reconcile?se=${s.seId}`} className="font-mono text-primary hover:underline">{s.seNumber}</Link>
                {" · "}<span className="font-medium">{s.component}</span>
                {" · "}{s.reason === "NOT_ON_DOC" ? "not on the " + kind : s.excessQty != null ? `${qty(s.excessQty)} ${s.unit} × ${money(s.currency, s.unitRate)}` : s.reasonLabel}
                {" = "}<span className="font-mono font-medium">{money(s.currency, s.amount)}</span>
                {s.note && <span className="text-muted-foreground"> · {s.note}</span>}
              </span>
              <Button size="sm" variant="outline" onClick={() => logOne(s)} disabled={save.isPending || busy}>Log</Button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Excess log ({data.logged.length})</p>
          <div className="flex flex-wrap gap-2">
          {data.logged.length > 0 && <ExcelLink path={`/api/reconcile/doc/${kind}/${docId}/excess-breakdown`} className="h-8 gap-2 text-xs" />}
          <Button size="sm" variant="outline" onClick={() => setAdding(true)} disabled={!data.ses.length}>
            <Plus className="mr-1 h-4 w-4" /> Add a line
          </Button>
          </div>
        </div>
        {data.logged.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing logged yet. Log the suggestions above, or add a line by hand.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SE</TableHead>
                  <TableHead>Component</TableHead>
                  <TableHead>Why</TableHead>
                  <TableHead className="text-right">Extra</TableHead>
                  <TableHead className="text-right">Unit rate</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.logged.map((x) => (
                  <TableRow key={x.id} className={x.invoiced === false ? "opacity-60" : undefined}>
                    <TableCell className="font-mono text-sm">{x.seNumber}</TableCell>
                    <TableCell className="text-sm">
                      {x.component}
                      {x.invoiced === false && (
                        <div className="text-xs text-amber-700 dark:text-amber-300">Not counted: this SE did not bill this line on an invoice. Remove it.</div>
                      )}
                      {x.note && <div className="text-xs text-muted-foreground">{x.note}</div>}
                    </TableCell>
                    <TableCell className="text-xs">{x.reasonLabel}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono text-sm">{x.excessQty != null ? `${qty(x.excessQty)} ${x.unit ?? ""}` : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono text-sm">{money(x.currency, x.unitRate)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono text-sm font-medium">{money(x.currency, x.amount)}</TableCell>
                    <TableCell>
                      <Button size="icon" variant="ghost" aria-label="Remove" title="Remove" onClick={() => drop(x.id, `${x.component}: ${money(x.currency, x.amount)}`)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {adding && <ItemDialog kind={kind} docId={docId} data={data} onClose={() => setAdding(false)} />}
    </div>
  );
}
