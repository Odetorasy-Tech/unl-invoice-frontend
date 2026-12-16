// Pick one or more clients (e.g. a tracker that covers H-PTP and HP).
import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { useListClients } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function ClientMultiPicker({
  value,
  onChange,
  placeholder = "Pick client",
  className,
}: {
  value: number[];
  onChange: (ids: number[]) => void;
  placeholder?: string;
  className?: string;
}) {
  const { data } = useListClients();
  const clients = (Array.isArray(data) ? data : []).slice().sort((a, b) => a.code.localeCompare(b.code));
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const picked = clients.filter((c) => value.includes(c.id));
  const t = q.trim().toLowerCase();
  const shown = clients.filter((c) => !t || c.code.toLowerCase().includes(t) || c.name.toLowerCase().includes(t));
  const toggle = (id: number, on: boolean) => onChange(on ? [...value, id] : value.filter((x) => x !== id));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className={`justify-between gap-2 font-normal ${className ?? "w-64"}`}>
          <span className={`truncate ${picked.length ? "" : "text-muted-foreground"}`}>
            {picked.length ? picked.map((c) => c.code).join(", ") : placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" className="mb-2 h-8" />
        <div className="max-h-64 space-y-0.5 overflow-y-auto">
          {shown.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
              <Checkbox checked={value.includes(c.id)} onCheckedChange={(v) => toggle(c.id, v === true)} />
              <span className="font-medium">{c.code}</span>
              <span className="truncate text-muted-foreground">{c.name}</span>
            </label>
          ))}
          {shown.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">No client found.</p>}
        </div>
        {value.length > 0 && (
          <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => onChange([])}>Clear</Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
