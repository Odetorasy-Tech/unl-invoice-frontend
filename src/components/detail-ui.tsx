// Shared building blocks for every detail page, in the debit note style:
// header (back, number, badges, client, actions), amount hero, field grid, plain cards.
import type { ReactNode } from "react";
import { Link } from "wouter";
import { format, isValid, parse, parseISO, differenceInDays } from "date-fns";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** ISO dates and free text like "5 March 2026" both shown as "5 Mar 2026". */
export function prettyDate(value?: string | null): string {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    const iso = parseISO(value);
    if (isValid(iso)) return format(iso, "d MMM yyyy");
  }
  const parsed = parse(value, "d MMMM yyyy", new Date());
  return isValid(parsed) ? format(parsed, "d MMM yyyy") : value;
}

/** Whole days from `from` to `to` (today when empty); null when `from` is not a date. */
export function daysBetween(from?: string | null, to?: string | null): number | null {
  if (!from) return null;
  const a = parseISO(from);
  const b = to ? parseISO(to) : new Date();
  if (!isValid(a) || !isValid(b)) return null;
  return differenceInDays(b, a);
}

const TONES = {
  green: "border-transparent bg-green-500/15 text-green-700 dark:text-green-400",
  amber: "border-transparent bg-amber-500/15 text-amber-700 dark:text-amber-400",
  blue: "border-transparent bg-blue-500/15 text-blue-700 dark:text-blue-400",
  violet: "border-transparent bg-violet-500/15 text-violet-700 dark:text-violet-400",
  red: "border-transparent bg-red-500/15 text-red-700 dark:text-red-400",
  gray: "border-transparent bg-muted text-muted-foreground",
} as const;
export type Tone = keyof typeof TONES;

export function ToneBadge({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return <Badge className={cn(TONES[tone], "hover:bg-inherit", className)}>{children}</Badge>;
}

export function DetailHeader({
  backHref,
  backLabel,
  title,
  badges,
  subtitle,
  actions,
}: {
  backHref: string;
  backLabel: string;
  title: ReactNode;
  badges?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        {/* expanding button: the arrow shows where it goes ("Back to invoices") on hover or focus */}
        <Button asChild variant="outline" className="expand-btn mt-0.5 h-9 shrink-0 gap-0 px-2.5 print:hidden">
          <Link href={backHref} aria-label={backLabel}>
            <ArrowLeft className="h-4 w-4" />
            <span className="expand-label text-sm" aria-hidden>{backLabel}</span>
          </Link>
        </Button>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="tabular break-all text-title font-semibold sm:text-heading">{title}</h1>
            {badges}
          </div>
          {subtitle && <div className="mt-1 text-sm text-muted-foreground">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="print:hidden grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:justify-end [&>*]:min-w-0 max-sm:[&>*]:h-auto max-sm:[&>*]:min-h-11 max-sm:[&>*]:whitespace-normal">{actions}</div>}
    </div>
  );
}

/** Previous / next record of the same client. */
export function PrevNext({ prevHref, nextHref }: { prevHref?: string | null; nextHref?: string | null }) {
  const btn = "text-muted-foreground";
  return (
    <div className="-mt-3 flex items-center gap-1">
      {prevHref ? (
        <Button asChild variant="ghost" size="sm" className={btn}><Link href={prevHref}><ChevronLeft className="mr-1 h-3.5 w-3.5" />Prev</Link></Button>
      ) : (
        <Button variant="ghost" size="sm" disabled className={btn}><ChevronLeft className="mr-1 h-3.5 w-3.5" />Prev</Button>
      )}
      {nextHref ? (
        <Button asChild variant="ghost" size="sm" className={btn}><Link href={nextHref}>Next<ChevronRight className="ml-1 h-3.5 w-3.5" /></Link></Button>
      ) : (
        <Button variant="ghost" size="sm" disabled className={btn}>Next<ChevronRight className="ml-1 h-3.5 w-3.5" /></Button>
      )}
    </div>
  );
}

export function DetailCard({
  title,
  icon,
  description,
  action,
  children,
  className,
  contentClassName,
}: {
  title: ReactNode;
  icon?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 border-b">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            {icon}
            {title}
          </CardTitle>
          {description && <CardDescription className="mt-1 text-xs">{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent className={cn("pt-5", contentClassName)}>{children}</CardContent>
    </Card>
  );
}

export function AmountHero({
  label,
  amount,
  currency,
  words,
  children,
}: {
  label: string;
  /** already formatted, with symbol */
  amount: ReactNode;
  currency?: string | null;
  words?: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-xl bg-primary/5 p-4 sm:p-5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-3xl font-bold tracking-tight sm:text-4xl">
        {amount}
        {currency && <span className="ml-2 text-sm font-medium text-muted-foreground">{currency}</span>}
      </p>
      {words && <p className="mt-2 text-xs text-muted-foreground">{words}</p>}
      {children}
    </div>
  );
}

export function FieldGrid({ children, cols = 3 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = cols === 4 ? "sm:grid-cols-3 lg:grid-cols-4" : cols === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3";
  return <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-5", c)}>{children}</dl>;
}

export function Field({
  label,
  children,
  hint,
  mono,
  wide,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 break-words text-sm font-medium", mono && "font-mono")}>{children ?? "—"}</dd>
      {hint && <dd className="text-xs font-normal text-muted-foreground">{hint}</dd>}
    </div>
  );
}

export function TextBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{children}</div>
    </div>
  );
}

/** Label/value rows for totals. */
export function TotalsRows({ rows }: { rows: { label: ReactNode; value: ReactNode; strong?: boolean; rule?: boolean }[] }) {
  return (
    <div className="ml-auto w-full space-y-2 text-sm sm:w-80">
      {rows.map((r, i) => (
        <div
          key={i}
          className={cn(
            "flex justify-between gap-4",
            r.rule && "border-t pt-2",
            r.strong && "border-t border-primary/20 pt-3 text-base font-bold",
          )}
        >
          <span className={r.strong ? "" : "text-muted-foreground"}>{r.label}</span>
          <span className="font-medium tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Two-column page body: main (2/3) and a sticky side (1/3). */
export function DetailBody({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="grid-12 gap-6">
      <div className="space-y-6 lg:col-span-8">{main}</div>
      <div className="space-y-6 lg:col-span-4">{side}</div>
    </div>
  );
}

export const deleteBtnClass = "gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive";

/** "12 days overdue" / "due today" / "due in 3 days". */
export function dueHint(due?: string | null): string | undefined {
  if (!due) return undefined;
  const d = daysBetween(new Date().toISOString().slice(0, 10), due.slice(0, 10));
  if (d == null) return undefined;
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} overdue`;
  if (d === 0) return "due today";
  return `due in ${d} day${d === 1 ? "" : "s"}`;
}
