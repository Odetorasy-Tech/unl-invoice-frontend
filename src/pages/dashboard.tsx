// Dashboard: what is owed, what is late, what came in, and what needs someone today.
// All figures come from one API call (/api/dashboard), added up in the database.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { format, parseISO } from "date-fns";
import { ArrowRight, Plus, Search, Wallet } from "lucide-react";
import { customFetch } from "@/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { STAGE_STYLE, type Stage } from "@/lib/stages";

type Money = Record<string, { amount: number; count: number }>;
type DashboardData = {
  today: string;
  outstanding: Money;
  overdue: Money;
  collectedThisMonth: Money;
  attention: {
    checkSap: number;
    readyToSend: number;
    rejected: number;
    wccsReadyToInvoice: number | null;
    approvalsWaiting: number;
    approvalsForMe: number;
  };
  months: { month: string; invoiced: Record<string, number>; collected: Record<string, number> }[];
  recent: {
    kind: "INVOICE" | "LOCATION_INVOICE";
    id: number;
    number: string;
    client: string;
    ref: string;
    currency: string;
    total: number;
    stage: Stage;
  }[];
};

const SYMBOL: Record<string, string> = { NGN: "₦", USD: "$" };

function money(cur: string, amount: number, compact = false) {
  const sym = SYMBOL[cur] ?? `${cur} `;
  if (compact && Math.abs(amount) >= 1_000_000) return `${sym}${(amount / 1_000_000).toFixed(1)}m`;
  return `${sym}${amount.toLocaleString("en-NG", { maximumFractionDigits: compact ? 0 : 2, minimumFractionDigits: compact ? 0 : 2 })}`;
}


function useDashboard() {
  return useQuery({ queryKey: ["dashboard"], queryFn: () => customFetch<DashboardData>("/api/dashboard") });
}

function Kpi({ label, value, note, highlight, warn }: { label: string; value: string; note: string; highlight?: boolean; warn?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-[1.25rem] border p-5",
        highlight ? "border-transparent bg-brand text-brand-foreground" : "border-card-border bg-card",
      )}
    >
      <p className={cn("text-[13px]", highlight ? "text-brand-foreground/75" : "text-muted-foreground")}>{label}</p>
      <p className={cn("mt-2.5 text-[28px] font-semibold leading-tight tracking-tight", warn && "text-red-600 dark:text-red-400")}>{value}</p>
      <p className={cn("mt-1 text-[13px]", highlight ? "text-brand-foreground/75" : "text-muted-foreground")}>{note}</p>
    </div>
  );
}

function AttentionRow({ href, title, hint, count, urgent }: { href: string; title: string; hint: string; count: number | null; urgent?: boolean }) {
  const none = !count;
  return (
    <Link
      href={href}
      className={cn(
        "flex items-center justify-between gap-3 rounded-2xl p-3.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        urgent && !none && "bg-red-50 dark:bg-red-500/10",
      )}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-[13px] text-muted-foreground">{hint}</span>
      </span>
      <span
        className={cn(
          "hexagon flex h-[30px] w-[34px] shrink-0 items-center justify-center text-[13px] font-semibold",
          urgent && !none ? "bg-red-600 text-white dark:bg-red-400 dark:text-red-950" : "bg-muted text-foreground",
        )}
        aria-label={`${count ?? "unknown"} items`}
      >
        {count ?? "–"}
      </span>
    </Link>
  );
}

function Chart({ months, currency }: { months: DashboardData["months"]; currency: string }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.invoiced[currency] ?? 0, m.collected[currency] ?? 0]));
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="grid min-h-[240px] flex-1 grid-cols-6 items-end gap-3" role="img"
        aria-label={`Invoiced and collected per month in ${currency}: ` + months.map((m) => `${format(parseISO(m.month + "-01"), "MMM")} invoiced ${money(currency, m.invoiced[currency] ?? 0, true)}, collected ${money(currency, m.collected[currency] ?? 0, true)}`).join("; ")}>
        {months.map((m, i) => {
          const last = i === months.length - 1;
          const inv = ((m.invoiced[currency] ?? 0) / max) * 100;
          const col = ((m.collected[currency] ?? 0) / max) * 100;
          return (
            <div key={m.month} className="flex h-full flex-col items-center gap-2">
              <div className="flex min-h-0 w-full flex-1 items-end justify-center gap-1.5" title={`${money(currency, m.invoiced[currency] ?? 0)} invoiced · ${money(currency, m.collected[currency] ?? 0)} collected`}>
                <div className="w-[18px] rounded-full bg-[#C9B596] dark:bg-[#6B5A44]" style={{ height: `${Math.max(inv, 2)}%` }} />
                <div className={cn("w-[18px] rounded-full", last ? "bg-brand" : "bg-[#D99A52] dark:bg-[#A8641C]")} style={{ height: `${Math.max(col, 2)}%` }} />
              </div>
              <span className={cn("text-xs", last ? "font-semibold" : "text-muted-foreground")}>{format(parseISO(m.month + "-01"), "MMM")}</span>
            </div>
          );
        })}
      </div>
      <div className="flex gap-4 text-[13px] text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#C9B596] dark:bg-[#6B5A44]" />Invoiced</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#D99A52] dark:bg-[#A8641C]" />Collected</span>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { data, isLoading, isError } = useDashboard();
  const { user } = useAuth();
  const [currency, setCurrency] = useState("NGN");
  const today = data?.today ? parseISO(data.today) : new Date();

  const o = data?.outstanding ?? {};
  const late = data?.overdue ?? {};
  const got = data?.collectedThisMonth ?? {};
  const lateCount = (late.NGN?.count ?? 0) + (late.USD?.count ?? 0);
  const a = data?.attention;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted-foreground">
            {format(today, "EEEE, d MMMM yyyy")}{user?.firstName ? ` · Welcome back, ${user.firstName}` : ""}
          </p>
          <h1 className="mt-1 text-3xl font-semibold leading-tight tracking-tight md:text-[40px]">
            Receivables <span className="font-accent text-primary">at a glance</span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link href="/invoices" className="flex h-11 min-w-[220px] items-center gap-2 rounded-full border border-card-border bg-card px-4 text-sm text-muted-foreground hover:text-foreground">
            <Search className="h-4 w-4" /> Search invoices, WCCs, SEs
          </Link>
          <Link href="/receive-payment" className="flex h-11 items-center gap-2 rounded-full border border-input px-5 text-sm font-medium hover:bg-muted">
            <Wallet className="h-4 w-4" /> Receive payment
          </Link>
          <Link href="/invoices/new" className="flex h-11 items-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-brand-foreground hover:opacity-90">
            <Plus className="h-4 w-4" /> New invoice
          </Link>
        </div>
      </header>

      {isError && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          The dashboard could not load. Refresh the page; if it keeps happening, the server may be updating.
        </p>
      )}

      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[132px] rounded-[1.25rem]" />)
        ) : (
          <>
            <Kpi label="Outstanding, NGN" value={money("NGN", o.NGN?.amount ?? 0)} note={`${o.NGN?.count ?? 0} documents`} />
            <Kpi label="Outstanding, USD" value={money("USD", o.USD?.amount ?? 0)} note={`${o.USD?.count ?? 0} documents`} />
            <Kpi label="Overdue" value={String(lateCount)} warn={lateCount > 0}
              note={lateCount ? `${money("NGN", late.NGN?.amount ?? 0, true)} + ${money("USD", late.USD?.amount ?? 0, true)} past due date` : "Nothing past its due date"} />
            <Kpi highlight label="Collected this month" value={money("NGN", got.NGN?.amount ?? 0)}
              note={`${(got.NGN?.count ?? 0) + (got.USD?.count ?? 0)} receipts${got.USD?.amount ? ` · plus ${money("USD", got.USD.amount)}` : ""}`} />
          </>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="attention" className="flex flex-col gap-1 rounded-[1.25rem] border border-card-border bg-card p-5">
          <h2 id="attention" className="mb-2 text-lg font-semibold">
            Needs <span className="font-accent text-[22px]">your attention</span>
          </h2>
          {isLoading || !a ? (
            [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 rounded-2xl" />)
          ) : (
            <>
              <AttentionRow urgent href="/postings" title="Check SAP" hint="SAP gave no clear answer. Look before resending." count={a.checkSap} />
              <AttentionRow href="/tracking" title="Ready to send" hint="Posted to SAP, not yet emailed to the client" count={a.readyToSend} />
              <AttentionRow urgent href="/tracking" title="Rejected, to resubmit" hint="Can't be posted until resubmitted" count={a.rejected} />
              <AttentionRow href="/reports" title="WCCs ready to invoice" hint="Service entry or signed WCC received" count={a.wccsReadyToInvoice} />
              <AttentionRow href="/approvals" title="Approvals waiting"
                hint={a.approvalsForMe ? `${a.approvalsForMe} sent to you` : "Client emails waiting for approval"} count={a.approvalsWaiting} />
            </>
          )}
        </section>

        <section aria-labelledby="trend" className="flex flex-col gap-4 rounded-[1.25rem] border border-card-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="trend" className="text-lg font-semibold">
              Invoiced vs <span className="font-accent text-[22px]">collected</span>
            </h2>
            <div role="tablist" aria-label="Currency" className="flex rounded-full bg-muted p-1">
              {["NGN", "USD"].map((c) => (
                <button key={c} role="tab" aria-selected={currency === c} onClick={() => setCurrency(c)}
                  className={cn("h-8 rounded-full px-3 text-xs font-semibold", currency === c ? "bg-brand text-brand-foreground" : "text-muted-foreground")}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          {isLoading || !data ? <Skeleton className="h-[260px] rounded-2xl" /> : <Chart months={data.months} currency={currency} />}
        </section>
      </div>

      <section aria-labelledby="flow" className="rounded-[1.25rem] border border-card-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="flow" className="text-lg font-semibold">Latest documents</h2>
          <Link href="/invoices" className="flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            All invoices <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-2 py-2.5 font-medium">Invoice</th>
                <th className="px-2 py-2.5 font-medium">Client</th>
                <th className="px-2 py-2.5 font-medium">SE / PO / site</th>
                <th className="px-2 py-2.5 font-medium">Stage</th>
                <th className="px-2 py-2.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {(data?.recent ?? []).map((r) => (
                <tr key={`${r.kind}-${r.id}`} className="border-t border-border">
                  <td className="px-2 py-3 font-medium">
                    <Link href={r.kind === "INVOICE" ? `/invoices/${r.id}` : `/location-invoices/${r.id}`} className="hover:text-primary hover:underline">
                      {r.number}
                    </Link>
                  </td>
                  <td className="px-2 py-3">{r.client}</td>
                  <td className="px-2 py-3 text-muted-foreground">{r.ref || "–"}</td>
                  <td className="px-2 py-3">
                    <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", STAGE_STYLE[r.stage].className)}>{STAGE_STYLE[r.stage].label}</span>
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">{money(r.currency, r.total)}</td>
                </tr>
              ))}
              {!isLoading && data && data.recent.length === 0 && (
                <tr><td colSpan={5} className="px-2 py-8 text-center text-muted-foreground">No invoices yet. Create the first one with New invoice.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
