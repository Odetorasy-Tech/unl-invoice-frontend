// What happened to this document, newest first: who did what and when.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { customFetch } from "@/api-client";
import { DetailCard } from "@/components/detail-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type Event = { at: string; who: string; what: string; detail: string; tone: "neutral" | "good" | "bad" };
export type ActivityKind = "invoice" | "location-invoice" | "debit-note" | "wcc";

const when = (iso: string) => {
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

function EventItem({ e }: { e: Event }) {
  return (
    <li className="relative">
      <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-card ${e.tone === "good" ? "bg-emerald-500" : e.tone === "bad" ? "bg-destructive" : "bg-muted-foreground/50"}`} />
      <p className="text-sm font-medium">{e.what}</p>
      {e.detail && <p className="break-words text-xs text-muted-foreground">{e.detail}</p>}
      <p className="text-xs text-muted-foreground">{when(e.at)}{e.who ? ` · ${e.who}` : ""}</p>
    </li>
  );
}

export function ActivityCard({ kind, id }: { kind: ActivityKind; id: number }) {
  const [all, setAll] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["activity", kind, id],
    enabled: id > 0,
    queryFn: () => customFetch<{ events: Event[] }>(`/api/activity/${kind}/${id}`),
  });
  const events = data?.events ?? [];
  const first = events.slice(0, 6);
  const rest = events.slice(6);
  return (
    <DetailCard title="Activity" icon={<History className="h-4 w-4 text-muted-foreground" />} description="Who did what, newest first.">
      {isLoading ? (
        <Skeleton className="h-24" />
      ) : isError ? (
        <p className="text-sm text-muted-foreground">Could not load the activity.</p>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
      ) : (
        <div className="border-l pl-4">
          <ol className="relative space-y-3">{first.map((e, i) => <EventItem key={i} e={e} />)}</ol>
          {rest.length > 0 && (
            <div className="expand-area" data-open={all}>
              <div>
                <ol className="relative space-y-3 pt-3" aria-hidden={!all}>{rest.map((e, i) => <EventItem key={i} e={e} />)}</ol>
              </div>
            </div>
          )}
        </div>
      )}
      {events.length > 6 && (
        <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setAll((a) => !a)}>
          {all ? "Show less" : `Show all ${events.length}`}
        </Button>
      )}
    </DetailCard>
  );
}
