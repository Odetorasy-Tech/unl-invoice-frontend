// Search any number from anywhere: Ctrl+K (Cmd+K on Mac), or the search button in the top bar.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Building2, ClipboardCheck, FileQuestion, FileText, Link2, Loader2, MapPin, ReceiptText, Search, Wallet,
} from "lucide-react";
import { customFetch } from "@/api-client";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Hit = { kind: string; group: string; id: number; number: string; sub: string; link: string; matched: string };

const ICONS: Record<string, typeof FileText> = {
  INVOICE: FileText, PFI: FileQuestion, LOCATION_INVOICE: MapPin, DEBIT_NOTE: ReceiptText, WCC: ClipboardCheck,
  SE: Link2, ADVICE: Wallet, CLIENT: Building2,
};

function useDebounced(value: string, ms = 200) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [, setLocation] = useLocation();
  const q = useDebounced(text.trim());
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { data, isFetching } = useQuery({
    queryKey: ["global-search", q],
    enabled: open && q.length >= 2,
    queryFn: () => customFetch<{ q: string; results: Hit[] }>(`/api/search?q=${encodeURIComponent(q)}`),
    staleTime: 15_000,
  });
  const results = data?.q === q ? data.results : [];
  const groups = results.reduce<Record<string, Hit[]>>((acc, h) => {
    (acc[h.group] ??= []).push(h);
    return acc;
  }, {});

  const go = (h: Hit) => {
    setOpen(false);
    setText("");
    setLocation(h.link);
  };

  return (
    <>
      <Button variant="outline" size="sm" className="h-9 gap-2 text-muted-foreground" onClick={() => setOpen(true)} aria-label="Search">
        <Search className="h-4 w-4" />
        <span className="hidden lg:inline">Search numbers</span>
        <kbd className="pointer-events-none hidden rounded border bg-muted px-1.5 font-mono text-[10px] lg:inline">{isMac ? "⌘K" : "Ctrl K"}</kbd>
      </Button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setText(""); }}>
        <DialogContent className="top-[12%] translate-y-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">Search</DialogTitle>
          <DialogDescription className="sr-only">Find any invoice, WCC, SE, PO, SAP or advice number.</DialogDescription>
          <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-input]]:h-12">
            <CommandInput value={text} onValueChange={setText} placeholder="Invoice, WCC, SE, PO, SAP or advice number…" autoFocus />
            <CommandList className="max-h-[60vh]">
              {q.length < 2 ? (
                <p className="p-4 text-sm text-muted-foreground">Type at least 2 characters. Searches every document's own number, and its PO, SE and SAP numbers.</p>
              ) : isFetching && !results.length ? (
                <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Searching…</div>
              ) : (
                <CommandEmpty>Nothing found for “{q}”.</CommandEmpty>
              )}
              {Object.entries(groups).map(([group, hits]) => (
                <CommandGroup key={group} heading={group}>
                  {hits.map((h) => {
                    const Icon = ICONS[h.kind] ?? FileText;
                    return (
                      <CommandItem key={`${h.kind}-${h.id}`} value={`${h.kind}-${h.id}`} onSelect={() => go(h)} className="gap-3">
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{h.number}</p>
                          <p className="truncate text-xs text-muted-foreground">{h.matched ? `${h.matched} · ` : ""}{h.sub}</p>
                        </div>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
