// Dashboard: what is owed, what is late, what came in, and what needs someone today.
// All figures come from one API call (/api/dashboard), added up in the database.
// Layout: the 12-column grid (index.css .grid-12). Orange = actions and "you are here";
// the second accent (teal) = money coming in.
import { CountUp } from "@/lib/motion";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { format, parseISO } from "date-fns";
import { ArrowRight, ChevronRight, Plus, Search, Wallet } from "lucide-react";
import { customFetch } from "@/api-client";
import { HexField } from "@/components/hex-field";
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

/** One key figure. `lead` is the figure the page is about (larger); `tone` colours the value. */
function Kpi({ label, value, note, lead, tone, className, count }: {
  label: string; value: string; note: string; lead?: boolean; tone?: "warn" | "in"; className?: string;
  /** the figure as a number, so it rolls up instead of appearing */
  count?: { value: number; format: (n: number) => string };
}) {
  return (
    <div
      data-spotlight
      className={cn(
        "flex flex-col justify-between rounded-[1.25rem] border p-5",
        tone === "in" ? "border-accent-2/25 bg-accent-2-soft" : "border-card-border bg-card",
        lead && "md:p-6",
        className,
      )}
    >
      <p className={cn("text-label", tone === "in" ? "text-accent-2" : "text-muted-foreground")}>{label}</p>
      <p
        className={cn(
          "tabular mt-3 font-semibold",
          lead ? "text-display" : "text-figure",
          tone === "warn" && "text-red-600 dark:text-red-400",
          tone === "in" && "text-accent-2",
        )}
      >
        {count ? <CountUp fromZero value={count.value} format={count.format} /> : value}
      </p>
      <p className="mt-1.5 text-label text-muted-foreground">{note}</p>
    </div>
  );
}

function AttentionRow({ href, title, hint, count, urgent }: { href: string; title: string; hint: string; count: number | null; urgent?: boolean }) {
  const none = !count;
  return (
    <Link
      href={href}
      className={cn(
        "nudge-on-hover press flex items-center justify-between gap-3 rounded-2xl p-3.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        urgent && !none && "bg-red-50 dark:bg-red-500/10",
        none && "opacity-70",
      )}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-body font-medium">{title}</span>
        <span className="text-label text-muted-foreground">{hint}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <span
          className={cn(
            "hexagon flex h-[30px] w-[34px] items-center justify-center text-label font-semibold tabular",
            urgent && !none ? "bg-red-600 text-white dark:bg-red-400 dark:text-red-950" : "bg-muted text-foreground",
          )}
          aria-label={`${count ?? "unknown"} items`}
        >
          {count ?? "–"}
        </span>
        <ChevronRight className="nudge h-4 w-4 text-muted-foreground" aria-hidden />
      </span>
    </Link>
  );
}

function Chart({ months, currency }: { months: DashboardData["months"]; currency: string }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.invoiced[currency] ?? 0, m.collected[currency] ?? 0]));
  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* key = currency: switching currency replays the bars growing from the baseline */}
      <div key={currency} className="grow-up grid min-h-[240px] flex-1 grid-cols-6 items-end gap-3" role="img"
        aria-label={`Invoiced and collected per month in ${currency}: ` + months.map((m) => `${format(parseISO(m.month + "-01"), "MMM")} invoiced ${money(currency, m.invoiced[currency] ?? 0, true)}, collected ${money(currency, m.collected[currency] ?? 0, true)}`).join("; ")}>
        {months.map((m, i) => {
          const last = i === months.length - 1;
          const inv = ((m.invoiced[currency] ?? 0) / max) * 100;
          const col = ((m.collected[currency] ?? 0) / max) * 100;
          return (
            <div key={m.month} className="flex h-full flex-col items-center gap-2">
              <div className="flex min-h-0 w-full flex-1 items-end justify-center gap-1.5" title={`${money(currency, m.invoiced[currency] ?? 0)} invoiced · ${money(currency, m.collected[currency] ?? 0)} collected`}>
                <div className="w-[18px] rounded-full bg-[#C9B596] dark:bg-[#6B5A44]" style={{ height: `${Math.max(inv, 2)}%` }} />
                <div className={cn("w-[18px] rounded-full", last ? "bg-accent-2" : "bg-accent-2/45")} style={{ height: `${Math.max(col, 2)}%` }} />
              </div>
              <span className={cn("text-caption", last ? "font-semibold" : "text-muted-foreground")}>{format(parseISO(m.month + "-01"), "MMM")}</span>
            </div>
          );
        })}
      </div>
      <div className="flex gap-4 text-label text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#C9B596] dark:bg-[#6B5A44]" />Invoiced</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-accent-2" />Collected</span>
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
    <div className="grid-12">
      {/* Hero: the one authored moment. The hexagon field drifts behind the title and fades as the page scrolls. */}
      <header className="scroll-hero relative isolate overflow-hidden rounded-[1.5rem] border border-card-border bg-card">
        <div aria-hidden className="absolute inset-y-0 right-0 -z-10 w-full bg-[radial-gradient(ellipse_at_85%_30%,hsl(var(--brand)/0.18),transparent_60%)] md:w-2/3">
          <HexField />
        </div>
        <div className="flex flex-wrap items-end justify-between gap-6 p-5 sm:p-6 md:p-8">
          <div className="max-w-[34rem]">
            <p className="text-label text-muted-foreground">
              {format(today, "EEEE, d MMMM yyyy")}{user?.firstName ? ` · Welcome back, ${user.firstName}` : ""}
            </p>
            <h1 className="mt-2 text-heading font-semibold md:text-display">
              Receivables <span className="font-accent text-primary">at a glance</span>
            </h1>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link href="/invoices" className="press flex h-11 w-full items-center sm:w-auto sm:min-w-[220px] gap-2 rounded-full border border-card-border bg-background/70 px-4 text-body text-muted-foreground backdrop-blur hover:text-foreground">
              <Search className="h-4 w-4" /> Search invoices, WCCs, SEs
            </Link>
            <Link href="/receive-payment" className="press flex h-11 items-center gap-2 rounded-full border border-accent-2/40 bg-background/70 px-5 text-body font-medium text-accent-2 backdrop-blur hover:bg-accent-2-soft">
              <Wallet className="h-4 w-4" /> Receive payment
            </Link>
          </div>
        </div>
      </header>

      {isError && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-body text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          The dashboard could not load. Refresh the page; if it keeps happening, the server may be updating.
        </p>
      )}

      {/* Key figures: what is owed leads; overdue warns; collected is money in */}
      <section aria-label="Key figures" className="stagger grid-12">
        {isLoading ? (
          ["lg:col-span-5", "lg:col-span-3", "lg:col-span-2", "lg:col-span-2"].map((span, i) => <Skeleton key={i} className={cn("h-[148px] rounded-[1.25rem] sm:col-span-6", span)} />)
        ) : (
          <>
            <Kpi lead className="sm:col-span-6 lg:col-span-5" label="Outstanding, NGN" value={money("NGN", o.NGN?.amount ?? 0)} count={{ value: o.NGN?.amount ?? 0, format: (n) => money("NGN", n) }} note={`${o.NGN?.count ?? 0} documents not yet paid`} />
            <Kpi className="sm:col-span-6 lg:col-span-3" label="Outstanding, USD" value={money("USD", o.USD?.amount ?? 0)} count={{ value: o.USD?.amount ?? 0, format: (n) => money("USD", n) }} note={`${o.USD?.count ?? 0} documents`} />
            <Kpi className="sm:col-span-6 lg:col-span-2" label="Overdue" value={String(lateCount)} count={{ value: lateCount, format: (n) => String(Math.round(n)) }} tone={lateCount > 0 ? "warn" : undefined}
              note={lateCount ? `${money("NGN", late.NGN?.amount ?? 0, true)} + ${money("USD", late.USD?.amount ?? 0, true)}` : "Nothing past due"} />
            <Kpi className="sm:col-span-6 lg:col-span-2" tone="in" label="Collected this month" value={money("NGN", got.NGN?.amount ?? 0, true)} count={{ value: got.NGN?.amount ?? 0, format: (n) => money("NGN", n, true) }}
              note={`${(got.NGN?.count ?? 0) + (got.USD?.count ?? 0)} receipts${got.USD?.amount ? ` · + ${money("USD", got.USD.amount, true)}` : ""}`} />
          </>
        )}
      </section>

      <section aria-labelledby="attention" className="flex flex-col gap-1 rounded-[1.25rem] border border-card-border bg-card p-5 lg:col-span-5">
        <h2 id="attention" className="mb-2 text-title font-semibold">
          Needs <span className="font-accent text-[1.375rem]">your attention</span>
        </h2>
        {isLoading || !a ? (
          [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 rounded-2xl" />)
        ) : (
          <div className="stagger flex flex-col gap-1">
            <AttentionRow urgent href="/postings" title="Check SAP" hint="SAP gave no clear answer. Look before resending." count={a.checkSap} />
            <AttentionRow urgent href="/invoices?f.status=REJECTED" title="Rejected, to resubmit" hint="Can't be posted until resubmitted" count={a.rejected} />
            <AttentionRow href="/tracking" title="Ready to send" hint="Posted to SAP, not yet emailed to the client" count={a.readyToSend} />
            <AttentionRow href="/reports" title="WCCs ready to invoice" hint="Service entry or signed WCC received" count={a.wccsReadyToInvoice} />
            <AttentionRow href="/approvals" title="Approvals waiting"
              hint={a.approvalsForMe ? `${a.approvalsForMe} sent to you` : "Client emails waiting for approval"} count={a.approvalsWaiting} />
          </div>
        )}
      </section>

      <section aria-labelledby="trend" className="flex flex-col gap-4 rounded-[1.25rem] border border-card-border bg-card p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="trend" className="text-title font-semibold">
            Invoiced vs <span className="font-accent text-[1.375rem] text-accent-2">collected</span>
          </h2>
          <div role="tablist" aria-label="Currency" className="flex rounded-full bg-muted p-1">
            {["NGN", "USD"].map((c) => (
              <button key={c} role="tab" aria-selected={currency === c} onClick={() => setCurrency(c)}
                className={cn("press h-8 rounded-full px-3 text-caption font-semibold", currency === c ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground")}>
                {c}
              </button>
            ))}
          </div>
        </div>
        {isLoading || !data ? <Skeleton className="h-[260px] rounded-2xl" /> : <Chart months={data.months} currency={currency} />}
      </section>

      <section aria-labelledby="flow" className="rounded-[1.25rem] border border-card-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="flow" className="text-title font-semibold">Latest documents</h2>
          <Link href="/invoices" className="nudge-on-hover flex items-center gap-1 text-body font-medium text-primary hover:underline">
            All invoices <ArrowRight className="nudge h-4 w-4" />
          </Link>
        </div>
        {/* phones: one line per document */}
        <ul className="stagger-fast divide-y divide-border md:hidden">
          {(data?.recent ?? []).map((r) => (
            <li key={`${r.kind}-${r.id}`}>
              <Link href={r.kind === "INVOICE" ? `/invoices/${r.id}` : `/location-invoices/${r.id}`} className="press flex flex-col gap-1 py-3 active:bg-muted/60">
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate font-medium">{r.number}</span>
                  <span className="tabular shrink-0 font-semibold">{money(r.currency, r.total)}</span>
                </span>
                <span className="flex items-center justify-between gap-3 text-label">
                  <span className="min-w-0 truncate text-muted-foreground">{r.client}{r.ref ? ` · ${r.ref}` : ""}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-caption font-medium", STAGE_STYLE[r.stage].className)}>{STAGE_STYLE[r.stage].label}</span>
                </span>
              </Link>
            </li>
          ))}
          {!isLoading && data && data.recent.length === 0 && (
            <li className="py-8 text-center text-muted-foreground">No invoices yet. Create the first one with the Create button.</li>
          )}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[640px] text-body">
            <thead>
              <tr className="text-left text-caption uppercase tracking-wider text-muted-foreground">
                <th className="px-2 py-2.5 font-medium">Invoice</th>
                <th className="px-2 py-2.5 font-medium">Client</th>
                <th className="px-2 py-2.5 font-medium">SE / PO / site</th>
                <th className="px-2 py-2.5 font-medium">Stage</th>
                <th className="px-2 py-2.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="stagger-fast">
              {(data?.recent ?? []).map((r) => (
                <tr key={`${r.kind}-${r.id}`} className="border-t border-border hover:bg-muted/40">
                  <td className="px-2 py-3 font-medium">
                    <Link href={r.kind === "INVOICE" ? `/invoices/${r.id}` : `/location-invoices/${r.id}`} className="hover:text-primary hover:underline">
                      {r.number}
                    </Link>
                  </td>
                  <td className="px-2 py-3">{r.client}</td>
                  <td className="px-2 py-3 text-muted-foreground">{r.ref || "–"}</td>
                  <td className="px-2 py-3">
                    <span className={cn("rounded-full px-2.5 py-1 text-caption font-medium", STAGE_STYLE[r.stage].className)}>{STAGE_STYLE[r.stage].label}</span>
                  </td>
                  <td className="px-2 py-3 text-right">{money(r.currency, r.total)}</td>
                </tr>
              ))}
              {!isLoading && data && data.recent.length === 0 && (
                <tr><td colSpan={5} className="px-2 py-8 text-center text-muted-foreground">No invoices yet. Create the first one with the Create button.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
