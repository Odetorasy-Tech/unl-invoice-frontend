import { useEffect, useMemo, useRef, useState } from "react";
import {
  apiErrorMessage,
  parseEmailList,
  useDeleteEmailTemplate,
  useEmailPlaceholders,
  useEmailSettings,
  useSendTestEmail,
  useMicrosoftStatus,
  useConnectMicrosoft,
  useDisconnectMicrosoft,
  type EmailProvider,
  useEmailTemplates,
  useListClients,
  useListLocations,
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
import { Switch } from "@/components/ui/switch";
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
  { value: "PROFORMA", label: "Pro forma invoice" },
  { value: "LOCATION_INVOICE", label: "Location invoice (sent as a batch)" },
  { value: "WCC", label: "WCC" },
  { value: "REMINDER", label: "Overdue reminder (to clients)" },
  { value: "STATEMENT", label: "Statement of account / ageing" },
  { value: "PAYMENT_ADVICE", label: "Request for payment advice" },
];

function OutlookConnection() {
  const { data } = useMicrosoftStatus();
  const connect = useConnectMicrosoft();
  const disconnect = useDisconnectMicrosoft();
  const { toast } = useToast();

  // Coming back from Microsoft: ?microsoft=connected|error&message=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("microsoft");
    if (!result) return;
    const message = params.get("message") || "";
    if (result === "connected") toast({ title: "Outlook connected", description: message });
    else toast({ title: "Outlook not connected", description: message, variant: "destructive" });
    window.history.replaceState(null, "", window.location.pathname);
  }, [toast]);

  if (!data) return null;
  return (
    <div className="border-t pt-4 space-y-2">
      <Label>My Outlook</Label>
      {!data.appConfigured ? (
        <p className="text-sm text-muted-foreground">Not set up on the server yet.</p>
      ) : data.connected ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            Connected: <span className="font-medium">{data.displayName ? `${data.displayName} <${data.email}>` : data.email}</span>
          </span>
          <Button variant="outline" size="sm" onClick={() => connect.mutate()} disabled={connect.isPending}>Reconnect</Button>
          <Button variant="ghost" size="sm" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>Disconnect</Button>
          {data.lastError && <p className="w-full text-destructive">Last problem: {data.lastError}</p>}
        </div>
      ) : (
        <div className="space-y-1">
          <Button
            onClick={() => connect.mutate(undefined, {
              onError: (err) => toast({ title: "Could not start", description: apiErrorMessage(err), variant: "destructive" }),
            })}
            disabled={connect.isPending}
          >
            Connect my Outlook
          </Button>
          <p className="text-xs text-muted-foreground">
            You sign in to Microsoft once. The app can then send only as you. Then pick "My Outlook" above.
          </p>
        </div>
      )}
    </div>
  );
}

function ProviderSettings() {
  const { data, isLoading } = useEmailSettings();
  const update = useUpdateEmailSettings();
  const test = useSendTestEmail();
  const { toast } = useToast();
  const [provider, setProvider] = useState<string>("");
  const [fallback, setFallback] = useState<string>("none");
  const [testTo, setTestTo] = useState("");
  const [testWith, setTestWith] = useState<string>("current");

  useEffect(() => {
    if (!data) return;
    setProvider(data.provider || data.defaultProvider || "turbify");
    setFallback(data.fallbackProvider || "none");
  }, [data]);

  if (isLoading || !data) return <Skeleton className="h-40 w-full rounded-2xl" />;
  const providers = data.providers ?? [];
  if (!providers.length)
    return (
      <div className="bg-card border rounded-2xl p-6 text-sm text-muted-foreground">
        Sending provider: the server is on an older version. Update the backend and refresh this page.
      </div>
    );
  const label = (v: string) => providers.find((p) => p.value === v)?.label ?? v;

  const save = async () => {
    try {
      await update.mutateAsync({
        provider: provider as EmailProvider,
        fallbackProvider: fallback === "none" ? "" : (fallback as EmailProvider),
      });
      toast({ title: "Email provider saved" });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const sendTest = async () => {
    try {
      const r = await test.mutateAsync({
        to: testTo.trim(),
        provider: testWith === "current" ? undefined : (testWith as EmailProvider),
      });
      toast({ title: `Test sent with ${r.providerLabel}`, description: "Check the inbox (and spam)." });
    } catch (err) {
      toast({ title: "Test failed", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const options = (allowNone: boolean) => (
    <SelectContent>
      {allowNone && <SelectItem value="none">None</SelectItem>}
      {providers.map((p) => (
        <SelectItem key={p.value} value={p.value} disabled={!p.configured}>
          {p.label}{p.configured ? "" : " (not set up)"}
        </SelectItem>
      ))}
    </SelectContent>
  );

  return (
    <div className="bg-card border rounded-2xl p-6 space-y-4">
      <div>
        <h3 className="font-semibold">Sending provider</h3>
        <p className="text-sm text-muted-foreground">
          Which mailbox service sends the emails. If the main one fails, the backup is tried once.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Main</Label>
          <Select value={provider} onValueChange={setProvider}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            {options(false)}
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Backup</Label>
          <Select value={fallback} onValueChange={setFallback}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            {options(true)}
          </Select>
        </div>
      </div>
      <Button onClick={save} disabled={update.isPending}>{update.isPending ? "Saving..." : "Save"}</Button>

      <OutlookConnection />

      <div className="border-t pt-4 space-y-2">
        <Label>Send a test email</Label>
        <div className="flex flex-wrap gap-2">
          <Input className="max-w-xs" type="email" placeholder="you@uniterm.com" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
          <Select value={testWith} onValueChange={setTestWith}>
            <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="current">Main, then backup ({label(provider)})</SelectItem>
              {providers.filter((p) => p.configured).map((p) => (
                <SelectItem key={p.value} value={p.value}>Only {p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={sendTest} disabled={test.isPending || !testTo.trim()}>
            {test.isPending ? "Sending..." : "Send test"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function GeneralSettings() {
  const { data, isLoading } = useEmailSettings();
  const update = useUpdateEmailSettings();
  const { toast } = useToast();
  const [cc, setCc] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [approverEmail, setApproverEmail] = useState("");

  useEffect(() => {
    if (!data) return;
    setCc(data.generalCc.join(", "));
    setReplyTo(data.replyTo ?? "");
    setApprovalRequired(!!data.approvalRequired);
    setApproverEmail(data.defaultApproverEmail || "");
  }, [data]);

  if (isLoading) return <Skeleton className="h-40 w-full rounded-2xl" />;

  const save = async () => {
    try {
      await update.mutateAsync({
        generalCc: parseEmailList(cc),
        replyTo: replyTo.trim() || null,
        approvalRequired,
        defaultApproverEmail: approverEmail.trim(),
      });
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
      <div className="space-y-3 rounded-md border p-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label>Supervisor approval for client emails</Label>
            <p className="text-xs text-muted-foreground">
              When on, client emails first go to the supervisor as "Send for approval"; after they approve
              (by reply or in person), send them from the Approvals page. Approvers and admins can still send straight away.
            </p>
          </div>
          <Switch checked={approvalRequired} onCheckedChange={setApprovalRequired} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Supervisor's email (filled in automatically)</Label>
          <Input className="max-w-sm" type="email" value={approverEmail} onChange={(e) => setApproverEmail(e.target.value)} placeholder="supervisor@company.com" />
        </div>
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
  // WCC and location invoice templates can also be set per location of the client
  const [locScope, setLocScope] = useState<string>("all"); // "all" or a location id
  const perLocation = clientId !== null && (docType === "WCC" || docType === "LOCATION_INVOICE");
  const { data: locationsData } = useListLocations(
    { clientId: clientId ?? undefined },
    { query: { queryKey: ["locations", clientId], enabled: perLocation } },
  );
  const locations = Array.isArray(locationsData) ? locationsData : [];
  const locationId = perLocation && locScope !== "all" ? Number(locScope) : null;
  useEffect(() => setLocScope("all"), [clientId, docType]);

  const clientOwn = useMemo(
    () => templates.find((t) => t.documentType === docType && t.clientId === clientId && !t.locationId),
    [templates, docType, clientId],
  );
  const own = useMemo(
    () =>
      locationId
        ? templates.find((t) => t.documentType === docType && t.locationId === locationId)
        : clientOwn,
    [templates, docType, locationId, clientOwn],
  );
  const defaultTpl = useMemo(
    () => templates.find((t) => t.documentType === docType && t.clientId === null),
    [templates, docType],
  );
  // a location without its own template uses the client's, then the default
  const fallback = locationId ? clientOwn ?? defaultTpl : defaultTpl;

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
      const saved = await save.mutateAsync({ id: own?.id, clientId, locationId, documentType: docType, subject, body });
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
      toast({ title: locationId ? "This location now uses the client's template" : "Now using the default template for this client" });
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
          Every client needs its own saved template before any email goes to them. The default is only a starting
          point: pick the client, check the wording, save. WCC and location invoice templates can also be set per
          location.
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

      {perLocation && (
        <div className="space-y-1 sm:w-1/2">
          <Label className="text-xs">Location</Label>
          <Select value={locScope} onValueChange={setLocScope}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All locations of this client</SelectItem>
              {locations.map((l) => (
                <SelectItem key={l.id} value={String(l.id)}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {clientId !== null && (
        <p className="text-xs">
          {locationId ? (
            own ? (
              <Badge variant="secondary">This location has its own template</Badge>
            ) : (
              <Badge variant="outline">
                {clientOwn
                  ? "Using the client's template — saving creates this location's own copy"
                  : "Nothing saved yet for this client — emails can't be sent until you save one"}
              </Badge>
            )
          ) : own ? (
            <Badge variant="secondary">This client has its own template</Badge>
          ) : (
            <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
              Not saved for this client yet — no email of this kind goes to them until you check the wording and save.
              The text below is the default, as a starting point.
            </Badge>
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
            {locationId ? "Use the client's template instead" : "Use default instead"}
          </Button>
        )}
      </div>
    </div>
  );
}

export function EmailTab() {
  return (
    <div className="space-y-6">
      <ProviderSettings />
      <GeneralSettings />
      <Templates />
    </div>
  );
}
