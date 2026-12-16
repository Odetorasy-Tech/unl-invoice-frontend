// "Emails" card on a document's page: who it was sent to and when, with Resend.
import { format } from "date-fns";
import { Mail, RotateCcw } from "lucide-react";
import { useEmailHistory } from "@/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function EmailHistory({
  documentType,
  documentId,
  onResend,
}: {
  documentType: "INVOICE" | "LOCATION_INVOICE" | "WCC";
  documentId: number;
  /** opens the send dialog again */
  onResend?: () => void;
}) {
  const { data = [], isLoading } = useEmailHistory(documentType, documentId);
  return (
    <Card>
      <CardHeader className="border-b bg-muted/20 flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-lg flex items-center gap-2">
          <Mail className="h-5 w-5 text-muted-foreground" /> Emails
        </CardTitle>
        {onResend && data.length > 0 && (
          <Button variant="outline" size="sm" onClick={onResend}>
            <RotateCcw className="mr-2 h-4 w-4" /> Resend
          </Button>
        )}
      </CardHeader>
      <CardContent className="pt-4 space-y-3 text-sm">
        {isLoading && <p className="text-muted-foreground">Loading…</p>}
        {!isLoading && data.length === 0 && <p className="text-muted-foreground">Not emailed yet.</p>}
        {data.map((l) => (
          <div key={l.id} className="space-y-0.5 border-b pb-2 last:border-0 last:pb-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium truncate" title={l.subject}>{l.subject}</span>
              <Badge variant={l.status === "SENT" ? "secondary" : "destructive"}>{l.status === "SENT" ? "Sent" : "Failed"}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {format(new Date(l.createdAt), "dd MMM yyyy, HH:mm")} · to {l.toEmails.join(", ") || "—"}
              {l.ccEmails.length > 0 ? ` · cc ${l.ccEmails.join(", ")}` : ""}
            </p>
            {l.status === "FAILED" && l.error && <p className="text-xs text-destructive">{l.error}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
