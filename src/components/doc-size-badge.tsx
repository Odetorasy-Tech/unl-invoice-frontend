// Shows what the automatic shrinking did to an uploaded document.
// Uploads are shrunk (and pictures / Word files turned into PDF) in the background, without quality loss.
import { Badge } from "@/components/ui/badge";

const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function DocSizeBadge({ doc }: { doc: any }) {
  const before = Number(doc?.originalSize ?? 0);
  const after = Number(doc?.finalSize ?? 0);
  if (!doc?.optimizedAt) {
    const age = Date.now() - new Date(doc?.createdAt ?? 0).getTime();
    return age < 10 * 60 * 1000 ? (
      <Badge variant="outline" className="text-[10px] px-1 py-0 text-muted-foreground">Shrinking…</Badge>
    ) : null;
  }
  if (!before || !after) return null;
  const saved = before - after;
  return (
    <Badge
      variant="outline"
      className={`text-[10px] px-1 py-0 ${saved > 0 ? "text-green-700 border-green-300" : "text-muted-foreground"}`}
      title={saved > 0 ? `Shrunk from ${mb(before)} to ${mb(after)}` : "Already as small as it can be"}
    >
      {saved > 0 ? `${mb(before)} → ${mb(after)}` : mb(after)}
    </Badge>
  );
}
