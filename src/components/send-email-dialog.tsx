import { useEffect, useMemo, useState } from "react";
import { Mail, Paperclip, Loader2, X, ShieldCheck } from "lucide-react";
import {
  apiErrorMessage,
  parseEmailList,
  useEmailDraft,
  useEmailSettings,
  useHasRole,
  useListUsers,
  useRequestApproval,
  useSendDocumentEmail,
  type EmailMode,
  type EmailTarget,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { buildAndUpload, type PackageKind } from "@/lib/document-packages";
import { userDisplayName } from "@/lib/prepared-by";

/**
 * Emails a document as a PDF package (document + supporting files). The
 * browser makes each PDF (same as Download), uploads it, and the server sends it.
 *  - "To client": pre-filled with the client's To list, general CC and the
 *    client's email template; ticking "mark as sent" fills the sent date.
 *  - "Internal": pick staff from the user list and/or type addresses.
 */
export function SendEmailDialog({
  target,
  open,
  onOpenChange,
  title = "Send by email",
  allowMarkAsSent = true,
}: {
  target: EmailTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  allowMarkAsSent?: boolean;
}) {
  const { toast } = useToast();
  // "approval" uses the client draft: it is the email the client gets after approval.
  const [mode, setMode] = useState<EmailMode | "approval">("client");
  const draft = useEmailDraft(target, mode === "approval" ? "client" : mode, open);
  const send = useSendDocumentEmail(target);
  const { data: users = [] } = useListUsers();
  const requestApproval = useRequestApproval(target);
  const { data: emailSettings } = useEmailSettings();
  const isApprover = useHasRole("APPROVER");
  const approvalRequired = !!emailSettings?.approvalRequired;
  const [approverEmail, setApproverEmail] = useState("");
  const [approvalNote, setApprovalNote] = useState("");
  useEffect(() => {
    if (open && !approverEmail && emailSettings?.defaultApproverEmail) setApproverEmail(emailSettings.defaultApproverEmail);
  }, [open, approverEmail, emailSettings?.defaultApproverEmail]);
  const canSendDirect = mode === "internal" || !approvalRequired || isApprover;

  const [toText, setToText] = useState("");
  const [ccText, setCcText] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [userIds, setUserIds] = useState<string[]>([]);
  const [markAsSent, setMarkAsSent] = useState(true);

  // Fill the form whenever a fresh draft arrives (on open / mode switch).
  useEffect(() => {
    if (!draft.data) return;
    setToText(draft.data.to.join(", "));
    setCcText(draft.data.cc.join(", "));
    setSubject(draft.data.subject);
    setBody(draft.data.body);
    setUserIds([]);
  }, [draft.data]);

  useEffect(() => {
    if (!open) {
      setMode("client");
      setMarkAsSent(true);
    }
  }, [open]);

  const pickedUsers = useMemo(
    () => users.filter((u) => userIds.includes(u.id)),
    [users, userIds],
  );
  const unpickedUsers = users.filter((u) => !userIds.includes(u.id));
  const recipientCount = parseEmailList(toText).length + userIds.length;

  // Making the PDFs here, before the server sends them.
  const [making, setMaking] = useState<string | null>(null);
  const busy = making !== null || send.isPending || requestApproval.isPending;
  const kind: PackageKind = target.kind === "invoice" ? "INVOICE" : target.kind === "wcc" ? "WCC" : "LOCATION_INVOICE";
  const makePdfs = async (warnings: string[]) => {
    const items = (draft.data?.attachments ?? [])
      .filter((a) => a.documentId != null)
      .map((a) => ({ documentId: Number(a.documentId), filename: a.filename }));
    if (!items.length) throw new Error("No document to attach. Close this window and open it again.");
    setMaking("Making the PDFs…");
    try {
      return await buildAndUpload(kind, items, {
        useEffectiveQuantityOnly: target.kind === "wcc" ? !!target.useEffectiveQuantityOnly : false,
        onStep: setMaking,
        warnings,
      });
    } finally {
      setMaking(null);
    }
  };
  const pdfError = (err: unknown) =>
    err instanceof Error && !(err as { status?: number }).status ? `The PDF could not be made: ${err.message}` : apiErrorMessage(err);

  const handleSend = async () => {
    const warnings: string[] = [];
    try {
      const attachments = await makePdfs(warnings);
      const result = await send.mutateAsync({
        attachments: attachments.map(({ documentId, objectPath }) => ({ documentId, objectPath })),
        mode: mode === "approval" ? "client" : mode,
        to: parseEmailList(toText),
        cc: parseEmailList(ccText),
        userIds,
        subject,
        body,
        markAsSent: mode === "client" && allowMarkAsSent && markAsSent,
      });
      toast({
        title: "Email sent",
        description:
          `Sent to ${result.to.join(", ")}` +
          ([...warnings, ...result.warnings].length ? `. Note: ${[...warnings, ...result.warnings].join("; ")}` : ""),
      });
      onOpenChange(false);
    } catch (err) {
      toast({ title: "Email not sent", description: pdfError(err), variant: "destructive" });
    }
  };

  const handleRequestApproval = async () => {
    const warnings: string[] = [];
    try {
      const attachments = await makePdfs(warnings);
      const res = await requestApproval.mutateAsync({
        attachments: attachments.map(({ documentId, objectPath }) => ({ documentId, objectPath })),
        approverEmail: approverEmail.trim(),
        to: parseEmailList(toText),
        cc: parseEmailList(ccText),
        subject,
        body,
        markAsSent: allowMarkAsSent && markAsSent,
        note: approvalNote,
      });
      toast({
        title: "Sent for approval",
        description:
          `${res.approver?.name ?? approverEmail} has the PDFs. When they approve, open Approvals and click "Approved - send to client".` +
          (warnings.length ? ` Note: ${warnings.join("; ")}` : ""),
      });
      setApprovalNote("");
      onOpenChange(false);
    } catch (err) {
      toast({ title: "Not sent for approval", description: pdfError(err), variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5" /> {title}
          </DialogTitle>
          <DialogDescription>
            {draft.data ? draft.data.clientName : "Preparing email…"}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => setMode(v as EmailMode | "approval")}>
          <TabsList>
            <TabsTrigger value="client">To client</TabsTrigger>
            <TabsTrigger value="internal">Internal (staff)</TabsTrigger>
            <TabsTrigger value="approval">For approval</TabsTrigger>
          </TabsList>
        </Tabs>

        {draft.isLoading ? (
          <div className="space-y-3 py-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : draft.isError ? (
          <p className="text-sm text-destructive py-4">{apiErrorMessage(draft.error)}</p>
        ) : (
          <div className="space-y-4 py-2">
            {mode === "approval" && (
              <div className="rounded-md border p-3 space-y-2">
                <p className="text-sm font-medium flex items-center gap-1">
                  <ShieldCheck className="h-4 w-4" /> Supervisor
                </p>
                <p className="text-xs text-muted-foreground">
                  The PDF package goes to your supervisor now; their reply comes to you. Once they approve,
                  go to Approvals and click "Approved - send to client" (tick many at once).
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    type="email"
                    list="approver-suggestions"
                    placeholder="Supervisor's email"
                    value={approverEmail}
                    onChange={(e) => setApproverEmail(e.target.value)}
                  />
                  <datalist id="approver-suggestions">
                    {users.map((u) => <option key={u.id} value={u.email}>{userDisplayName(u)}</option>)}
                  </datalist>
                  <Input placeholder="Note to supervisor (optional)" value={approvalNote} onChange={(e) => setApprovalNote(e.target.value)} />
                </div>
                <p className="text-sm font-medium pt-2">Email the client gets after approval</p>
              </div>
            )}
            {mode === "client" && !canSendDirect && (
              <p className="text-xs text-amber-600">
                Client emails need your supervisor's approval first. Use the "For approval" tab.
              </p>
            )}
            {mode !== "internal" && draft.data && draft.data.to.length === 0 && (
              <p className="text-xs text-amber-600">
                This client has no saved "To" addresses yet. Type them below, or add them in
                Settings → Email so they fill in next time.
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="email-to">To</Label>
              <Input
                id="email-to"
                value={toText}
                onChange={(e) => setToText(e.target.value)}
                placeholder="name@company.com, other@company.com"
              />
            </div>

            {mode === "internal" && <div className="space-y-2">
              <Label>Add staff</Label>
              <Select
                value=""
                onValueChange={(id) => setUserIds((ids) => (ids.includes(id) ? ids : [...ids, id]))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pick a user to send to" />
                </SelectTrigger>
                <SelectContent>
                  {unpickedUsers.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {userDisplayName(u)} — {u.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {pickedUsers.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {pickedUsers.map((u) => (
                    <Badge key={u.id} variant="secondary" className="gap-1">
                      {userDisplayName(u)}
                      <button
                        type="button"
                        aria-label={`Remove ${userDisplayName(u)}`}
                        onClick={() => setUserIds((ids) => ids.filter((x) => x !== u.id))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>}

            <div className="space-y-2">
              <Label htmlFor="email-cc">CC</Label>
              <Input
                id="email-cc"
                value={ccText}
                onChange={(e) => setCcText(e.target.value)}
                placeholder="Optional"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="email-subject">Subject</Label>
              <Input id="email-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="email-body">Message</Label>
              <Textarea
                id="email-body"
                rows={9}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              {draft.data && draft.data.unknownPlaceholders.length > 0 && (
                <p className="text-xs text-amber-600">
                  The template has placeholders that aren't recognised and were left as typed:{" "}
                  {draft.data.unknownPlaceholders.map((p) => `{{${p}}}`).join(", ")}
                </p>
              )}
            </div>

            {draft.data && (
              <div className="rounded-md border p-3 space-y-1">
                <p className="text-sm font-medium flex items-center gap-1">
                  <Paperclip className="h-4 w-4" /> Attachments
                </p>
                {draft.data.attachments.map((a) => (
                  <p key={a.filename} className="text-sm text-muted-foreground">
                    {a.filename}
                    {a.supportingDocuments.length > 0 &&
                      ` (with ${a.supportingDocuments.length} supporting document${a.supportingDocuments.length === 1 ? "" : "s"})`}
                  </p>
                ))}
              </div>
            )}

            {mode !== "internal" && allowMarkAsSent && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={markAsSent} onCheckedChange={(v) => setMarkAsSent(v === true)} />
                Mark as sent today (sets the due date) if no sent date is recorded yet
              </label>
            )}
          </div>
        )}

        {making && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {making}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          {mode === "approval" && (
            <Button
              onClick={handleRequestApproval}
              disabled={busy || draft.isLoading || !approverEmail.trim() || parseEmailList(toText).length === 0 || !subject.trim()}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
              Send for approval
            </Button>
          )}
          {mode !== "approval" && canSendDirect && <Button
            onClick={handleSend}
            disabled={busy || draft.isLoading || recipientCount === 0 || !subject.trim()}
          >
            {busy ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending…
              </>
            ) : (
              <>
                <Mail className="mr-2 h-4 w-4" /> {mode === "client" ? "Send to client now" : "Send"}
              </>
            )}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
