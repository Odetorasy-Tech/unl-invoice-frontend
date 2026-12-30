// Parts of the one invoice form (pages/invoice-form.tsx): line items, totals, payment, files.
// Each part reads the form through react-hook-form's context, so the page only places them.
import { useRef, useState } from "react";
import { useFieldArray, useFormContext } from "react-hook-form";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { reducedMotion, useFlip } from "@/lib/motion";
import { Paperclip, Plus, Trash2, X } from "lucide-react";
import type { BankAccount } from "@/api-client";
import { UPLOAD_ACCEPT } from "@/lib/allowed-files";
import { currencySymbol, fmtMoney, toNum } from "@/lib/invoice-utils";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Cur = "NGN" | "USD";
export const EMPTY_LINE = { serialNo: 1, description: "", qty: 1, rate: 0, amount: 0 };

/** A titled block of the form, in the redesign card style. */
export function Section({ title, hint, children, className }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-[1.25rem] border border-card-border bg-card p-5 shadow-sm dark:shadow-none md:p-6", className)}>
      <div className="mb-4">
        <h2 className="text-title font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function LineItems() {
  const form = useFormContext();
  const { fields, append, remove, insert } = useFieldArray({ control: form.control, name: "lineItems" });
  const lines = form.watch("lineItems") || [];
  const { toast } = useToast();
  const body = useRef<HTMLTableSectionElement | null>(null);
  const [restored, setRestored] = useState<string | null>(null);
  useFlip(body, [fields.map((f) => f.id).join(",")]); // the other lines close the gap, and make room on undo

  // Animated undo: the line fades out, the rest close up; "Undo" puts it back in its old place.
  const removeLine = (index: number, rowId: string) => {
    const value = { ...(form.getValues(`lineItems.${index}`) ?? {}) };
    const done = () => {
      remove(index);
      toast({
        title: `Line ${index + 1} removed`,
        description: value.description ? String(value.description).slice(0, 60) : undefined,
        action: (
          <ToastAction altText="Undo removing the line" onClick={() => {
            insert(Math.min(index, form.getValues("lineItems").length), value);
            setRestored(String(index));
          }}>Undo</ToastAction>
        ),
      });
    };
    const el = body.current?.querySelector<HTMLElement>(`[data-flip-key="${rowId}"]`);
    if (el && !reducedMotion()) {
      el.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.97)" }], { duration: 160, easing: "ease-out" }).finished.then(done, done);
    } else done();
  };
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <table className="block w-full text-sm md:table">
        <thead className="hidden bg-muted/50 text-xs text-muted-foreground md:table-header-group">
          <tr>
            <th className="w-12 p-3 text-left font-medium">#</th>
            <th className="p-3 text-left font-medium">Description</th>
            <th className="w-24 p-3 text-right font-medium">Qty</th>
            <th className="w-36 p-3 text-right font-medium">Rate</th>
            <th className="w-36 p-3 text-right font-medium">Amount</th>
            <th className="w-12 p-3"><span className="sr-only">Remove</span></th>
          </tr>
        </thead>
        <tbody ref={body} className="block divide-y divide-border md:table-row-group">
          {fields.map((row, index) => (
            <tr key={row.id} data-flip-key={row.id} onAnimationEnd={() => setRestored(null)}
              className={cn("grid grid-cols-3 gap-2 p-3 md:table-row md:p-0", restored === String(index) && "undo-in")}>
              <td className="col-span-2 row-start-1 self-center text-sm text-muted-foreground md:table-cell md:p-3">
                <span className="md:hidden">Item </span>{index + 1}
              </td>
              <td className="col-span-3 md:table-cell md:p-2">
                <FormField control={form.control} name={`lineItems.${index}.description`} render={({ field }) => (
                  <FormItem className="space-y-0">
                    <FormControl><Input {...field} aria-label={`Line ${index + 1} description`} className="bg-transparent md:border-0" placeholder="Description" /></FormControl>
                  </FormItem>
                )} />
              </td>
              {(["qty", "rate"] as const).map((k) => (
                <td key={k} className="md:table-cell md:p-2">
                  <span className="mb-1 block text-[11px] text-muted-foreground md:hidden">{k === "qty" ? "Qty" : "Rate"}</span>
                  <FormField control={form.control} name={`lineItems.${index}.${k}`} render={({ field }) => (
                    <FormItem className="space-y-0">
                      <FormControl><Input type="number" inputMode="decimal" step="0.01" {...field} aria-label={`Line ${index + 1} ${k === "qty" ? "quantity" : "rate"}`} className="bg-transparent text-right tabular-nums md:border-0" /></FormControl>
                    </FormItem>
                  )} />
                </td>
              ))}
              <td className="rounded-lg bg-muted/30 px-2 py-1 text-right font-medium tabular-nums md:table-cell md:rounded-none md:bg-transparent md:p-3">
                <span className="mb-1 block text-left text-[11px] font-normal text-muted-foreground md:hidden">Amount</span>
                {fmtMoney(toNum(lines[index]?.qty) * toNum(lines[index]?.rate))}
              </td>
              <td className="col-start-3 row-start-1 justify-self-end md:table-cell md:p-2 md:text-center">
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${index + 1}`} className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => removeLine(index, row.id)} disabled={fields.length === 1}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-border bg-muted/20 p-3">
        <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => append({ ...EMPTY_LINE, serialNo: fields.length + 1 })}>
          <Plus className="h-4 w-4" /> Add line
        </Button>
      </div>
    </div>
  );
}

export type Totals = { subTotalA: number; serviceCharge: number; subTotalB: number; vat: number; total: number };

/** Sub total, service charge, VAT and total, with the VAT rate this invoice uses. */
export function TotalsBlock({ totals, currency, vatPct, markupLabel, hasMarkup, vatOnSubtotal }: {
  totals: Totals; currency: string; vatPct: number; markupLabel: string; hasMarkup: boolean; vatOnSubtotal: boolean;
}) {
  const sym = currencySymbol(currency);
  const row = (label: string, value: number, strong = false) => (
    <div className={cn("flex justify-between gap-3", strong && "font-medium")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{sym}{fmtMoney(value)}</span>
    </div>
  );
  return (
    <div className="space-y-2 text-sm">
      {row("Sub total A", totals.subTotalA)}
      {hasMarkup && (
        <>
          {row(markupLabel, totals.serviceCharge)}
          <div className="border-t border-border pt-2">{row("Sub total B", totals.subTotalB, true)}</div>
          {row(`${vatPct}% VAT on service charge`, totals.vat)}
        </>
      )}
      {!hasMarkup && vatOnSubtotal && row(`${vatPct}% VAT on sub total A`, totals.vat)}
      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
        <span className="font-semibold">Total</span>
        <span className="text-2xl font-semibold tabular-nums text-primary">{sym}{fmtMoney(totals.total)}</span>
      </div>
    </div>
  );
}

const bankLabel = (a: BankAccount, cur: string) =>
  `${a.bankName} · ${a.accountNumber}${!a.active ? " (inactive)" : a.currency !== cur ? ` (${a.currency})` : ""}`;

/** One bank account, or the total split across several. */
export function PaymentSection({ activeBanks, allBanks, total, defaultBankFor }: {
  activeBanks: BankAccount[];
  allBanks: BankAccount[];
  total: number;
  defaultBankFor: (c: Cur) => number | null | undefined;
}) {
  const form = useFormContext();
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "splits" });
  const mode = form.watch("paymentMode");
  const currency = form.watch("currency") as Cur;
  const splits = form.watch("splits") || [];
  const selectedId = Number(form.watch("bankAccountId")) || 0;
  // the account already on the invoice stays in the list even if inactive or in another currency
  const singleOptions = activeBanks.filter((a) => a.currency === currency);
  const selected = allBanks.find((a) => a.id === selectedId);
  if (selected && !singleOptions.some((a) => a.id === selected.id)) singleOptions.push(selected);
  const percentTotal = splits.reduce((s: number, x: { percent?: unknown }) => s + toNum(x?.percent), 0);

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Payment" className="inline-flex rounded-full bg-muted p-1">
        {(["single", "split"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => form.setValue("paymentMode", m, { shouldDirty: true })}
            className={cn("press h-9 rounded-full px-4 text-label font-medium", mode === m ? "bg-brand font-semibold text-brand-foreground" : "text-muted-foreground hover:text-foreground")}>
            {m === "single" ? "One account" : "Split across accounts"}
          </button>
        ))}
      </div>

      {mode === "single" ? (
        <FormField control={form.control} name="bankAccountId" render={({ field }) => (
          <FormItem>
            <FormLabel>Bank account</FormLabel>
            <Select onValueChange={(v) => field.onChange(Number(v))} value={field.value ? String(field.value) : ""}>
              <FormControl>
                <SelectTrigger><SelectValue placeholder={singleOptions.length ? `Choose a ${currency} account` : `No ${currency} account set up`} /></SelectTrigger>
              </FormControl>
              <SelectContent>{singleOptions.map((a) => <SelectItem key={a.id} value={String(a.id)}>{bankLabel(a, currency)}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {defaultBankFor(currency) ? `Starts on this client's default ${currency} account. ` : ""}Only {currency} accounts show: the account and the invoice must use the same currency.
            </p>
            <FormMessage />
          </FormItem>
        )} />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">Parts must add up to 100%. Each part can be paid in its own currency.</p>
            <Badge variant={percentTotal === 100 ? "default" : "secondary"}>{percentTotal}% of 100%</Badge>
          </div>
          {fields.map((row, index) => {
            const payIn = (splits[index]?.payableIn || "NGN") as Cur;
            const accounts = activeBanks.filter((a) => a.currency === payIn);
            const pct = toNum(splits[index]?.percent);
            return (
              <div key={row.id} className="space-y-2 rounded-xl border border-border p-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[90px_100px_1fr]">
                  <FormField control={form.control} name={`splits.${index}.percent`} render={({ field: f }) => (
                    <FormItem><FormLabel className="text-xs">Percent</FormLabel><FormControl><Input type="number" inputMode="decimal" step="0.01" {...f} /></FormControl></FormItem>
                  )} />
                  <FormField control={form.control} name={`splits.${index}.payableIn`} render={({ field: f }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Paid in</FormLabel>
                      <Select value={f.value} onValueChange={(v) => { f.onChange(v); form.setValue(`splits.${index}.bankAccountId`, defaultBankFor(v as Cur) ?? undefined, { shouldDirty: true }); }}>
                        <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent><SelectItem value="NGN">NGN</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name={`splits.${index}.bankAccountId`} render={({ field: f }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Bank account{defaultBankFor(payIn) ? " (client default)" : ""}</FormLabel>
                      <Select onValueChange={(v) => f.onChange(Number(v))} value={f.value ? String(f.value) : ""}>
                        <FormControl><SelectTrigger><SelectValue placeholder={accounts.length ? "Choose account" : `No ${payIn} account`} /></SelectTrigger></FormControl>
                        <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={String(a.id)}>{bankLabel(a, payIn)}</SelectItem>)}</SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                </div>
                <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                  <span>{pct}% of the total = {currencySymbol(currency)}{fmtMoney((total * pct) / 100)}</span>
                  <button type="button" aria-label={`Remove part ${index + 1}`} onClick={() => remove(index)} className="text-destructive hover:opacity-80"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed"
            onClick={() => append({ percent: 0, payableIn: currency, bankAccountId: defaultBankFor(currency) ?? undefined })}>
            <Plus className="h-4 w-4" /> Add part
          </Button>
        </div>
      )}
    </div>
  );
}

export function AttachFiles({ files, onAdd, onRemove, note }: { files: File[]; onAdd: (f: FileList | null) => void; onRemove: (i: number) => void; note?: string }) {
  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground hover:border-primary hover:text-foreground">
        <Paperclip className="h-4 w-4" /> Add files (PDF, PNG, JPG)
        <input type="file" multiple accept={UPLOAD_ACCEPT} className="sr-only" onChange={(e) => { onAdd(e.target.files); e.target.value = ""; }} />
      </label>
      {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
      {files.length > 0 && (
        <ul className="max-h-40 space-y-1 overflow-y-auto">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-xs">
              <span className="truncate text-muted-foreground">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(i)} className="p-0.5 text-destructive hover:opacity-80"><X className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
