import {
  useGetInvoiceSummary,
  useListClients,
  useListInvoices,
  useListLocationInvoices,
  type Invoice,
  type LocationInvoice,
} from "@/api-client";
import { Link } from "wouter";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Clock3,
  DollarSign,
  FileCheck2,
  FileText,
  Layers3,
  MapPin,
  Plus,
  Receipt,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { format, parseISO, startOfMonth, subMonths } from "date-fns";
import { useMemo } from "react";

type InvoiceKind = "STANDARD" | "LOCATION";

type FeedItem = {
  id: number;
  kind: InvoiceKind;
  invoiceNumber: string;
  clientId: number;
  clientCode?: string;
  clientName?: string;
  period: string;
  currency: string;
  total: number;
  createdAt: string;
  href: string;
};

const money = (value: number, currency: "NGN" | "USD") =>
  `${currency === "NGN" ? "₦" : "$"}${Number(value || 0).toLocaleString(
    undefined,
    { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  )}`;

const compactMoney = (value: number, currency: "NGN" | "USD") => {
  const n = Number(value || 0);
  const symbol = currency === "NGN" ? "₦" : "$";
  if (n >= 1_000_000_000) return `${symbol}${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${symbol}${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${symbol}${(n / 1_000).toFixed(1)}K`;
  return `${symbol}${n.toLocaleString()}`;
};

function SectionHeader({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ElementType;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 mb-5">
      <div className="flex items-center gap-3">
        <div className="h-9 w-9 rounded-xl bg-muted flex items-center justify-center">
          <Icon className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && (
            <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
          )}
        </div>
      </div>
      {action}
    </div>
  );
}

function StatCard({
  title,
  value,
  note,
  icon: Icon,
  featured = false,
}: {
  title: string;
  value: string | number;
  note?: string;
  icon: React.ElementType;
  featured?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-2xl border p-4 sm:p-5 min-h-[110px] sm:min-h-[145px] flex flex-col justify-between gap-3 ${
        featured
          ? "bg-primary text-primary-foreground border-primary"
          : "bg-card"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span
          className={`text-xs font-medium ${
            featured ? "text-primary-foreground/70" : "text-muted-foreground"
          }`}
        >
          {title}
        </span>
        <div
          className={`h-9 w-9 rounded-xl flex items-center justify-center ${
            featured ? "bg-primary-foreground/10" : "bg-muted"
          }`}
        >
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <div>
        <p className="text-xl sm:text-2xl xl:text-3xl font-bold tracking-tight truncate">
          {value}
        </p>
        {note && (
          <p
            className={`text-[11px] mt-1 ${
              featured ? "text-primary-foreground/60" : "text-muted-foreground"
            }`}
          >
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { data: invoicesResponse, isLoading: loadingInvoices } = useListInvoices();
  const { data: locationResponse, isLoading: loadingLocations } =
    useListLocationInvoices();
  const { data: summary, isLoading: loadingSummary } = useGetInvoiceSummary();
  const { data: clientsResponse } = useListClients();

  const invoices = Array.isArray(invoicesResponse) ? invoicesResponse : [];
  const locationInvoices = Array.isArray(locationResponse)
    ? locationResponse
    : [];
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];

  const clientById = useMemo(
    () => new Map(clients.map((client) => [client.id, client])),
    [clients],
  );

  const feed = useMemo<FeedItem[]>(() => {
    const standard: FeedItem[] = invoices.map((invoice: Invoice) => ({
      id: invoice.id,
      kind: "STANDARD",
      invoiceNumber: invoice.invoiceNumber,
      clientId: invoice.clientId,
      clientCode: clientById.get(invoice.clientId)?.code,
      period: invoice.period,
      currency: invoice.currency,
      total: Number(invoice.total || 0),
      createdAt: invoice.createdAt,
      href: `/invoices/${invoice.id}`,
    }));

    const location: FeedItem[] = locationInvoices.map(
      (invoice: LocationInvoice) => ({
        id: invoice.id,
        kind: "LOCATION",
        invoiceNumber: invoice.invoiceNumber,
        clientId: invoice.clientId,
        clientName: invoice.clientName,
        period: invoice.period,
        currency: invoice.currency,
        total: Number(invoice.total || 0),
        createdAt: invoice.createdAt,
        href: `/location-invoices/${invoice.id}`,
      }),
    );

    return [...standard, ...location].sort(
      (a, b) =>
        parseISO(b.createdAt).getTime() - parseISO(a.createdAt).getTime(),
    );
  }, [invoices, locationInvoices, clientById]);

  const stats = useMemo(() => {
    const total = feed.length;
    const paid = Number(summary?.totalPaid || 0);
    const unpaid = Number(summary?.totalUnpaid || 0);
    const paidUnpaid = paid + unpaid;

    return {
      total,
      standard: invoices.length,
      location: locationInvoices.length,
      paid,
      unpaid,
      posted: Number(summary?.totalPosted || 0),
      paidRate: paidUnpaid ? Math.round((paid / paidUnpaid) * 100) : 0,
      ngn: Number(summary?.totalAmountNGN || 0),
      usd: Number(summary?.totalAmountUSD || 0),
      po: Number(summary?.totalPO || 0),
      nonPo: Number(summary?.totalNonPO || 0),
    };
  }, [feed, invoices, locationInvoices, summary]);

  const months = useMemo(() => {
    const now = new Date();
    const result = Array.from({ length: 6 }, (_, i) => {
      const date = startOfMonth(subMonths(now, 5 - i));
      return { key: format(date, "yyyy-MM"), label: format(date, "MMM"), count: 0 };
    });

    const map = new Map(result.map((m) => [m.key, m]));
    feed.forEach((item) => {
      const month = map.get(format(parseISO(item.createdAt), "yyyy-MM"));
      if (month) month.count += 1;
    });

    return result;
  }, [feed]);

  const maxMonth = Math.max(...months.map((m) => m.count), 1);

  const topClients = useMemo(() => {
    const map = new Map<number, { name: string; code?: string; count: number; ngn: number }>();

    feed.forEach((item) => {
      const client = clientById.get(item.clientId);
      const existing = map.get(item.clientId);

      if (existing) {
        existing.count += 1;
        if (item.currency.toUpperCase() === "NGN") existing.ngn += item.total;
      } else {
        map.set(item.clientId, {
          name: item.clientName || client?.name || item.clientCode || "Unknown client",
          code: item.clientCode || client?.code,
          count: 1,
          ngn: item.currency.toUpperCase() === "NGN" ? item.total : 0,
        });
      }
    });

    return Array.from(map.values())
      .sort((a, b) => b.ngn - a.ngn || b.count - a.count)
      .slice(0, 5);
  }, [feed, clientById]);

  const loading = loadingInvoices || loadingLocations || loadingSummary;

  if (loading) {
    return (
      <div className="space-y-6 pb-8">
        <div className="flex justify-between">
          <div>
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-72 mt-2" />
          </div>
          <Skeleton className="h-10 w-36 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[145px] rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Skeleton className="h-[350px] xl:col-span-2 rounded-2xl" />
          <Skeleton className="h-[350px] rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">
              Financial overview
            </h1>
            <Badge variant="secondary" className="rounded-full text-[10px]">
              LIVE
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Your invoice portfolio at a glance.
          </p>
        </div>

        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={() => window.location.reload()}
          >
            <RefreshCw className="h-3.5 w-3.5 mr-2" />
            Refresh
          </Button>
          <Link href="/invoices/new">
            <Button size="sm" className="rounded-xl">
              <Plus className="h-3.5 w-3.5 mr-2" />
              Create invoice
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          title="Total invoice value · NGN"
          value={compactMoney(stats.ngn, "NGN")}
          note={money(stats.ngn, "NGN")}
          icon={Wallet}
          featured
        />
        <StatCard
          title="Total invoice value · USD"
          value={compactMoney(stats.usd, "USD")}
          note={money(stats.usd, "USD")}
          icon={DollarSign}
        />
        <StatCard
          title="Invoices issued"
          value={stats.total}
          note={`${stats.standard} standard · ${stats.location} location`}
          icon={Receipt}
        />
        <StatCard
          title="Paid invoices"
          value={stats.paid}
          note={`${stats.paidRate}% of paid / unpaid invoices`}
          icon={CheckCircle2}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 rounded-2xl border bg-card p-5">
          <SectionHeader
            icon={BarChart3}
            title="Invoice activity"
            description="Invoices created over the last six months"
          />

          <div className="h-[260px] flex items-end gap-3 sm:gap-5">
            {months.map((month) => (
              <div key={month.key} className="flex-1 h-full flex flex-col justify-end">
                <div className="flex flex-col items-center justify-end h-full">
                  <span className="text-[10px] font-medium text-muted-foreground mb-2">
                    {month.count}
                  </span>
                  <div
                    className="w-full max-w-[58px] rounded-t-xl bg-primary/15 relative"
                    style={{ height: `${Math.max(6, (month.count / maxMonth) * 100)}%` }}
                  >
                    <div
                      className="absolute bottom-0 left-0 right-0 rounded-t-xl bg-primary"
                      style={{ height: "36%" }}
                    />
                  </div>
                </div>
                <span className="text-[11px] text-muted-foreground text-center mt-2">
                  {month.label}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t mt-4 pt-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Six-month volume</p>
              <p className="text-lg font-semibold">
                {months.reduce((sum, month) => sum + month.count, 0)} invoices
              </p>
            </div>
            <span className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Activity className="h-3.5 w-3.5" />
              Based on creation date
            </span>
          </div>
        </div>

        <div className="rounded-2xl border bg-card p-5">
          <SectionHeader
            icon={Activity}
            title="Invoice status"
            description="Current status counts"
          />

          {[
            { label: "Paid", value: stats.paid, className: "bg-emerald-500" },
            { label: "Unpaid", value: stats.unpaid, className: "bg-destructive" },
            { label: "Posted", value: stats.posted, className: "bg-blue-500" },
          ].map((item) => (
            <div key={item.label} className="mb-5 last:mb-0">
              <div className="flex justify-between items-center mb-2">
                <span className="text-sm flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${item.className}`} />
                  {item.label}
                </span>
                <span className="text-sm font-semibold">{item.value}</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full rounded-full ${item.className}`}
                  style={{
                    width: `${stats.total ? Math.min(100, (item.value / stats.total) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          ))}

          <div className="border-t mt-6 pt-4">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Paid / unpaid ratio</span>
              <span className="font-semibold">{stats.paidRate}% paid</span>
            </div>
            <div className="h-2 rounded-full bg-muted mt-2 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${stats.paidRate}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border bg-card p-5">
          <SectionHeader
            icon={Layers3}
            title="Invoice composition"
            description="How invoice volume is distributed"
          />

          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-xl bg-muted/50 p-4">
              <FileText className="h-4 w-4" />
              <p className="text-xs text-muted-foreground mt-5">Standard</p>
              <p className="text-2xl font-bold mt-1">{stats.standard}</p>
            </div>
            <div className="rounded-xl bg-muted/50 p-4">
              <MapPin className="h-4 w-4" />
              <p className="text-xs text-muted-foreground mt-5">Location</p>
              <p className="text-2xl font-bold mt-1">{stats.location}</p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border p-4">
            <div className="flex justify-between mb-3">
              <span className="text-xs font-medium">PO vs Non-PO</span>
              <span className="text-[11px] text-muted-foreground">
                {stats.po + stats.nonPo} classified
              </span>
            </div>
            <div className="h-3 rounded-full bg-muted overflow-hidden flex">
              <div
                className="bg-primary"
                style={{
                  width: `${
                    stats.po + stats.nonPo
                      ? (stats.po / (stats.po + stats.nonPo)) * 100
                      : 0
                  }%`,
                }}
              />
              <div
                className="bg-muted-foreground/25"
                style={{
                  width: `${
                    stats.po + stats.nonPo
                      ? (stats.nonPo / (stats.po + stats.nonPo)) * 100
                      : 0
                  }%`,
                }}
              />
            </div>
            <div className="flex justify-between mt-3 text-xs">
              <span>PO <b>{stats.po}</b></span>
              <span>Non-PO <b>{stats.nonPo}</b></span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border bg-card p-5">
          <SectionHeader
            icon={FileCheck2}
            title="Top clients"
            description="Ranked by NGN invoice value"
            action={
              <Link href="/settings/clients">
                <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs">
                  Manage
                  <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </Link>
            }
          />

          {topClients.length === 0 ? (
            <div className="min-h-[190px] flex items-center justify-center text-sm text-muted-foreground">
              No client invoice activity yet.
            </div>
          ) : (
            <div>
              {topClients.map((client, index) => {
                const max = topClients[0]?.ngn || 1;
                return (
                  <div key={`${client.code}-${index}`} className="py-3 border-b last:border-0">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center text-xs font-semibold">
                        {index + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{client.name}</p>
                            {client.code && (
                              <p className="text-[10px] text-muted-foreground">{client.code}</p>
                            )}
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-semibold">{compactMoney(client.ngn, "NGN")}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {client.count} invoice{client.count === 1 ? "" : "s"}
                            </p>
                          </div>
                        </div>
                        <div className="h-1.5 rounded-full bg-muted mt-2 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.max(4, (client.ngn / max) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 rounded-2xl border bg-card p-5">
          <SectionHeader
            icon={Clock3}
            title="Recent invoice activity"
            description="Latest invoices created"
            action={
              <Link href="/invoices">
                <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs">
                  View all
                  <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </Link>
            }
          />

          <div className="divide-y">
            {feed.slice(0, 6).map((item) => (
              <Link key={`${item.kind}-${item.id}`} href={item.href}>
                <div className="py-3.5 px-2 -mx-2 rounded-xl hover:bg-muted/40 flex items-center gap-3">
                  <div className="h-9 w-9 rounded-xl bg-muted flex items-center justify-center">
                    {item.kind === "LOCATION" ? (
                      <MapPin className="h-4 w-4" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{item.invoiceNumber}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {item.clientName || item.clientCode || "Unknown client"} · {item.period}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">
                      {item.currency === "USD" ? "$" : "₦"}
                      {item.total.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {format(parseISO(item.createdAt), "dd MMM yyyy")}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </div>
              </Link>
            ))}

            {feed.length === 0 && (
              <div className="py-16 text-center text-sm text-muted-foreground">
                No invoices have been created yet.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border bg-card p-5">
          <SectionHeader
            icon={Wallet}
            title="Financial snapshot"
            description="Portfolio totals"
          />

          <div className="space-y-1">
            <div className="flex justify-between py-3 border-b">
              <span className="text-xs text-muted-foreground">NGN invoice value</span>
              <span className="text-sm font-semibold">{money(stats.ngn, "NGN")}</span>
            </div>
            <div className="flex justify-between py-3 border-b">
              <span className="text-xs text-muted-foreground">USD invoice value</span>
              <span className="text-sm font-semibold">{money(stats.usd, "USD")}</span>
            </div>
            <div className="flex justify-between py-3 border-b">
              <span className="text-xs text-muted-foreground">Paid invoices</span>
              <span className="text-sm font-semibold">{stats.paid}</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-xs text-muted-foreground">Unpaid invoices</span>
              <span className="text-sm font-semibold">{stats.unpaid}</span>
            </div>
          </div>

          <Link href="/invoices">
            <Button variant="outline" className="w-full rounded-xl mt-5">
              Open invoice register
              <ChevronRight className="h-4 w-4 ml-2" />
            </Button>
          </Link>

          <Link href="/settings/clients">
            <Button variant="ghost" className="w-full rounded-xl mt-2">
              Manage clients
              <ChevronRight className="h-4 w-4 ml-2" />
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
