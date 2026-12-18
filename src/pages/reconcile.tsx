// Reconcile SEs and WCCs.
// Pick an SE, tick the WCCs it covers (its own WCC first; once that is fully covered, the excess can
// cover other WCCs of the same client), enter amounts, save. Every cover is kept as history and can be reversed.
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Loader2, Search, Undo2 } from "lucide-react";
import {
  COVER_STATUS_STYLE,
  apiErrorMessage,
  useCoverWccs,
  useListClients,
  useReconcileOverview,
  useReconcileSe,
  useReverseCoverage,
  type CoverInput,
  type Cur,
  type ReconcileSe,
  type WccBrief,
} from "@/api-client";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { SeWccActions } from "@/components/se-wcc-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";

const CURS: Cur[] = ["USD", "NGN"];
const money = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;


/** SE money in `from` turned into WCC money in `to`, at the WCC's rate (naira per dollar). */
function convert(amount: number, from: Cur, to: Cur, rate: number | null) {
  if (from === to) return r2(amount);
  if (!rate) return null;
  return r2(from === "USD" ? amount * rate : amount / rate);
}

type Pick = { on: boolean; seCurrency: Cur; wccCurrency: Cur; amount: string; note: string };

function defaultPick(se: ReconcileSe["se"], w: WccBrief): Pick {
  const wccCurrency = CURS.find((c) => w.balance[c].outstanding > 0) ?? "USD";
  const seCurrency = se.balance[wccCurrency].left > 0 ? wccCurrency : CURS.find((c) => se.balance[c].left > 0) ?? wccCurrency;
  // largest amount of SE money that fits what the WCC still needs
  const left = se.balance[seCurrency].left;
  const need = w.balance[wccCurrency].outstanding;
  const needInSe = convert(need, wccCurrency, seCurrency, w.fxRate);
  const amount = needInSe == null ? "" : String(r2(Math.min(left, needInSe)));
  return { on: false, seCurrency, wccCurrency, amount, note: "" };
}

function WccRow({ w, pick, onChange, disabled, own }: {
  w: WccBrief;
  pick: Pick;
  onChange: (p: Pick) => void;
  disabled?: string;
  own?: boolean;
}) {
  const amt = Number(pick.amount.replace(/,/g, "")) || 0;
  const covers = convert(amt, pick.seCurrency, pick.wccCurrency, w.fxRate);
  return (
    <TableRow className={disabled ? "opacity-60" : ""}>
      <TableCell className="w-8">
        <Checkbox checked={pick.on} disabled={!!disabled} onCheckedChange={(v) => onChange({ ...pick, on: !!v })} />
      </TableCell>
      <TableCell>
        <Link href={`/wcc/${w.id}`} className="font-mono font-medium text-primary hover:underline">
          {w.wccNumber || `WCC ${w.id}`}
        </Link>
        {own && <Badge variant="outline" className="ml-2">Its own WCC</Badge>}
        <div className="text-xs text-muted-foreground">{[w.poNumber && `PO ${w.poNumber}`, w.wellName].filter(Boolean).join(" · ")}</div>
        <Badge variant="outline" className={`mt-1 ${COVER_STATUS_STYLE[w.status] ?? ""}`}>{w.statusLabel}</Badge>
        {disabled && <div className="text-xs text-amber-700 mt-1">{disabled}</div>}
      </TableCell>
      <TableCell className="text-right font-mono text-sm whitespace-nowrap">
        {CURS.filter((c) => w.balance[c].needed > 0).map((c) => (
          <div key={c}>{c} {money(w.balance[c].outstanding)} <span className="text-muted-foreground">of {money(w.balance[c].needed)}</span></div>
        ))}
        {CURS.every((c) => w.balance[c].needed === 0) && <span className="text-muted-foreground">No value</span>}
      </TableCell>
      <TableCell className="min-w-[300px]">
        <div className="flex items-center gap-2">
          <Select value={pick.seCurrency} onValueChange={(v) => onChange({ ...pick, seCurrency: v as Cur })} disabled={!!disabled}>
            <SelectTrigger className="h-9 w-[84px]"><SelectValue /></SelectTrigger>
            <SelectContent>{CURS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
          <Input
            className="h-9 font-mono"
            inputMode="decimal"
            value={pick.amount}
            disabled={!!disabled}
            onChange={(e) => onChange({ ...pick, amount: e.target.value, on: true })}
            placeholder="Amount of SE"
          />
          <span className="text-xs text-muted-foreground whitespace-nowrap">covers</span>
          <Select value={pick.wccCurrency} onValueChange={(v) => onChange({ ...pick, wccCurrency: v as Cur })} disabled={!!disabled}>
            <SelectTrigger className="h-9 w-[84px]"><SelectValue /></SelectTrigger>
            <SelectContent>{CURS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="text-xs text-muted-foreground mt-1">
          {pick.seCurrency !== pick.wccCurrency
            ? w.fxRate
              ? `= ${pick.wccCurrency} ${money(covers)} at ${money(w.fxRate)} naira per dollar`
              : "No exchange rate on this WCC or its location, so one currency can't cover the other."
            : amt > 0 ? `= ${pick.wccCurrency} ${money(covers)}` : ""}
        </div>
      </TableCell>
    </TableRow>
  );
}

function SePanel({ seId }: { seId: number }) {
  const { data, isLoading } = useReconcileSe(seId);
  const save = useCoverWccs();
  const reverse = useReverseCoverage();
  const { toast } = useToast();
  const [picks, setPicks] = useState<Record<number, Pick>>({});

  useEffect(() => {
    if (!data) return;
    const next: Record<number, Pick> = {};
    for (const w of [data.ownWcc, ...data.otherWccs]) if (w) next[w.id] = defaultPick(data.se, w);
    setPicks(next);
  }, [data]);

  if (isLoading || !data) return <Skeleton className="h-80 w-full rounded-2xl" />;
  const { se } = data;

  const chosen = Object.entries(picks).filter(([, p]) => p.on);
  const totals = CURS.map((c) => ({
    c,
    used: chosen.filter(([, p]) => p.seCurrency === c).reduce((s, [, p]) => s + (Number(p.amount.replace(/,/g, "")) || 0), 0),
  }));

  const submit = async () => {
    if (!chosen.length) return errorDialog({ title: "Nothing ticked", message: "Tick at least one WCC this SE covers." });
    const covers: CoverInput[] = [];
    for (const [id, p] of chosen) {
      const amount = Number(p.amount.replace(/,/g, ""));
      if (!(amount > 0)) return errorDialog({ title: "Amount missing", message: "Enter an amount above zero for every ticked WCC." });
      covers.push({ seId: se.id, wccId: Number(id), seCurrency: p.seCurrency, wccCurrency: p.wccCurrency, amount, note: p.note });
    }
    for (const t of totals) {
      if (t.used > se.balance[t.c].left + 0.01) {
        return errorDialog({ title: "More than the SE has", message: `You ticked ${t.c} ${money(t.used)}, but SE ${se.seNumber} has only ${t.c} ${money(se.balance[t.c].left)} left.` });
      }
    }
    try {
      await save.mutateAsync(covers);
      toast({ title: `SE ${se.seNumber} reconciled` });
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    }
  };

  const undo = async (id: number, label: string) => {
    const ok = await confirmDialog({ title: "Reverse this cover?", description: `${label} will be undone. It stays in the history as reversed.`, confirmText: "Reverse" });
    if (!ok) return;
    try {
      await reverse.mutateAsync({ id });
      toast({ title: "Cover reversed" });
    } catch (err) {
      errorDialog({ title: "Not reversed", message: apiErrorMessage(err) });
    }
  };

  const excessBlocked = !data.ownCovered
    ? `Covers with excess are allowed only after the SE's own WCC${data.ownWcc ? ` (${data.ownWcc.wccNumber})` : ""} is fully covered.`
    : undefined;

  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="font-mono">SE {se.seNumber}</CardTitle>
        <CardDescription>
          {CURS.filter((c) => se.balance[c].amount > 0).map((c) => (
            <span key={c} className="mr-4">
              {c} {money(se.balance[c].amount)} · used {money(se.balance[c].used)} · <b>left {money(se.balance[c].left)}</b>
            </span>
          ))}
          {CURS.every((c) => se.balance[c].amount === 0) && "This SE has no amount yet. Add its amount, or create its invoices first."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!se.wccId ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm space-y-3">
            <p>This SE is not linked to its WCC. Link it to the right WCC, or create the WCC from this SE.</p>
            <SeWccActions seId={se.id} seNumber={se.seNumber} />
          </div>
        ) : (
          <>
            <div className="bg-card border rounded-2xl overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead />
                    <TableHead>WCC</TableHead>
                    <TableHead className="text-right">Still to cover</TableHead>
                    <TableHead>Use from this SE</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.ownWcc && picks[data.ownWcc.id] && (
                    <WccRow
                      own
                      w={data.ownWcc}
                      pick={picks[data.ownWcc.id]}
                      onChange={(p) => setPicks((s) => ({ ...s, [data.ownWcc!.id]: p }))}
                      disabled={data.ownCovered ? "Already fully covered." : undefined}
                    />
                  )}
                  {data.otherWccs.map((w) =>
                    picks[w.id] ? (
                      <WccRow key={w.id} w={w} pick={picks[w.id]} onChange={(p) => setPicks((s) => ({ ...s, [w.id]: p }))} disabled={excessBlocked} />
                    ) : null,
                  )}
                  {data.otherWccs.length === 0 && (
                    <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground py-4">No other WCC of this client needs cover.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">
              A WCC covered only by another SE's excess is treated as paid on arrival: no invoice is expected for it.
            </p>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm text-muted-foreground">
                {totals.filter((t) => t.used > 0).map((t) => `${t.c} ${money(t.used)} ticked`).join(" · ") || "Tick the WCCs this SE covers."}
              </div>
              <Button onClick={submit} disabled={save.isPending || !chosen.length}>
                {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save reconciliation
              </Button>
            </div>
          </>
        )}

        <div className="space-y-2">
          <p className="font-medium text-sm">History</p>
          {data.coverages.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>}
          {data.coverages.map((c) => {
            const label = `${c.seCurrency} ${money(c.seAmount)} to ${c.wccNumber || `WCC ${c.wccId}`}`;
            return (
              <div key={c.id} className={`flex items-center justify-between gap-2 text-sm border rounded-xl px-3 py-2 ${c.reversedAt ? "opacity-60 line-through" : ""}`}>
                <span>
                  <Badge variant="outline" className="mr-2">{c.kind === "DIRECT" ? "Own WCC" : "Excess"}</Badge>
                  {c.seCurrency} {money(c.seAmount)} covered{" "}
                  <Link href={`/wcc/${c.wccId}`} className="text-primary hover:underline">{c.wccNumber || `WCC ${c.wccId}`}</Link>
                  {c.seCurrency !== c.wccCurrency && ` (${c.wccCurrency} ${money(c.wccAmount)} at ${money(c.fxRate)})`}
                  <span className="text-muted-foreground"> · {new Date(c.createdAt).toLocaleDateString()}</span>
                  {c.note && <span className="text-muted-foreground"> · {c.note}</span>}
                  {c.reversedAt && <span className="text-muted-foreground"> · reversed {new Date(c.reversedAt).toLocaleDateString()}</span>}
                </span>
                {!c.reversedAt && (
                  <Button size="sm" variant="ghost" onClick={() => undo(c.id, label)} disabled={reverse.isPending}>
                    <Undo2 className="mr-1 h-4 w-4" /> Reverse
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

export default function ReconcilePage() {
  const { data: clientsData } = useListClients();
  const clients = useMemo(() => (Array.isArray(clientsData) ? clientsData : []), [clientsData]);
  const [clientId, setClientId] = useState<string>("all");
  const [q, setQ] = useState("");
  const [onlyLeft, setOnlyLeft] = useState(true);
  const [seId, setSeId] = useState<number | null>(() => {
    const v = Number(new URLSearchParams(window.location.search).get("se"));
    return v > 0 ? v : null;
  });
  const { data, isLoading } = useReconcileOverview(clientId === "all" ? undefined : Number(clientId));

  const rows = useMemo(() => {
    const t = q.trim().toUpperCase();
    return (data?.ses ?? []).filter(
      (s) => (!onlyLeft || s.hasLeft || !s.wccId) && (!t || s.seNumber.toUpperCase().includes(t) || s.wccNumber.toUpperCase().includes(t) || (s.poNumber || "").toUpperCase().includes(t)),
    );
  }, [data, q, onlyLeft]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Reconcile SEs and WCCs</h1>
        <p className="text-sm text-muted-foreground">Pick an SE, tick the WCCs it covers, and save.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="rounded-2xl"><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">Outstanding WCC value (USD)</p>
          <p className="text-xl font-semibold font-mono">{money(data?.outstanding.USD)}</p>
        </CardContent></Card>
        <Card className="rounded-2xl"><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">Outstanding WCC value (NGN)</p>
          <p className="text-xl font-semibold font-mono">{money(data?.outstanding.NGN)}</p>
        </CardContent></Card>
        <Card className="rounded-2xl"><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">WCCs not fully covered</p>
          <p className="text-xl font-semibold">{data?.outstanding.wccs ?? "—"}</p>
        </CardContent></Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="space-y-3">
          <Select value={clientId} onValueChange={(v) => { setClientId(v); setSeId(null); }}>
            <SelectTrigger className="h-10 rounded-xl"><SelectValue placeholder="All clients" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clients</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9 h-10 rounded-xl" placeholder="SE, WCC or PO" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={onlyLeft} onCheckedChange={(v) => setOnlyLeft(!!v)} /> Only SEs with money left or no WCC
          </label>
          <div className="border rounded-2xl divide-y max-h-[65vh] overflow-y-auto bg-card">
            {isLoading && <div className="p-4"><Skeleton className="h-40 w-full" /></div>}
            {!isLoading && rows.length === 0 && <p className="p-4 text-sm text-muted-foreground">No SE to reconcile.</p>}
            {rows.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSeId(s.id)}
                className={`w-full text-left px-4 py-3 hover:bg-muted/50 ${seId === s.id ? "bg-muted" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-medium">{s.seNumber}</span>
                  <span className="text-xs text-muted-foreground">{s.clientCode}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {s.wccId ? `WCC ${s.wccNumber}` : <span className="text-amber-700">No WCC yet</span>}
                </div>
                <div className="text-xs font-mono">
                  {CURS.filter((c) => s.balance[c].amount > 0).map((c) => `${c} ${money(s.balance[c].left)} left`).join(" · ")}
                </div>
              </button>
            ))}
          </div>
        </div>
        <div>
          {seId ? <SePanel seId={seId} /> : (
            <Card className="rounded-2xl"><CardContent className="p-8 text-center text-muted-foreground">Pick an SE on the left.</CardContent></Card>
          )}
        </div>
      </div>
    </div>
  );
}
