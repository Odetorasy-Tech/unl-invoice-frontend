// Needs attention: every document waiting too long at one step, with the next thing to do.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, Clock, Loader2, Settings2 } from "lucide-react";
import { apiErrorMessage, customFetch, useListClients } from "@/api-client";
import { errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { CountUp } from "@/lib/motion";

type Row = {
  kind: string; id: number; number: string; clientId: number | null; clientName: string; since: string; days: number;
  description: string; amount: number | null; currency: string | null; link: string; action: string | null;
};
type Step = { key: string; label: string; days: number; count: number; rows: Row[] };
type Stuck = { asAt: string; steps: Step[] };

const SINCE: Record<string, string> = {
  wcc_no_se: "days since the WCC was made",
  se_not_invoiced: "days since the SE date",
  invoice_not_sent: "days since the invoice date",
  rejected: "days since it was rejected",
  sent_not_in_sap: "days since it was sent",
  overdue: "days past the due date",
};

function actionFor(r: Row): { label: string; href: string } {
  switch (r.action) {
    case "add_se": return { label: "Add SE", href: r.link };
    case "create_invoice": return { label: "Link or invoice", href: r.link };
    case "mark_sent": return { label: "Record sent date", href: r.link };
    case "resubmit": return { label: "Resubmit", href: r.link };
    case "send_to_sap": return { label: "Send to SAP", href: "/postings" };
    case "receive_payment": return { label: "Receive payment", href: `/receive-payment${r.clientId ? `?clientId=${r.clientId}` : ""}` };
    default: return { label: "Open", href: r.link };
  }
}

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function DaysDialog({ steps, open, onOpenChange }: { steps: Step[]; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [days, setDays] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const value = (s: Step) => days[s.key] ?? String(s.days);
  const save = async () => {
    setSaving(true);
    try {
      const body = Object.fromEntries(steps.map((s) => [s.key, Number(value(s))]));
      const res = await customFetch<Stuck>("/api/reports/stuck", { method: "PUT", body: JSON.stringify({ days: body }) });
      qc.setQueriesData({ queryKey: ["stuck"] }, res);
      void qc.invalidateQueries({ queryKey: ["stuck"] });
      onOpenChange(false);
    } catch (err) {
      errorDialog({ title: "Not saved", message: apiErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setDays({}); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>When is a document stuck?</DialogTitle>
          <DialogDescription>A document shows here once it has waited this many days at a step. This is the same for everyone.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {steps.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-3">
              <Label htmlFor={`d-${s.key}`} className="text-sm">{s.label}</Label>
              <div className="flex items-center gap-2">
                <Input id={`d-${s.key}`} type="number" inputMode="numeric" min={0} max={365} className="w-20"
                  value={value(s)} onChange={(e) => setDays((d) => ({ ...d, [s.key]: e.target.value }))} />
                <span className="w-10 text-xs text-muted-foreground">days</span>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function StuckPage() {
  const [clientId, setClientId] = useState("all");
  const [openDays, setOpenDays] = useState(false);
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];
  const { data, isLoading, isError } = useQuery({
    queryKey: ["stuck", clientId],
    queryFn: () => customFetch<Stuck>(`/api/reports/stuck${clientId !== "all" ? `?clientId=${clientId}` : ""}`),
  });
  const total = data?.steps.reduce((a, s) => a + s.count, 0) ?? 0;
  const [only, setOnly] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-heading font-semibold">Needs <span className="font-accent text-primary">attention</span></h1>
          <p className="text-sm text-muted-foreground">Documents waiting too long at one step, oldest first, with what to do next.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Select value={clientId} onValueChange={setClientId}>
            <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clients</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.code} — {c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => setOpenDays(true)} disabled={!data}>
            <Settings2 className="mr-2 h-4 w-4" /> Change days
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : isError || !data ? (
        <p className="text-sm text-destructive">Could not load. Refresh the page.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {data.steps.map((s) => (
              <button key={s.key} type="button" data-spotlight onClick={() => setOnly(only === s.key ? null : s.key)}
                className={`press rounded-2xl border p-3 text-left ${only === s.key ? "border-primary bg-primary/5" : "bg-card hover:bg-muted/40"}`}>
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className={`text-2xl font-semibold tabular-nums ${s.count ? "" : "text-muted-foreground"}`}>
                  <CountUp fromZero value={s.count} format={(n) => String(Math.round(n))} />
                </p>
                <p className="text-[11px] text-muted-foreground">{s.days}+ days</p>
              </button>
            ))}
          </div>

          {total === 0 ? (
            <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Nothing is stuck. Every document is moving.</CardContent></Card>
          ) : (
            data.steps.filter((s) => s.count && (!only || only === s.key)).map((s) => (
              <section key={s.key} className="space-y-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  {s.label} <Badge variant="secondary">{s.count}</Badge>
                </h2>
                <div className="divide-y rounded-2xl border bg-card">
                  {s.rows.map((r) => {
                    const a = actionFor(r);
                    return (
                      <div key={`${r.kind}-${r.id}`} className="flex flex-wrap items-center gap-3 p-3">
                        <div className="min-w-0 flex-1">
                          <Link href={r.link} className="font-medium hover:underline">{r.number}</Link>
                          <p className="truncate text-xs text-muted-foreground">
                            {r.clientName}{r.description ? ` · ${r.description}` : ""}
                          </p>
                        </div>
                        {r.amount != null && r.currency && (
                          <span className="text-sm tabular-nums text-muted-foreground">{r.currency} {money(r.amount)}</span>
                        )}
                        <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300" title={SINCE[s.key]}>
                          <Clock className="h-3.5 w-3.5" /> {r.days} {SINCE[s.key]}
                        </span>
                        <Button size="sm" variant="outline" asChild>
                          <Link href={a.href}>{a.label} <ArrowRight className="ml-1.5 h-3.5 w-3.5" /></Link>
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
          <DaysDialog steps={data.steps} open={openDays} onOpenChange={setOpenDays} />
        </>
      )}
    </div>
  );
}
