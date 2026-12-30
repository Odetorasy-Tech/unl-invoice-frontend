// Reconciliation of WCCs and Pro Forma Invoices (PFIs) with their SEs.
// Three ways in: a WCC, a PFI, or an SE. A document shows its SEs (counted by their invoiced
// value), coverage, excess and where it went. An SE shows what it was issued against (or lets
// you link it right there), what it covered and what happened to its excess.
import { ExcelLink } from "@/components/excel-link";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import {
  moneyText,
  useListClients,
  useReconcileDoc,
  useReconcileOverview,
  useSeStory,
  useServiceEntries,
  type DocKind,
} from "@/api-client";
import { docLabel } from "@/lib/wcc-label";
import { DocumentFlowCard } from "@/components/document-flow";
import { ReconcileDocPanel, StatusBadge, docHref } from "@/components/reconcile-doc";
import { SeWccActions } from "@/components/se-wcc-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";

const STATUS_FILTERS = [
  ["ALL", "All statuses"],
  ["RAISED_SENT", "Raised and sent"],
  ["PARTIAL_SE", "Partial SE"],
  ["FULLY_COVERED", "Fully covered"],
  ["EXCESS", "Excess"],
  ["COVERED_BY_EXCESS", "Covered by excess"],
] as const;

function SeStoryCard({ seId }: { seId: number }) {
  const { data, isLoading } = useSeStory(seId);
  if (isLoading || !data) return <Skeleton className="h-48 w-full rounded-2xl" />;
  const p = data.position;
  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-2">
        <CardTitle className="font-mono">SE {data.seNumber}</CardTitle>
        <CardDescription>{data.poNumber ? `PO ${data.poNumber}` : ""}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!data.issuedAgainst ? (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:bg-amber-500/15 dark:border-amber-500/30">
            <p>This SE is not linked to the WCC or PFI it was issued against.</p>
            <SeWccActions seId={data.id} seNumber={data.seNumber} />
          </div>
        ) : (
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Issued against{" "}
              <Link href={docHref(data.issuedAgainst.kind, data.issuedAgainst.id)} className="text-primary hover:underline">
                {docLabel(data.issuedAgainst)}
              </Link>{" "}
              (value {moneyText(data.issuedAgainst.originalValue)}) <StatusBadge status={data.issuedAgainst.status} label={data.issuedAgainst.statusLabel} />
            </li>
            <li>Covered its own {data.issuedAgainst.kind}: {moneyText(p?.allocated, "nothing yet (not invoiced)")}</li>
            <li>Excess generated: {moneyText(p?.excess, "none")}</li>
            <li>
              Excess used:{" "}
              {data.excessUses.filter((u) => !u.reversedAt).length === 0
                ? "nowhere yet"
                : data.excessUses.filter((u) => !u.reversedAt).map((u) => (
                    <span key={u.id} className="mr-2">
                      {u.seCurrency} {u.seAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })} on{" "}
                      <Link href={docHref(u.target.kind, u.target.id)} className="text-primary hover:underline">{docLabel(u.target)}</Link>
                    </span>
                  ))}
            </li>
            <li>Excess still available: {moneyText(p?.excessAvailable, "none")}</li>
          </ol>
        )}
        {data.history.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">History ({data.history.length})</summary>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
              {data.history.map((h, i) => (
                <li key={i}>{new Date(h.at).toLocaleString()} · {h.detail || h.action}</li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

function DocDetail({ kind, id }: { kind: DocKind; id: number }) {
  const { data, isLoading } = useReconcileDoc(kind, id);
  if (isLoading || !data) return <Skeleton className="h-80 w-full rounded-2xl" />;
  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-2">
        <CardTitle>
          <Link href={docHref(kind, id)} className="hover:underline">{docLabel(data)}</Link>
        </CardTitle>
        <CardDescription>{[data.title, data.raised && `raised ${data.raised}`].filter(Boolean).join(" · ")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ReconcileDocPanel view={data} />
      </CardContent>
    </Card>
  );
}

export default function ReconcilePage() {
  const params = new URLSearchParams(window.location.search);
  const { data: clientsData } = useListClients();
  const clients = useMemo(() => (Array.isArray(clientsData) ? clientsData : []), [clientsData]);
  type View = DocKind | "SE";
  const [kind, setKind] = useState<View>(params.get("se") ? "SE" : params.get("kind") === "PFI" ? "PFI" : "WCC");
  const [seFilter, setSeFilter] = useState<"all" | "no_wcc" | "no_invoice">("all");
  const [clientId, setClientId] = useState("all");
  const [status, setStatus] = useState("ALL");
  const [q, setQ] = useState("");
  const [docId, setDocId] = useState<number | null>(Number(params.get("id")) || null);
  const [seId, setSeId] = useState<number | null>(Number(params.get("se")) || null);
  const docKind: DocKind = kind === "PFI" ? "PFI" : "WCC";
  const { data, isLoading } = useReconcileOverview(docKind, clientId === "all" ? undefined : Number(clientId));
  const { data: ses, isLoading: sesLoading } = useServiceEntries({
    q: kind === "SE" ? q.trim() || undefined : undefined,
    clientId: clientId === "all" ? undefined : Number(clientId),
    filter: seFilter === "all" ? undefined : seFilter,
  });

  const rows = useMemo(() => {
    const t = q.trim().toUpperCase();
    return (data?.docs ?? []).filter(
      (d) => (status === "ALL" || d.status === status) && (!t || d.number.toUpperCase().includes(t) || (d.title || "").toUpperCase().includes(t)),
    );
  }, [data, q, status]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-heading font-semibold">Reconcile <span className="font-accent text-primary">SEs and WCCs</span></h1>
        <p className="text-sm text-muted-foreground">
          SEs count against the WCC or PFI they were issued against once they are invoiced. Excess can be used on another
          document of the same kind: WCC excess on WCCs, PFI excess on PFIs.
        </p>
      </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/reports?tab=excess">Excess report</Link>
          </Button>
          <ExcelLink path={kind === "SE" ? "/api/service-entries" : `/api/reconcile?kind=${kind}`} />
        </div>
      </div>

      <Tabs value={kind} onValueChange={(v) => { setKind(v as View); setDocId(null); setSeId(null); setQ(""); }}>
        <TabsList>
          <TabsTrigger value="WCC">WCCs</TabsTrigger>
          <TabsTrigger value="PFI">Pro forma invoices</TabsTrigger>
          <TabsTrigger value="SE">SEs</TabsTrigger>
        </TabsList>
      </Tabs>

      {kind !== "SE" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="rounded-2xl"><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Outstanding coverage</p>
            <p className="text-lg font-semibold font-mono">{data ? moneyText(data.outstanding, "0.00") : "—"}</p>
          </CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">{kind === "WCC" ? "WCCs" : "PFIs"} not fully covered</p>
            <p className="text-lg font-semibold">{data?.outstanding.docs ?? "—"}</p>
          </CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Excess available to use</p>
            <p className="text-lg font-semibold font-mono">{data ? moneyText(data.availableExcess, "0.00") : "—"}</p>
          </CardContent></Card>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {([
            ["all", "All SEs", ses?.length],
            ["no_wcc", "Not linked to a WCC or PFI", undefined],
            ["no_invoice", "Not invoiced yet", undefined],
          ] as const).map(([v, label, n]) => (
            <button key={v} type="button" onClick={() => { setSeFilter(v); setSeId(null); }}
              className={`press rounded-2xl border p-4 text-left ${seFilter === v ? "border-primary bg-primary/5" : "bg-card hover:bg-muted/40"}`}>
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-lg font-semibold">{seFilter === v ? (ses?.length ?? "—") : n ?? "Show"}</p>
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="space-y-3">
          <Select value={clientId} onValueChange={(v) => { setClientId(v); setDocId(null); setSeId(null); }}>
            <SelectTrigger className="h-10 rounded-xl"><SelectValue placeholder="All clients" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clients</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {kind !== "SE" && (
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>{STATUS_FILTERS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <Input className="h-10 rounded-xl" placeholder={kind === "SE" ? "SE number, PO or WCC" : `${kind} number or description`}
            value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-[65vh] divide-y overflow-y-auto rounded-2xl border bg-card">
            {kind === "SE" ? (
              <>
                {sesLoading && <div className="p-4"><Skeleton className="h-40 w-full" /></div>}
                {!sesLoading && (ses ?? []).length === 0 && <p className="p-4 text-sm text-muted-foreground">No SEs here.</p>}
                {(ses ?? []).map((se) => {
                  const linked = se.wccNumber || (se as { pfiId?: number | null }).pfiId;
                  return (
                    <button key={se.id} type="button" onClick={() => setSeId(se.id)}
                      className={`w-full px-4 py-3 text-left hover:bg-muted/50 ${seId === se.id ? "bg-muted" : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium">{se.seNumber}</span>
                        {!linked ? <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400">Not linked</Badge>
                          : se.invoices.length === 0 ? <Badge variant="outline">Not invoiced</Badge>
                          : <Badge variant="outline" className="border-accent-2/40 text-accent-2">Invoiced</Badge>}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {[se.clientName, se.wccNumber ? `WCC ${se.wccNumber}` : linked ? "Pro forma" : null, se.poNumber && `PO ${se.poNumber}`].filter(Boolean).join(" · ")}
                      </div>
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                {isLoading && <div className="p-4"><Skeleton className="h-40 w-full" /></div>}
                {!isLoading && rows.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nothing here.</p>}
                {rows.map((d) => (
                  <button key={d.id} type="button" onClick={() => setDocId(d.id)}
                    className={`w-full px-4 py-3 text-left hover:bg-muted/50 ${docId === d.id ? "bg-muted" : ""}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{docLabel(d)}</span>
                      <StatusBadge status={d.status} label={d.statusLabel} />
                    </div>
                    {d.kind === "PFI" && <div className="truncate text-xs text-muted-foreground">{d.title}</div>}
                    <div className="text-xs font-mono">
                      {d.outstanding.USD || d.outstanding.NGN ? `needs ${moneyText(d.outstanding)}` : `value ${moneyText(d.originalValue)}`}
                      {(d.availableExcess.USD > 0 || d.availableExcess.NGN > 0) && ` · excess ${moneyText(d.availableExcess)}`}
                    </div>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
        <div>
          {kind === "SE" ? (
            seId ? (
              <div className="space-y-3">
                <SeStoryCard seId={seId} />
                <DocumentFlowCard kind="SE" id={seId} />
              </div>
            ) : (
              <Card className="rounded-2xl"><CardContent className="p-8 text-center text-muted-foreground">Pick an SE on the left. An SE that is not linked can be linked to its WCC or pro forma right here.</CardContent></Card>
            )
          ) : docId ? <DocDetail kind={docKind} id={docId} /> : (
            <Card className="rounded-2xl"><CardContent className="p-8 text-center text-muted-foreground">Pick a {kind === "WCC" ? "WCC" : "pro forma invoice"} on the left.</CardContent></Card>
          )}
        </div>
      </div>
    </div>
  );
}
