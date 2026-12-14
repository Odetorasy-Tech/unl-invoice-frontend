// Audit log (admins only): every change made through the app.
import { useState } from "react";
import { useAuditLogs, useAdminUsers, type AuditRow } from "@/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const OBJECT_TYPES = [
  "invoices", "location-invoices", "debit-notes", "wccs", "clients", "bank-accounts",
  "settings", "users", "auth", "sap", "tracking", "email", "automation", "reminders",
];

const ACTION: Record<string, string> = { POST: "Created / ran", PUT: "Updated", PATCH: "Updated", DELETE: "Deleted" };

export function AuditTab() {
  const [userId, setUserId] = useState("all");
  const [objectType, setObjectType] = useState("all");
  const [pages, setPages] = useState<(number | null)[]>([null]);
  const before = pages[pages.length - 1];
  const { data, isLoading } = useAuditLogs({
    userId: userId === "all" ? undefined : userId,
    objectType: objectType === "all" ? undefined : objectType,
    before,
  });
  const { data: users } = useAdminUsers();
  const [open, setOpen] = useState<AuditRow | null>(null);

  const resetPages = () => setPages([null]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-xs">User</Label>
          <Select value={userId} onValueChange={(v) => { setUserId(v); resetPages(); }}>
            <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Everyone</SelectItem>
              {(users ?? []).map((u) => <SelectItem key={u.id} value={u.id}>{u.email}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Area</Label>
          <Select value={objectType} onValueChange={(v) => { setObjectType(v); resetPages(); }}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Everything</SelectItem>
              {OBJECT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Where</TableHead>
              <TableHead>Result</TableHead>
              <TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {(data?.rows ?? []).length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-muted-foreground">No entries.</TableCell></TableRow>
              )}
              {(data?.rows ?? []).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{new Date(r.createdAt).toLocaleString("en-GB")}</TableCell>
                  <TableCell>{r.userEmail ?? "—"}</TableCell>
                  <TableCell>{ACTION[r.method] ?? r.method}</TableCell>
                  <TableCell className="font-mono text-xs">{r.path.replace(/^\/api\//, "")}</TableCell>
                  <TableCell>
                    <Badge variant={r.statusCode < 400 ? "secondary" : "destructive"}>{r.statusCode}</Badge>
                  </TableCell>
                  <TableCell>
                    {r.summary != null && <Button size="sm" variant="ghost" onClick={() => setOpen(r)}>Details</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={pages.length <= 1} onClick={() => setPages(pages.slice(0, -1))}>Newer</Button>
        <Button variant="outline" size="sm" disabled={!data?.nextBefore} onClick={() => setPages([...pages, data?.nextBefore ?? null])}>Older</Button>
      </div>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>{open?.method} {open?.path}</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">
            {open?.userEmail} · {open && new Date(open.createdAt).toLocaleString("en-GB")} · IP {open?.ipAddress ?? "—"}
          </p>
          <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">{JSON.stringify(open?.summary, null, 2)}</pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
