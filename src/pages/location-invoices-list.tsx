import { useMemo, useState } from "react";
import { Link } from "wouter";
import { format, parseISO } from "date-fns";
import { Layers, Plus, Search } from "lucide-react";

import { useListLocationInvoices, type LocationInvoice } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

export default function LocationInvoiceList() {
  const { data: invoicesData, isLoading } = useListLocationInvoices();
  const invoices: LocationInvoice[] = Array.isArray(invoicesData) ? invoicesData : [];

  const [searchTerm, setSearchTerm] = useState("");
  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return invoices;
    const term = searchTerm.trim().toLowerCase();
    return invoices.filter((inv) =>
      inv.invoiceNumber?.toLowerCase().includes(term) ||
      inv.clientName?.toLowerCase().includes(term) ||
      inv.locationName?.toLowerCase().includes(term)
    );
  }, [invoices, searchTerm]);

  return (
    <div className="flex flex-col gap-6 pb-24">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Layers className="h-6 w-6 text-primary" />
            Location Invoices
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Rig rate and catering invoices, split by location and bank account.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full md:w-[300px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search invoice #, client, location..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>
          <Link href="/location-invoices/new">
            <Button className="gap-2">
              <Plus className="h-4 w-4" />
              New Location Invoice
            </Button>
          </Link>
        </div>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3 font-semibold text-foreground">Invoice #</th>
                <th className="p-3">Client</th>
                <th className="p-3">Location</th>
                <th className="p-3">Kind</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Date</th>
                <th className="p-3 text-center">Posted</th>
                <th className="p-3 text-center">Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="p-3"><Skeleton className="h-10 w-full" /></td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-muted-foreground">
                    {invoices.length === 0
                      ? "No location invoices yet — create one to get started."
                      : "No location invoices match your search."}
                  </td>
                </tr>
              ) : (
                filtered.map((inv) => (
                  <tr key={inv.id} className="hover:bg-muted/30 transition-colors">
                    <td className="p-3">
                      <Link href={`/location-invoices/${inv.id}`} className="font-semibold text-foreground hover:underline">
                        {inv.invoiceNumber}
                      </Link>
                    </td>
                    <td className="p-3">{inv.clientName}</td>
                    <td className="p-3 text-muted-foreground">{inv.locationName}</td>
                    <td className="p-3">
                      <Badge variant={inv.kind === "RIG_RATE" ? "default" : "secondary"}>
                        {inv.kind === "RIG_RATE" ? "Rig rate" : "Catering"}
                      </Badge>
                    </td>
                    <td className="p-3 text-right font-mono">
                      {inv.currency} {inv.total}
                    </td>
                    <td className="p-3 whitespace-nowrap text-muted-foreground">
                      {inv.invoiceDate ? format(parseISO(inv.invoiceDate), "MMM dd, yyyy") : "—"}
                    </td>
                    <td className="p-3 text-center">
                      <Badge variant={inv.posted ? "default" : "secondary"}>{inv.posted ? "Yes" : "No"}</Badge>
                    </td>
                    <td className="p-3 text-center">
                      <Badge variant={inv.paid ? "default" : "secondary"}>{inv.paid ? "Paid" : "Unpaid"}</Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
