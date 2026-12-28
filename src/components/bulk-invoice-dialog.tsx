// Bulk-create general invoices from the Excel template (client code per row).
import { useState } from "react";
import { bulkInvoiceTemplateUrl, useBulkCreateInvoices, type BulkInvoiceResult } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { confirmDialog } from "@/components/feedback";
import { Download } from "lucide-react";

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function BulkInvoiceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<BulkInvoiceResult | null>(null);
  const bulk = useBulkCreateInvoices();
  const { toast } = useToast();

  const reset = () => { setFile(null); setResult(null); };

  const check = async (f: File) => {
    setFile(f);
    setResult(null);
    try {
      setResult(await bulk.mutateAsync({ file: f, dryRun: true }));
    } catch (err) {
      toast({ title: "Could not read the file", description: (err as Error).message, variant: "destructive" });
    }
  };

  const create = async () => {
    if (!file) return;
    try {
      const r = await bulk.mutateAsync({ file, dryRun: false });
      if (!r.ok) {
        setResult(r);
        return;
      }
      toast({ title: `${r.created} invoice${r.created === 1 ? "" : "s"} created` });
      reset();
      onOpenChange(false);
    } catch (err) {
      toast({ title: "Not created", description: (err as Error).message, variant: "destructive" });
    }
  };

  const count = result?.invoices.reduce((a, p) => a + p.invoiceCount, 0) ?? 0;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Bulk create invoices</DialogTitle>
          <DialogDescription>
            Fill the template: one row per line item, the client's code on each row, and the same
            "Invoice group" for lines of one invoice. The app gives every invoice its number. Use the new
            template: it also has Markup amount (a set value) and Pro forma.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" asChild>
            <a href={bulkInvoiceTemplateUrl()}><Download className="mr-2 h-4 w-4" />Download template</a>
          </Button>
          <Input
            type="file"
            accept=".xlsx,.csv"
            className="max-w-xs"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void check(f); }}
          />
        </div>

        {bulk.isPending && <p className="text-sm text-muted-foreground">Checking…</p>}

        {result && result.errors.length > 0 && (
          <div className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">
            <p className="mb-1 font-medium text-destructive">Fix these and upload again. Nothing was created.</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {result.errors.slice(0, 50).map((e) => <li key={e}>{e}</li>)}
            </ul>
            {result.errors.length > 50 && <p className="mt-1">…and {result.errors.length - 50} more.</p>}
          </div>
        )}

        {result && (result.warnings?.length ?? 0) > 0 && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
            <p className="mb-1 font-medium">Possible duplicates. Check before creating.</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {result.warnings!.slice(0, 30).map((w) => <li key={w}>{w}</li>)}
            </ul>
          </div>
        )}

        {result && result.invoices.length > 0 && (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Group</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Invoice number (given by the app)</TableHead>
                <TableHead>Period</TableHead>
                <TableHead className="text-right">Lines</TableHead>
                <TableHead>Split</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {result.invoices.map((p) => (
                  <TableRow key={p.group}>
                    <TableCell>{p.group}</TableCell>
                    <TableCell>{p.clientCode}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {p.invoiceNumber}{p.invoiceCount > 1 ? ` (+${p.invoiceCount - 1})` : ""}
                      {p.proforma && <span className="ml-1 rounded bg-violet-100 px-1 text-[10px] text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">PF</span>}
                      {(p.possibleDuplicates?.length ?? 0) > 0 && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">dup?</span>}
                    </TableCell>
                    <TableCell className="text-xs">{p.period}</TableCell>
                    <TableCell className="text-right">{p.lines}</TableCell>
                    <TableCell>{p.split}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.currency} {money(p.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={async () => {
              if ((result?.warnings?.length ?? 0) > 0) {
                const go = await confirmDialog({
                  title: "Create anyway?",
                  description: `${result!.warnings!.length} invoice(s) look like ones already in the app.`,
                  confirmText: "Create anyway",
                });
                if (!go) return;
              }
              void create();
            }}
            disabled={!result?.ok || !count || bulk.isPending}
          >
            Create {count || ""} invoice{count === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
