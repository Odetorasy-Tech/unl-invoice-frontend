// One WCC or PFI and its SEs: the reconciliation figures, each SE's share and excess, where
// excess went (and came from), with "Use excess" and "Reverse". Used on the Reconcile page,
// the WCC page and the pro forma invoice page.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, Undo2 } from "lucide-react";
import {
  COVER_STATUS_STYLE,
  apiErrorMessage,
  moneyText,
  recMoney,
  useExcessTargets,
  useReverseCoverage,
  useUseExcess,
  useDeleteWccExcess,
  planExcessUse,
  type Cur,
  type DocKind,
  type DocView,
  type ExcessMove,
  type SePosition,
} from "@/api-client";
import { docLabel } from "@/lib/wcc-label";
import { ExcessBreakdown } from "@/components/excess-breakdown";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";

const CURS: Cur[] = ["USD", "NGN"];

export function docHref(kind: DocKind, id: number) {
  return kind === "WCC" ? `/wcc/${id}` : `/invoices/${id}`;
}

export function StatusBadge({ status, label }: { status: string; label: string }) {
  return <Badge variant="outline" className={COVER_STATUS_STYLE[status] ?? ""}>{label}</Badge>;
}

function UseExcessDialog({ se, kind, open, onClose }: { se: SePosition; kind: DocKind; open: boolean; onClose: () => void }) {
  const { data: targets, isLoading } = useExcessTargets(open ? se.id : null);
  const use = useUseExcess();
  const { toast } = useToast();
  const [targetId, setTargetId] = useState("");
  const [targetCur, setTargetCur] = useState<Cur>("NGN");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const target = useMemo(() => targets?.find((t) => String(t.id) === targetId), [targets, targetId]);
  const n = Number(amount.replace(/,/g, ""));

  // how it will be taken: this currency's excess first, then the other at the agreed rate
  const planKey = target && n > 0 ? JSON.stringify([se.id, target.id, targetCur, n]) : "";
  const plan = useQuery({
    queryKey: ["excess-plan", planKey],
    enabled: open && !!planKey,
    retry: false,
    queryFn: () => planExcessUse({ seId: se.id, targetKind: kind, targetId: target!.id, targetCurrency: targetCur, amount: n }),
  });

  const pickTarget = (id: string) => {
    setTargetId(id);
    const t = targets?.find((x) => String(x.id) === id);
    if (!t) return;
    const cur = CURS.find((c) => t.outstanding[c] > 0) ?? targetCur;
    setTargetCur(cur);
    setAmount(String(t.outstanding[cur]));
  };
  const pickCur = (c: Cur) => {
    setTargetCur(c);
    if (target) setAmount(String(target.outstanding[c]));
  };

  const save = async () => {
    if (!target) return errorDialog({ title: "Pick a document", message: `Pick the ${kind} this excess covers.` });
    if (!(n > 0)) return errorDialog({ title: "Amount missing", message: "Enter an amount above zero." });
    try {
      await use.mutateAsync({ seId: se.id, targetKind: kind, targetId: target.id, targetCurrency: targetCur, amount: n, note });
      toast({ title: `Excess of SE ${se.seNumber} used on ${docLabel(target)}` });
      onClose();
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Use excess of SE {se.seNumber}</DialogTitle>
          <DialogDescription>
            Available: {moneyText(se.excessAvailable)}. {kind} excess can only cover another {kind} of the same client.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{kind} to cover</Label>
            <Select value={targetId} onValueChange={pickTarget}>
              <SelectTrigger><SelectValue placeholder={isLoading ? "Loading…" : `Pick a ${kind}`} /></SelectTrigger>
              <SelectContent>
                {(targets ?? []).map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {docLabel(t)} · needs {moneyText(t.outstanding)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!isLoading && targets?.length === 0 && <p className="text-xs text-muted-foreground">No other {kind} of this client needs cover.</p>}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label>Covers</Label>
              <Select value={targetCur} onValueChange={(v) => pickCur(v as Cur)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{CURS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2 space-y-1">
              <Label>Amount ({targetCur})</Label>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
          {planKey && (
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              {plan.isLoading ? (
                <span className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Working it out…</span>
              ) : plan.isError ? (
                <span className="text-destructive">{apiErrorMessage(plan.error)}</span>
              ) : plan.data ? (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">It will be taken like this</p>
                  {plan.data.parts.map((p, i) => (
                    <p key={i} className={p.seCurrency !== targetCur ? "text-amber-700 dark:text-amber-300" : undefined}>
                      {p.seCurrency} {recMoney(p.seAmount)} from the {p.seCurrency} excess
                      {p.seCurrency !== targetCur && ` = ${targetCur} ${recMoney(p.targetAmount)} at ${recMoney(p.fxRate)} (the ${targetCur} excess has run out)`}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          )}
          <div className="space-y-1">
            <Label>Note (optional)</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={use.isPending || plan.isError || !plan.data}>
            {use.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Use excess
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MoveLine({ m, here }: { m: ExcessMove; here: { kind: DocKind; id: number } }) {
  const reverse = useReverseCoverage();
  const reverseOld = useDeleteWccExcess();
  const qc = useQueryClient();
  const { toast } = useToast();
  const incoming = m.target.kind === here.kind && m.target.id === here.id;
  const old = m.kind === "OLD";
  const undo = async () => {
    const ok = await confirmDialog({
      title: "Reverse this use of excess?",
      description: old
        ? `${m.seCurrency} ${recMoney(m.seAmount)} goes back to ${docLabel(m.source!)} as free excess, and ${docLabel(m.target)} is no longer covered by it. This old record is removed (the change is kept in the audit log).`
        : `${m.seCurrency} ${recMoney(m.seAmount)} goes back to SE ${m.seNumber}, and ${docLabel(m.target)} is no longer covered by it. The record stays in the history as reversed.`,
      confirmText: "Reverse",
    });
    if (!ok) return;
    try {
      if (old) {
        await reverseOld.mutateAsync(m.id);
        await qc.invalidateQueries();
      } else await reverse.mutateAsync({ id: m.id });
      toast({ title: "Reversed" });
    } catch (err) {
      errorDialog({ title: "Not reversed", message: apiErrorMessage(err) });
    }
  };
  return (
    <div className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${m.reversedAt ? "opacity-60" : ""}`}>
      <span className={m.reversedAt ? "line-through" : ""}>
        <Badge variant="outline" className="mr-2">{incoming ? "Received" : "Used"}</Badge>
        {m.seCurrency !== m.targetCurrency && (
          <Badge variant="outline" className="mr-2 border-amber-500/50 text-amber-700 dark:text-amber-300">Paid from {m.seCurrency}</Badge>
        )}
        {old && <Badge variant="outline" className="mr-2">Old record</Badge>}
        {m.seCurrency} {recMoney(m.seAmount)}{" "}
        {old ? "of excess" : <>of SE <Link href={`/reconcile?se=${m.seId}`} className="font-mono text-primary hover:underline">{m.seNumber}</Link></>}
        {m.source && <> (issued against <Link href={docHref(m.source.kind, m.source.id)} className="text-primary hover:underline">{docLabel(m.source)}</Link>)</>}
        {" "}covered <Link href={docHref(m.target.kind, m.target.id)} className="text-primary hover:underline">{docLabel(m.target)}</Link>
        {m.seCurrency !== m.targetCurrency && ` (${m.targetCurrency} ${recMoney(m.targetAmount)} at ${recMoney(m.fxRate)})`}
        <span className="text-muted-foreground"> · {new Date(m.createdAt).toLocaleDateString()}</span>
        {m.note && <span className="text-muted-foreground"> · {m.note}</span>}
        {m.reversedAt && <span className="text-muted-foreground"> · reversed {new Date(m.reversedAt).toLocaleDateString()}{m.reverseReason ? `: ${m.reverseReason}` : ""}</span>}
      </span>
      {!m.reversedAt && (m.kind === "EXCESS" || old) && (
        <Button size="sm" variant="outline" onClick={undo} disabled={reverse.isPending || reverseOld.isPending}>
          <Undo2 className="mr-1 h-4 w-4" /> Reverse
        </Button>
      )}
    </div>
  );
}

export function ReconcileDocPanel({ view, compact, onEditSe }: { view: DocView; compact?: boolean; onEditSe?: (seId: number) => void }) {
  const [useFor, setUseFor] = useState<SePosition | null>(null);
  const rows: [string, keyof DocView][] = [
    ["Original value", "originalValue"],
    ["Total SE value", "totalSeValue"],
    ["Total invoiced SE value", "totalInvoicedSeValue"],
    ["Covered by its own SEs", "coveredByOwnSes"],
    ["Covered by other SEs' excess", "coveredByExcessReceived"],
    ["Outstanding coverage", "outstanding"],
    ["Excess generated", "excessGenerated"],
    ["Excess utilised", "excessUtilised"],
    ["Available excess", "availableExcess"],
  ];
  const showCur = CURS.filter((c) => rows.some(([, k]) => ((view[k] as any)?.[c] ?? 0) !== 0));
  const curs = showCur.length ? showCur : (["USD"] as Cur[]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={view.status} label={view.statusLabel} />
        {view.status === "COVERED_BY_EXCESS" && <span className="text-xs text-muted-foreground">Paid on arrival: no invoice expected.</span>}
        {view.notInvoiced > 0 && <span className="text-xs text-amber-700">{view.notInvoiced} SE(s) not invoiced yet: they don't count until invoiced.</span>}
        {view.excessRate ? <span className="text-xs text-muted-foreground">Agreed rate: ₦{recMoney(view.excessRate)} per $1 (location)</span> : null}
      </div>
      {(view.excessFlags ?? []).length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-amber-800 dark:text-amber-300">
          {view.excessFlags!.map((f, i) => <li key={i}>{f}</li>)}
          {view.excessMoves.some((m) => !m.reversedAt && (m.kind === "EXCESS" || m.kind === "OLD")) && (
            <li>
              <button type="button" className="font-medium underline underline-offset-2"
                onClick={() => document.getElementById("excess-moves")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                Go to the excess moves to reverse one
              </button>
            </li>
          )}
        </ul>
      )}

      <div className="overflow-x-auto rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead />
              {curs.map((c) => <TableHead key={c} className="text-right">{c}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([label, key]) => (
              <TableRow key={key}>
                <TableCell className="text-sm">{label}</TableCell>
                {curs.map((c) => <TableCell key={c} className="text-right font-mono text-sm">{recMoney((view[key] as any)[c])}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">SEs issued against {docLabel(view)} ({view.ses.length})</p>
        {view.ses.length === 0 && <p className="text-sm text-muted-foreground">No SE yet.</p>}
        {view.ses.map((s) => {
          const hasFree = s.excessAvailable.USD > 0 || s.excessAvailable.NGN > 0;
          return (
            <div key={s.id} className="space-y-1 rounded-xl border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/reconcile?se=${s.id}`} className="font-mono font-medium text-primary hover:underline">SE {s.seNumber}</Link>
                <div className="flex flex-wrap gap-2">
                  {onEditSe && <Button size="sm" variant="ghost" onClick={() => onEditSe(s.id)}>Edit</Button>}
                  {hasFree && (
                    <Button size="sm" variant="outline" onClick={() => setUseFor(s)}>Use excess</Button>
                  )}
                </div>
              </div>
              <div className="grid gap-x-4 gap-y-0.5 text-xs text-muted-foreground sm:grid-cols-2">
                <span>Received: {s.received ?? "—"}</span>
                <span>
                  Invoiced: {s.invoicedOn ?? "not yet"}
                  {s.invoices.length > 0 && <> (
                    {s.invoices.map((i, n) => (
                      <span key={`${i.documentType ?? "INVOICE"}:${i.id}`}>
                        {n > 0 && ", "}
                        <Link href={(i.documentType ?? "INVOICE") === "INVOICE" ? `/invoices/${i.id}` : `/location-invoices/${i.id}`} className="text-primary hover:underline">{i.invoiceNumber}</Link>
                      </span>
                    ))})</>}
                </span>
                <span>SE value: {moneyText(s.value)}</span>
                <span>Invoiced value: {moneyText(s.invoicedValue)}</span>
                <span>Covers {docLabel(view)}: {moneyText(s.allocated)}</span>
                <span>Excess: {moneyText(s.excess, "none")}</span>
                {(s.excessUsed.USD > 0 || s.excessUsed.NGN > 0) && <span>Excess used: {moneyText(s.excessUsed)}</span>}
                {(s.excess.USD > 0 || s.excess.NGN > 0) && <span className="text-foreground">Available: {moneyText(s.excessAvailable, "none")}</span>}
              </div>
              {(s.excessFlags ?? []).map((f, i) => <p key={i} className="text-xs text-amber-700 dark:text-amber-300">{f}</p>)}
            </div>
          );
        })}
      </div>

      {/* line by line: shown once any SE is invoiced, so a wrong line match can be fixed even with no excess */}
      {(view.excessGenerated.USD > 0 || view.excessGenerated.NGN > 0 || view.totalInvoicedSeValue.USD > 0 || view.totalInvoicedSeValue.NGN > 0) && (
        <ExcessBreakdown kind={view.kind} docId={view.id} />
      )}

      {(!compact || (view.excessFlags ?? []).length > 0) && view.excessMoves.length > 0 && (
        <div id="excess-moves" className="scroll-mt-24 space-y-2">
          <p className="text-sm font-medium">Excess moves</p>
          <p className="text-xs text-muted-foreground">Press Reverse on a move to undo it: the excess goes back to where it came from.</p>
          {view.excessMoves.map((m) => <MoveLine key={m.id} m={m} here={{ kind: view.kind, id: view.id }} />)}
        </div>
      )}
      {!compact && view.oldManualCovers.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary>Older hand-made covers ({view.oldManualCovers.length}), replaced by the automatic reconciliation</summary>
          <div className="mt-2 space-y-1">
            {view.oldManualCovers.map((m) => <MoveLine key={m.id} m={m} here={{ kind: view.kind, id: view.id }} />)}
          </div>
        </details>
      )}

      {useFor && <UseExcessDialog se={useFor} kind={view.kind} open={!!useFor} onClose={() => setUseFor(null)} />}
    </div>
  );
}
