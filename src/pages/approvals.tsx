// Client emails waiting for a supervisor, and the approve / reject screen.
import { confirmDialog } from "@/components/feedback";
import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { CheckCircle2, Loader2, Paperclip, ShieldCheck, XCircle } from "lucide-react";
import {
  apiErrorMessage,
  parseEmailList,
  useApproval,
  useApprovals,
  useApprove,
  useApproveMany,
  useCurrentUser,
  useReject,
  type EmailApproval,
} from "@/api-client";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

const STATUS_VARIANT: Record<EmailApproval["status"], "secondary" | "destructive" | "outline" | "default"> = {
  PENDING: "default",
  SENT: "secondary",
  REJECTED: "destructive",
  FAILED: "destructive",
  REPLACED: "outline",
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "");

function ApprovalList() {
  const [tab, setTab] = useState<"mine" | "pending" | "done">("mine");
  const { data, isLoading } = useApprovals(
    tab === "mine" ? { status: "PENDING", mine: true } : tab === "pending" ? { status: "PENDING" } : { status: "all" },
  );
  const rows = (data ?? []).filter((a) => tab !== "done" || a.status !== "PENDING");
  const sendMany = useApproveMany();
  const { toast } = useToast();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [done, setDone] = useState(0);
  const pending = rows.filter((a) => a.status === "PENDING");
  const allPicked = pending.length > 0 && pending.every((a) => picked.has(a.id));
  const toggle = (id: number, on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      if (on) next.add(id); else next.delete(id);
      return next;
    });

  const sendApproved = async () => {
    const ids = [...picked];
    if (!(await confirmDialog({
      title: `Send ${ids.length} approved email${ids.length === 1 ? "" : "s"} to the clients?`,
      description: "They go out now. Only send what your supervisor has approved.",
      confirmText: "Send now",
    }))) return;
    setDone(0);
    try {
      const res = await sendMany.mutateAsync({ ids, onProgress: setDone });
      const ok = res.filter((r) => r.status === "SENT").length;
      const failed = res.filter((r) => r.status === "FAILED");
      toast({
        title: `${ok} of ${res.length} sent to clients`,
        description: failed.length ? failed.map((f) => `#${f.id}: ${f.error}`).join(" · ") : undefined,
        variant: failed.length ? "destructive" : undefined,
      });
      setPicked(new Set());
    } catch (err) {
      toast({ title: "Not sent", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl flex items-center gap-2"><ShieldCheck className="h-6 w-6 text-primary" />Approvals</h1>
        <p className="text-sm text-muted-foreground">
          Invoice packages your supervisor is checking. When they approve (reply, call or in person), send them to the clients from here.
        </p>
      </div>
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="mine">Mine (waiting)</TabsTrigger>
          <TabsTrigger value="pending">All waiting</TabsTrigger>
          <TabsTrigger value="done">Done</TabsTrigger>
        </TabsList>
      </Tabs>
      {pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
          <p className="text-sm text-muted-foreground">Supervisor approved? Tick them and send them all to the clients.</p>
          <Button onClick={sendApproved} disabled={picked.size === 0 || sendMany.isPending}>
            {sendMany.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
            {sendMany.isPending ? `Sending ${done}/${picked.size}...` : `Approved - send to client (${picked.size})`}
          </Button>
        </div>
      )}
      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-2xl" />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-8">
                {pending.length > 0 && (
                  <Checkbox
                    checked={allPicked}
                    onCheckedChange={(v) => setPicked(v === true ? new Set(pending.map((a) => a.id)) : new Set())}
                  />
                )}
              </TableHead>
              <TableHead>Sent for approval</TableHead>
              <TableHead>Client</TableHead>
              <TableHead>Documents</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead>From</TableHead>
              <TableHead>Approver</TableHead>
              <TableHead>Status</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={8} className="text-muted-foreground">Nothing here.</TableCell></TableRow>
              )}
              {rows.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    {a.status === "PENDING" && (
                      <Checkbox checked={picked.has(a.id)} onCheckedChange={(v) => toggle(a.id, v === true)} />
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{when(a.createdAt)}</TableCell>
                  <TableCell>{a.clientCode}</TableCell>
                  <TableCell className="font-mono text-xs">
                    <Link href={`/approvals/${a.id}`} className="text-primary hover:underline">{a.summary || `#${a.id}`}</Link>
                  </TableCell>
                  <TableCell className="max-w-xs truncate" title={a.subject}>{a.subject}</TableCell>
                  <TableCell>{a.requestedBy?.name}</TableCell>
                  <TableCell>{a.approver?.name}</TableCell>
                  <TableCell><Badge variant={STATUS_VARIANT[a.status]}>{a.status}</Badge></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function ApprovalDetail({ id }: { id: number }) {
  const { data: a, isLoading } = useApproval(id);
  const approve = useApprove();
  const reject = useReject();
  const { toast } = useToast();
  const { data: me } = useCurrentUser();
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!a) return;
    setTo(a.to.join(", "));
    setCc(a.cc.join(", "));
    setSubject(a.subject);
    setBody(a.body);
  }, [a]);

  if (isLoading || !a) return <Skeleton className="h-96 w-full rounded-2xl" />;
  const editable = !!a.canDecide;

  const doApprove = async () => {
    if (!(await confirmDialog({
      title: "Supervisor approved?",
      description: `This sends the email to ${parseEmailList(to).join(", ")} now.`,
      confirmText: "Send to client",
    }))) return;
    try {
      await approve.mutateAsync({ id, data: { to: parseEmailList(to), cc: parseEmailList(cc), subject, body, note } });
      toast({ title: "Approved and sent to the client" });
    } catch (err) {
      toast({ title: "Not sent", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const doReject = async () => {
    if (!note.trim()) {
      toast({ title: "Write a reason first", description: "The person who prepared it will see it.", variant: "destructive" });
      return;
    }
    try {
      await reject.mutateAsync({ id, note });
      toast({ title: "Rejected", description: "The preparer has been told by email." });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <Link href="/approvals" className="text-sm text-muted-foreground hover:underline">← All approvals</Link>
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-lg">{a.clientName} — {a.summary}</CardTitle>
            <p className="text-sm text-muted-foreground">
              From {a.requestedBy?.name} on {when(a.createdAt)} · approver {a.approver?.name}
            </p>
          </div>
          <Badge variant={STATUS_VARIANT[a.status]}>{a.status}</Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          {a.requestNote && <p className="rounded-md bg-muted p-3 text-sm"><span className="font-medium">Note:</span> {a.requestNote}</p>}
          {a.status !== "PENDING" && (
            <p className="rounded-md border p-3 text-sm">
              {a.status === "SENT" ? "Approved and sent" : a.status === "REJECTED" ? "Rejected" : a.status === "REPLACED" ? "Out of date (resent for approval)" : "Failed"} by {a.decidedBy?.name} on {when(a.decidedAt)}
              {a.decisionNote ? ` — ${a.decisionNote}` : ""}{a.error ? ` — ${a.error}` : ""}
            </p>
          )}
          <div className="space-y-1">
            <Label>To</Label>
            <Input value={to} onChange={(e) => setTo(e.target.value)} disabled={!editable} />
          </div>
          <div className="space-y-1">
            <Label>CC</Label>
            <Input value={cc} onChange={(e) => setCc(e.target.value)} disabled={!editable} />
          </div>
          <div className="space-y-1">
            <Label>Subject</Label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!editable} />
          </div>
          <div className="space-y-1">
            <Label>Message</Label>
            <Textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} disabled={!editable} />
          </div>
          {a.attachments && a.attachments.length > 0 && (
            <div className="rounded-md border p-3 space-y-1">
              <p className="text-sm font-medium flex items-center gap-1"><Paperclip className="h-4 w-4" /> Attachments (also in your email)</p>
              {a.attachments.map((f) => (
                <p key={f.filename} className="text-sm text-muted-foreground">
                  {f.filename}{f.supportingDocuments.length ? ` (with ${f.supportingDocuments.length} supporting document${f.supportingDocuments.length === 1 ? "" : "s"})` : ""}
                </p>
              ))}
            </div>
          )}
          {editable ? (
            <div className="space-y-3 border-t pt-4">
              <div className="space-y-1">
                <Label>Comment (needed for "Not approved"; optional otherwise)</Label>
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Fix the PO number" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={doApprove} disabled={approve.isPending || reject.isPending}>
                  {approve.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                  Approved - send to client
                </Button>
                <Button variant="destructive" onClick={doReject} disabled={approve.isPending || reject.isPending}>
                  <XCircle className="mr-2 h-4 w-4" /> Not approved
                </Button>
              </div>
            </div>
          ) : a.status === "PENDING" ? (
            <p className="text-sm text-muted-foreground">
              Waiting for {a.approver?.name}{me?.user?.id === a.requestedBy?.id ? ". You'll get an email when they decide." : "."}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ApprovalsPage() {
  const [match, params] = useRoute("/approvals/:id");
  return match && params?.id ? <ApprovalDetail id={Number(params.id)} /> : <ApprovalList />;
}
