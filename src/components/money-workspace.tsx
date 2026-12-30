// Workspaces: pages that belong together share one menu entry and a row of tabs, so each job
// has one obvious home.
//   Payments:  receive money, payment advices, what is still unpaid, the payment report.
//   Invoices:  all invoices, tracking (sent / rejected dates), SAP postings.
//   WCC & SE:  WCCs, service entries, reconciling SEs against their WCC or pro forma.
import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  Activity, ArrowRightLeft, Banknote, ClipboardCheck, FileBarChart, FileText, Hourglass, Landmark, Link2, Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Tab = { href: string; label: string; icon: LucideIcon };

export const MONEY_TABS: Tab[] = [
  { href: "/receive-payment", label: "Receive payment", icon: Wallet },
  { href: "/payment-advices", label: "Payment advices", icon: Banknote },
  { href: "/payments/unpaid", label: "Unpaid", icon: Hourglass },
  { href: "/payments/report", label: "Payment report", icon: FileBarChart },
];

export const INVOICE_TABS: Tab[] = [
  { href: "/invoices", label: "All invoices", icon: FileText },
  { href: "/tracking", label: "Tracking", icon: Activity },
  { href: "/postings", label: "SAP postings", icon: Landmark },
];

export const WCC_TABS: Tab[] = [
  { href: "/wcc", label: "WCCs", icon: ClipboardCheck },
  { href: "/service-entries", label: "Service entries", icon: Link2 },
  { href: "/reconcile", label: "Reconcile", icon: ArrowRightLeft },
];

function Workspace({ tabs, label, children }: { tabs: Tab[]; label: string; children: ReactNode }) {
  const [location] = useLocation();
  // the longest matching tab wins, so /payments/report is not also "/payments"
  const active = [...tabs].sort((a, b) => b.href.length - a.href.length)
    .find((t) => location === t.href || location.startsWith(`${t.href}/`))?.href;
  return (
    <div className="space-y-5">
      <nav aria-label={label} className="-mx-1 overflow-x-auto px-1 print:hidden">
        <ul className="flex w-max gap-1 rounded-full border border-card-border bg-card p-1">
          {tabs.map((t) => {
            const on = active === t.href;
            const Icon = t.icon;
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "press flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-label font-medium",
                    on ? "bg-brand font-semibold text-brand-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                  {t.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {children}
    </div>
  );
}

export const MoneyWorkspace = ({ children }: { children: ReactNode }) => <Workspace tabs={MONEY_TABS} label="Payments">{children}</Workspace>;
export const InvoiceWorkspace = ({ children }: { children: ReactNode }) => <Workspace tabs={INVOICE_TABS} label="Invoices">{children}</Workspace>;
export const WccWorkspace = ({ children }: { children: ReactNode }) => <Workspace tabs={WCC_TABS} label="WCCs and service entries">{children}</Workspace>;
