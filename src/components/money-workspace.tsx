// The payments workspace (audit M13): the five money pages share one menu entry and these tabs,
// so receiving, advices, SAP postings, tracking and reconciling read as one place.
import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Activity, ArrowRightLeft, Banknote, FileBarChart, Landmark, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const MONEY_TABS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/receive-payment", label: "Receive payment", icon: Wallet },
  { href: "/payment-advices", label: "Payment advices", icon: Banknote },
  { href: "/payments/report", label: "Payment report", icon: FileBarChart },
  { href: "/postings", label: "SAP postings", icon: Landmark },
  { href: "/tracking", label: "Tracking", icon: Activity },
  { href: "/reconcile", label: "Reconcile SE & WCC", icon: ArrowRightLeft },
];

export function MoneyWorkspace({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return (
    <div className="space-y-5">
      <nav aria-label="Payments" className="-mx-1 overflow-x-auto px-1 print:hidden">
        <ul className="flex w-max gap-1 rounded-full border border-card-border bg-card p-1">
          {MONEY_TABS.map((t) => {
            const on = location === t.href || location.startsWith(`${t.href}/`);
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
