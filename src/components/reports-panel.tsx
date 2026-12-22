// Download reports (Excel): ageing, full offline tracker, trade receivables at any date,
// SE report and location report for any location. Each picks its own client / location / date.
import { useMemo, useState, type ReactNode } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { reportUrls, useListClients, useListLocations } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const today = () => new Date().toISOString().slice(0, 10);

function ReportCard({ title, description, children, href, disabled }: {
  title: string; description: string; children?: ReactNode; href: string; disabled?: boolean;
}) {
  return (
    <Card className="flex flex-col rounded-2xl">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><FileSpreadsheet className="h-4 w-4 text-muted-foreground" />{title}</CardTitle>
        <CardDescription className="text-xs">{description}</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto space-y-3">
        {children}
        <Button asChild={!disabled} size="sm" className="w-full" disabled={disabled}>
          {disabled ? <span><Download className="mr-2 h-4 w-4" />Download</span> : <a href={href}><Download className="mr-2 h-4 w-4" />Download</a>}
        </Button>
      </CardContent>
    </Card>
  );
}

function ClientPick({ value, onChange, all = true }: { value: string; onChange: (v: string) => void; all?: boolean }) {
  const { data } = useListClients();
  const clients = Array.isArray(data) ? data : [];
  return (
    <div className="space-y-1">
      <Label className="text-xs">Client</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Pick a client" /></SelectTrigger>
        <SelectContent>
          {all && <SelectItem value="all">All clients</SelectItem>}
          {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function LocationPick({ value, onChange, all = true }: { value: string; onChange: (v: string) => void; all?: boolean }) {
  const { data } = useListLocations(undefined, { query: { queryKey: ["locations", "all-for-reports"] } });
  const locations = useMemo(() => (Array.isArray(data) ? data : []).slice().sort((a, b) => a.name.localeCompare(b.name)), [data]);
  return (
    <div className="space-y-1">
      <Label className="text-xs">Location</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Pick a location" /></SelectTrigger>
        <SelectContent>
          {all && <SelectItem value="all">All locations</SelectItem>}
          {locations.map((l) => <SelectItem key={l.id} value={String(l.id)}>{l.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function DatePick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">As at</Label>
      <Input type="date" className="h-8 text-xs" value={value} max={today()} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

const id = (v: string) => (v && v !== "all" ? Number(v) : null);

export function ReportsPanel() {
  const [ageClient, setAgeClient] = useState("all");
  const [trClient, setTrClient] = useState("all");
  const [trDate, setTrDate] = useState(today());
  const [fullClient, setFullClient] = useState("");
  const [seLoc, setSeLoc] = useState("all");
  const [seClient, setSeClient] = useState("all");
  const [loc, setLoc] = useState("");
  const [locDate, setLocDate] = useState(today());

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Download reports</h2>
        <p className="text-sm text-muted-foreground">Built from the app's own records. No upload needed.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <ReportCard title="Trade receivables" href={reportUrls.tradeReceivables(trDate, id(trClient))}
          description="What each client owed on any date, by age band: invoices, location invoices and debit notes, less payments up to that date.">
          <ClientPick value={trClient} onChange={setTrClient} />
          <DatePick value={trDate} onChange={setTrDate} />
        </ReportCard>
        <ReportCard title="Ageing" href={reportUrls.ageing(id(ageClient), "all")}
          description="Everything owed today, by how long it is overdue.">
          <ClientPick value={ageClient} onChange={setAgeClient} />
        </ReportCard>
        <ReportCard title="Full offline tracker" href={fullClient ? reportUrls.fullTracker([Number(fullClient)]) : "#"} disabled={!fullClient}
          description="The client's invoice tracker and WCC tracker in one workbook, in the client's own layout.">
          <ClientPick value={fullClient} onChange={setFullClient} all={false} />
        </ReportCard>
        <ReportCard title="SE report" href={reportUrls.seReport(id(seLoc), id(seClient))}
          description="Every SE: what it was issued against, value, invoiced value, what it covers, excess and where it went.">
          <LocationPick value={seLoc} onChange={setSeLoc} />
          <ClientPick value={seClient} onChange={setSeClient} />
        </ReportCard>
        <ReportCard title="Location report" href={loc ? reportUrls.location(Number(loc), locDate) : "#"} disabled={!loc}
          description="One location: its WCCs and their cover, location invoices, what is owed as at the date, and its SEs.">
          <LocationPick value={loc} onChange={setLoc} all={false} />
          <DatePick value={locDate} onChange={setLocDate} />
        </ReportCard>
      </div>
    </div>
  );
}
