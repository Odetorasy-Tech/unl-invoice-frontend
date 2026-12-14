import { useEffect, useMemo, useRef, useState } from "react";
import {
  apiErrorMessage,
  parseEmailList,
  useDeleteEmailTemplate,
  useEmailPlaceholders,
  useEmailSettings,
  useEmailTemplates,
  useListClients,
  useSaveEmailTemplate,
  useUpdateEmailSettings,
  type EmailDocumentType,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

const DOC_TYPES: { value: EmailDocumentType; label: string }[] = [
  { value: "INVOICE", label: "Invoice" },
  { value: "LOCATION_INVOICE", label: "Location invoice (sent as a batch)" },
  { value: "WCC", label: "WCC" },
  { value: "REMINDER", label: "Overdue reminder (to clients)" },
];

function GeneralSettings() {
  const { data, isLoading } = useEmailSettings();
  const update = useUpdateEmailSettings();
  const { toast } = useToast();
  const [cc, setCc] = useState("");
  const [replyTo, setReplyTo] = useState("");

  useEffect(() => {
    if (!data) return;
    setCc(data.generalCc.join(", "));
    setReplyTo(data.replyTo ?? "");
  }, [data]);

  if (isLoading) return <Skeleton className="h-40 w-full rounded-2xl" />;

  const save = async () => {
    try {
      await update.mutateAsync({ generalCc: parseEmailList(cc), replyTo: replyTo.trim() || null });
      toast({ title: "Email settings saved" });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  return (
    <div className="bg-card border rounded-2xl p-6 space-y-4">
      <div>
        <h3 className="font-semibold">General</h3>
        <p className="text-sm text-muted-foreground">
          Each client's "To" addresses are set on the client (Settings → Clients).
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="general-cc">General CC</Label>
        <Input
          id="general-cc"
          value={cc}
          onChange={(e) => setCc(e.target.value)}
          placeholder="accounts@uniterm.com, md@uniterm.com"
        />
        <p className="text-xs text-muted-foreground">
          Copied on every document sent to a client. You can still remove it before sending.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="reply-to">Reply-to (optional)</Label>
        <Input
          id="reply-to"
          value={replyTo}
          onChange={(e) => setReplyTo(e.target.value)}
          placeholder="Where client replies should go, if not the sending mailbox"
        />
      </div>
      <Button onClick={save} disabled={update.isPending}>
        {update.isPending ? "Saving..." : "Save"}
      </Button>
    </div>
  );
}

function Templates() {
  const { data: templates = [], isLoading } = useEmailTemplates();
  const { data: placeholders } = useEmailPlaceholders();
  const { data: clientsData } = useListClients();
  const clients = Array.isArray(clientsData) ? clientsData : [];
  const save = useSaveEmailTemplate();
  const remove = useDeleteEmailTemplate();
  const { toast } = useToast();

  const [scope, setScope] = useState<string>("default"); // "default" or a client id
  const [docType, setDocType] = useState<EmailDocumentType>("INVOICE");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const clientId = scope === "default" ? null : Number(scope);
  const own = useMemo(
    () => templates.find((t) => t.documentType === docType && t.clientId === clientId),
    [templates, docType, clientId],
  );
  const fallback = useMemo(
    () => templates.find((t) => t.documentType === docType && t.clientId === null),
    [templates, docType],
  );

  // Load the client's own template, or start from the default one.
  useEffect(() => {
    const source = own ?? fallback;
    setSubject(source?.subject ?? "");
    setBody(source?.body ?? "");
  }, [own, fallback]);

  if (isLoading) return <Skeleton className="h-64 w-full rounded-2xl" />;

  const insert = (name: string) => {
    const token = `{{${name}}}`;
    const el = bodyRef.current;
    if (!el) {
      setBody((b) => b + token);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSave = async () => {
    if (!subject.trim() || !body.trim()) {
      toast({ title: "Subject and message are required", variant: "destructive" });
      return;
    }
    try {
      const saved = await save.mutateAsync({ id: own?.id, clientId, documentType: docType, subject, body });
      toast({
        title: "Template saved",
        description: saved.unknownPlaceholders.length
          ? `Not recognised (will be left as typed): ${saved.unknownPlaceholders.map((p) => `{{${p}}}`).join(", ")}`
          : undefined,
      });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const handleReset = async () => {
    if (!own || own.clientId === null) return;
    try {
      await remove.mutateAsync(own.id);
      toast({ title: "Now using the default template for this client" });
    } catch (err) {
      toast({ title: "Not removed", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const available = placeholders?.[docType] ?? [];

  return (
    <div className="bg-card border rounded-2xl p-6 space-y-4">
      <div>
        <h3 className="font-semibold">Email templates</h3>
        <p className="text-sm text-muted-foreground">
          Write the subject and message once; values in curly braces are filled in when you send.
          A client without its own template uses the default.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Client</Label>
          <Select value={scope} onValueChange={setScope}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">Default (all clients)</SelectItem>
              {clients.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.code} — {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Document</Label>
          <Select value={docType} onValueChange={(v) => setDocType(v as EmailDocumentType)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOC_TYPES.map((d) => (
                <SelectItem key={d.value} value={d.value}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {clientId !== null && (
        <p className="text-xs">
          {own ? (
            <Badge variant="secondary">This client has its own template</Badge>
          ) : (
            <Badge variant="outline">Using the default — saving creates this client's own copy</Badge>
          )}
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="tpl-subject">Subject</Label>
        <Input id="tpl-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tpl-body">Message</Label>
        <Textarea id="tpl-body" ref={bodyRef} rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Insert a value (click to add at the cursor)</Label>
        <div className="flex flex-wrap gap-2">
          {available.map((p) => (
            <button
              key={p.name}
              type="button"
              title={p.description}
              onClick={() => insert(p.name)}
              className="rounded-md border px-2 py-1 text-xs font-mono hover:bg-muted"
            >
              {`{{${p.name}}}`}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-2">
        <Button onClick={handleSave} disabled={save.isPending}>
          {save.isPending ? "Saving..." : "Save template"}
        </Button>
        {own && own.clientId !== null && (
          <Button variant="outline" onClick={handleReset} disabled={remove.isPending}>
            Use default instead
          </Button>
        )}
      </div>
    </div>
  );
}

export function EmailTab() {
  return (
    <div className="space-y-6">
      <GeneralSettings />
      <Templates />
    </div>
  );
}
