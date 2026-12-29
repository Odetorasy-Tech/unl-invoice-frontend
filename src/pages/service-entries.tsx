// Service entries (SE): WCC -> SE -> invoice.
// "All SEs" to search and edit; "Needs linking" for what the automatic linking could not settle.
import { ExcelLink } from "@/components/excel-link";
import { useState } from "react";
import { Link } from "wouter";
import { Link2, Loader2, Plus, RefreshCw, Search } from "lucide-react";
import {
  apiErrorMessage,
  useLinkInvoiceSe,
  useNeedsLinking,
  useServiceEntries,
  useSyncServiceEntries,
  type ServiceEntry,
} from "@/api-client";
import { wccLabel } from "@/lib/wcc-label";
import { SeDialog } from "@/components/se-dialog";
import { SeWccActions } from "@/components/se-wcc-actions";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";

const money = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function amounts(se: ServiceEntry) {
  const parts = [];
  if (se.amountUsd != null) parts.push(`USD ${money(se.amountUsd)}`);
  if (se.amountNgn != null) parts.push(`NGN ${money(se.amountNgn)}`);
  return parts.join(" · ") || "—";
}

function SeTable({ rows, onOpen }: { rows: ServiceEntry[]; onOpen: (se: ServiceEntry) => void }) {
  return (
    <div className="bg-card border rounded-2xl overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>SE number</TableHead>
            <TableHead>Client</TableHead>
            <TableHead>WCC</TableHead>
            <TableHead>PO</TableHead>
            <TableHead className="text-right">SE amount</TableHead>
            <TableHead>Invoices</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-muted-foreground py-8">Nothing here.</TableCell>
            </TableRow>
          )}
          {rows.map((se) => (
            <TableRow key={se.id} className="cursor-pointer" onClick={() => onOpen(se)}>
              <TableCell className="font-mono font-medium">{se.seNumber}</TableCell>
              <TableCell>{se.clientName || "—"}</TableCell>
              <TableCell>
                {se.wccId ? (
                  <Link href={`/wcc/${se.wccId}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">
                    {wccLabel({ id: se.wccId, jobDescription: (se as any).wccDescription })}
                  </Link>
                ) : (
                  <div className="flex items-center gap-2 flex-wrap" onClick={(e) => e.stopPropagation()}>
                    <Badge variant="outline" className="text-amber-700 border-amber-300">No WCC</Badge>
                    <SeWccActions seId={se.id} seNumber={se.seNumber} />
                  </div>
                )}
              </TableCell>
              <TableCell className="text-sm">{se.poNumber || "—"}</TableCell>
              <TableCell className="text-right font-mono text-sm whitespace-nowrap">{amounts(se)}</TableCell>
              <TableCell className="text-sm">
                {se.invoices.length === 0 ? (
                  <span className="text-muted-foreground">None yet</span>
                ) : (
                  se.invoices.map((i) => i.invoiceNumber).join(", ")
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function NeedsLinkingTab({ onOpen }: { onOpen: (se: ServiceEntry) => void }) {
  const { data, isLoading } = useNeedsLinking();
  const link = useLinkInvoiceSe();
  const { toast } = useToast();
  const [typed, setTyped] = useState<Record<string, string>>({});

  if (isLoading || !data) return <Skeleton className="h-64 w-full rounded-2xl" />;

  const linkInvoice = async (documentType: "INVOICE" | "LOCATION_INVOICE", id: number, number: string) => {
    const seNumber = (typed[`${documentType}:${id}`] || "").trim();
    if (!seNumber) {
      errorDialog({ title: "SE number needed", message: `Type the SE number for ${number} first.` });
      return;
    }
    try {
      await link.mutateAsync({ documentType, id, seNumber });
      toast({ title: `${number} linked to SE ${seNumber.toUpperCase()}` });
    } catch (err) {
      errorDialog({ title: "Not linked", message: apiErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <div>
          <h3 className="font-semibold">SEs without a WCC ({data.serviceEntries.length})</h3>
          <p className="text-xs text-muted-foreground">Click Link to a WCC. If its WCC was never entered, create it from the SE there.</p>
        </div>
        <SeTable rows={data.serviceEntries} onOpen={onOpen} />
      </section>

      <section className="space-y-2">
        <div>
          <h3 className="font-semibold">WCC-based invoices without an SE ({data.invoices.length})</h3>
          <p className="text-xs text-muted-foreground">
            Location invoices, and normal invoices whose PO is on a WCC. Type the SE number and click Link.
          </p>
        </div>
        <div className="bg-card border rounded-2xl overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>PO</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="w-[280px]">SE number</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.invoices.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-6">All linked.</TableCell></TableRow>
              )}
              {data.invoices.map((i) => {
                const key = `${i.documentType}:${i.id}`;
                return (
                  <TableRow key={key}>
                    <TableCell>
                      <Link
                        href={i.documentType === "INVOICE" ? `/invoices/${i.id}` : `/location-invoices/${i.id}`}
                        className="font-mono text-primary hover:underline"
                      >
                        {i.invoiceNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{i.clientName || "—"}</TableCell>
                    <TableCell className="text-sm">{i.poNumber || "—"}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{i.invoiceDate}</TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        <Input
                          className="h-8 font-mono"
                          value={typed[key] ?? ""}
                          onChange={(e) => setTyped({ ...typed, [key]: e.target.value })}
                          placeholder="SE number"
                        />
                        <Button size="sm" variant="outline" disabled={link.isPending} onClick={() => linkInvoice(i.documentType, i.id, i.invoiceNumber)}>
                          <Link2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-2">
        <div>
          <h3 className="font-semibold">WCCs without an SE ({data.wccs.length})</h3>
          <p className="text-xs text-muted-foreground">Open the WCC and add its SEs there.</p>
        </div>
        <div className="bg-card border rounded-2xl overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>WCC</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Job</TableHead>
                <TableHead>PO</TableHead>
                <TableHead className="text-right">Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.wccs.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-6">All WCCs have an SE.</TableCell></TableRow>
              )}
              {data.wccs.map((w) => (
                <TableRow key={w.id}>
                  <TableCell><Link href={`/wcc/${w.id}`} className="text-primary hover:underline">{wccLabel(w as any)}</Link></TableCell>
                  <TableCell>{w.clientName || "—"}</TableCell>
                  <TableCell className="max-w-[280px] truncate text-sm" title={w.jobDescription ?? ""}>{w.jobDescription || "—"}</TableCell>
                  <TableCell className="text-sm">{w.poNumber || "—"}</TableCell>
                  <TableCell className="text-right font-mono text-sm whitespace-nowrap">
                    {[w.totalUsd ? `USD ${money(w.totalUsd)}` : "", w.totalNgn ? `NGN ${money(w.totalNgn)}` : ""].filter(Boolean).join(" · ") || "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}

export default function ServiceEntriesPage() {
  const [q, setQ] = useState("");
  const { data = [], isLoading } = useServiceEntries({ q: q.trim() || undefined });
  const sync = useSyncServiceEntries();
  const { toast } = useToast();
  const [editing, setEditing] = useState<ServiceEntry | null>(null);
  const [adding, setAdding] = useState(false);

  const runSync = async () => {
    const ok = await confirmDialog({
      title: "Link existing data?",
      description:
        "This reads the SE numbers already typed on WCCs and invoices, creates the missing SEs and links them. Nothing already set is overwritten. Safe to run again.",
      confirmText: "Link now",
    });
    if (!ok) return;
    try {
      const r = await sync.mutateAsync();
      toast({ title: `${r.created} new SE(s), ${r.linkedToWcc} linked to a WCC`, description: `${r.total} SEs in total.` });
    } catch (err) {
      errorDialog({ title: "Linking did not finish", message: apiErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-heading font-semibold">Service <span className="font-accent text-primary">entries</span></h1>
          <p className="text-sm text-muted-foreground">Each SE comes from a WCC and is billed by one or more invoices.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExcelLink path="/api/service-entries" />
          <Button variant="outline" asChild>
            <Link href="/reconcile">Reconcile</Link>
          </Button>
          <Button variant="outline" onClick={runSync} disabled={sync.isPending}>
            {sync.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Link existing data
          </Button>
          <Button onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-4 w-4" /> Add SE
          </Button>
        </div>
      </div>

      <Tabs defaultValue="all">
        <TabsList>
          <TabsTrigger value="all">All SEs</TabsTrigger>
          <TabsTrigger value="linking">Needs linking</TabsTrigger>
        </TabsList>
        <TabsContent value="all" className="space-y-3">
          <div className="relative max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SE, PO or WCC number" />
          </div>
          {isLoading ? <Skeleton className="h-64 w-full rounded-2xl" /> : <SeTable rows={data} onOpen={setEditing} />}
        </TabsContent>
        <TabsContent value="linking">
          <NeedsLinkingTab onOpen={setEditing} />
        </TabsContent>
      </Tabs>

      <SeDialog open={adding} onOpenChange={setAdding} />
      <SeDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} entry={editing} />
    </div>
  );
}
