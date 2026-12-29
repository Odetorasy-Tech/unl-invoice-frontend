// Pro forma invoices: no bank details, own PF numbering. Open one to email it or convert it to an invoice.
import { ExcelLink } from "@/components/excel-link";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Plus, Search } from "lucide-react";
import { useListClients, useProformas } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const list = (res: unknown): any[] => (Array.isArray(res) ? res : ((res as any)?.data ?? []));
const money = (n: unknown) =>
  Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ProformasList() {
  const [, setLocation] = useLocation();
  const { data, isLoading } = useProformas();
  const { data: clientsRes } = useListClients();
  const [q, setQ] = useState("");
  const clients = useMemo(() => new Map(list(clientsRes).map((c) => [c.id, c.name])), [clientsRes]);
  const rows = (data ?? []).filter((p) => {
    const t = q.trim().toLowerCase();
    if (!t) return true;
    return [p.invoiceNumber, clients.get(p.clientId), p.description, p.poNumber, p.period]
      .some((v) => String(v ?? "").toLowerCase().includes(t));
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-heading font-semibold">Pro forma <span className="font-accent text-primary">invoices</span></h1>
          <p className="text-sm text-muted-foreground">No bank details. Open one to email it or convert it to an invoice.</p>
        </div>
        <div className="flex flex-wrap gap-2">
        <ExcelLink path="/api/invoices?proforma=true" />
        <Button onClick={() => setLocation("/invoices/new?proforma=1")}>
          <Plus className="mr-2 h-4 w-4" /> New pro forma
        </Button>
        </div>
      </div>
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search number, client, PO" />
      </div>
      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : (
        <div className="bg-card border rounded-2xl overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Period</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">No pro formas yet.</TableCell></TableRow>
              )}
              {rows.map((p) => (
                <TableRow key={p.id} className="cursor-pointer" onClick={() => setLocation(`/invoices/${p.id}`)}>
                  <TableCell className="font-mono font-medium">{p.invoiceNumber}</TableCell>
                  <TableCell>{clients.get(p.clientId) ?? "—"}</TableCell>
                  <TableCell>{p.period}</TableCell>
                  <TableCell className="whitespace-nowrap">{p.invoiceDate}</TableCell>
                  <TableCell className="text-right font-mono whitespace-nowrap">{p.currency} {money(p.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
