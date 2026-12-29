// Reconciliation of WCCs and Pro Forma Invoices (PFIs) with their SEs.
// Pick WCC or PFI, then a document: its SEs (counted by their invoiced value), coverage, excess,
// where excess went. Or look up an SE: what it was issued against and what happened to its excess.
import { ExcelLink } from "@/components/excel-link";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Search } from "lucide-react";
import {
  moneyText,
  useListClients,
  useReconcileDoc,
  useReconcileOverview,
  useSeSearch,
  useSeStory,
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
  const [kind, setKind] = useState<DocKind>(params.get("kind") === "PFI" ? "PFI" : "WCC");
  const [clientId, setClientId] = useState("all");
  const [status, setStatus] = useState("ALL");
  const [q, setQ] = useState("");
  const [docId, setDocId] = useState<number | null>(Number(params.get("id")) || null);
  const [seQ, setSeQ] = useState("");
  const [seId, setSeId] = useState<number | null>(Number(params.get("se")) || null);
  const { data, isLoading } = useReconcileOverview(kind, clientId === "all" ? undefined : Number(clientId));
  const { data: seHits } = useSeSearch(seQ);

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
        <h1 className="text-heading font-semibold">Reconcile <span className="font-accent text-primary">SEs</span></h1>
        <p className="text-sm text-muted-foreground">
          SEs count against the WCC or PFI they were issued against once they are invoiced. Excess can be used on another
          document of the same kind: WCC excess on WCCs, PFI excess on PFIs.
        </p>
      </div>
        <ExcelLink path={`/api/reconcile?kind=${kind}`} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={kind} onValueChange={(v) => { setKind(v as DocKind); setDocId(null); }}>
          <TabsList>
            <TabsTrigger value="WCC">WCCs</TabsTrigger>
            <TabsTrigger value="PFI">Pro forma invoices</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="h-10 rounded-xl pl-9" placeholder="Find an SE by number" value={seQ} onChange={(e) => setSeQ(e.target.value)} />
          {!!seHits?.length && seQ.trim().length >= 2 && (
            <div className="absolute z-20 mt-1 w-full rounded-xl border bg-popover shadow">
              {seHits.map((h) => (
                <button key={h.id} type="button" className="block w-full px-3 py-2 text-left font-mono text-sm hover:bg-muted"
                  onClick={() => { setSeId(h.id); setSeQ(""); }}>
                  {h.seNumber}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {seId && (
        <div className="space-y-2">
          <SeStoryCard seId={seId} />
          <DocumentFlowCard kind="SE" id={seId} />
          <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setSeId(null)}>Close SE</button>
        </div>
      )}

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

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="space-y-3">
          <Select value={clientId} onValueChange={(v) => { setClientId(v); setDocId(null); }}>
            <SelectTrigger className="h-10 rounded-xl"><SelectValue placeholder="All clients" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clients</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_FILTERS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select>
          <Input className="h-10 rounded-xl" placeholder={`${kind} number or description`} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-[65vh] divide-y overflow-y-auto rounded-2xl border bg-card">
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
          </div>
        </div>
        <div>
          {docId ? <DocDetail kind={kind} id={docId} /> : (
            <Card className="rounded-2xl"><CardContent className="p-8 text-center text-muted-foreground">Pick a {kind === "WCC" ? "WCC" : "pro forma invoice"} on the left.</CardContent></Card>
          )}
        </div>
      </div>
    </div>
  );
}
