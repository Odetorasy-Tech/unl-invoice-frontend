// Scheduled jobs: Monday report, overdue reminders, weekly SAP batch, weekly client statements, daily digest.
import { confirmDialog } from "@/components/feedback";
import { useEffect, useState, type ReactNode } from "react";
import {
  apiErrorMessage,
  parseEmailList,
  useAutomationSettings,
  useRunJob,
  useUpdateAutomationSettings,
  type AutomationSettings,
  type JobName,
} from "@/api-client";
import { useListClients } from "@/api-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourText = (h: number) => `${String(h).padStart(2, "0")}:00`;

type Form = Omit<AutomationSettings, "schedule" | "weeklyReportRecipients" | "sapBatchRecipients"> & {
  weeklyReportRecipients: string;
  sapBatchRecipients: string;
};

type EnabledKey = "weeklyReportEnabled" | "remindersEnabled" | "weeklySapEnabled" | "statementsEnabled";

// Defined outside AutomationsTab so inputs inside keep focus while typing.
function JobCard({
  title, desc, schedule, enabled, onEnabled, onRun, running, children,
}: {
  title: string; desc: string; schedule: string; enabled: boolean;
  onEnabled: (v: boolean) => void; onRun: () => void; running: boolean; children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">{title}</CardTitle>
          <CardDescription>{desc} · {schedule}</CardDescription>
        </div>
        <Switch checked={enabled} onCheckedChange={onEnabled} />
      </CardHeader>
      <CardContent className="space-y-3">
        {children}
        <Button variant="outline" size="sm" onClick={onRun} disabled={running}>Run now</Button>
      </CardContent>
    </Card>
  );
}

export function AutomationsTab() {
  const { data, isLoading } = useAutomationSettings();
  const update = useUpdateAutomationSettings();
  const runJob = useRunJob();
  const { toast } = useToast();
  const [form, setForm] = useState<Form | null>(null);
  const { data: clientsData } = useListClients();
  const clients = (Array.isArray(clientsData) ? clientsData : []).slice().sort((a, b) => a.code.localeCompare(b.code));

  useEffect(() => {
    if (data)
      setForm({
        ...data,
        weeklyReportRecipients: data.weeklyReportRecipients.join(", "),
        sapBatchRecipients: data.sapBatchRecipients.join(", "),
      });
  }, [data]);

  if (isLoading || !form || !data) return <Skeleton className="h-64 w-full rounded-2xl" />;

  const save = async () => {
    try {
      await update.mutateAsync({
        remindersEnabled: form.remindersEnabled,
        reminderMinDaysOverdue: Math.max(0, Number(form.reminderMinDaysOverdue) || 0),
        weeklyReportEnabled: form.weeklyReportEnabled,
        weeklyReportRecipients: parseEmailList(form.weeklyReportRecipients),
        weeklySapEnabled: form.weeklySapEnabled,
        sapBatchRecipients: parseEmailList(form.sapBatchRecipients),
        digestHour: form.digestHour,
        statementsEnabled: form.statementsEnabled,
        statementsWeekday: form.statementsWeekday,
        statementsHour: form.statementsHour,
        statementsClientIds: form.statementsClientIds,
      });
      toast({ title: "Automations saved" });
    } catch (err) {
      toast({ title: "Not saved", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const run = async (job: JobName, label: string) => {
    if (!(await confirmDialog({ title: `Run "${label}" now?`, description: "Emails go out straight away.", confirmText: "Run now" }))) return;
    try {
      const res = await runJob.mutateAsync(job);
      toast({ title: `${label}: done`, description: JSON.stringify(res).slice(0, 300) });
    } catch (err) {
      toast({ title: `${label} failed`, description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const job = (key: EnabledKey, name: JobName, title: string) => ({
    title,
    schedule: data.schedule[name],
    enabled: form[key],
    onEnabled: (v: boolean) => setForm({ ...form, [key]: v }),
    onRun: () => run(name, title),
    running: runJob.isPending,
  });

  return (
    <div className="space-y-4">
      <JobCard {...job("weeklyReportEnabled", "weekly-report", "Monday report")} desc="Last week's sent, paid and outstanding invoices, as Excel">
        <div className="space-y-1">
          <Label className="text-xs">Send to (comma separated)</Label>
          <Input value={form.weeklyReportRecipients} onChange={(e) => setForm({ ...form, weeklyReportRecipients: e.target.value })} />
        </div>
      </JobCard>
      <JobCard {...job("remindersEnabled", "reminders", "Overdue reminders")} desc="One email per client with overdue invoices (clients with reminders on)">
        <div className="space-y-1">
          <Label className="text-xs">Remind when at least this many days overdue</Label>
          <Input
            type="number"
            min={0}
            className="w-32"
            value={form.reminderMinDaysOverdue}
            onChange={(e) => setForm({ ...form, reminderMinDaysOverdue: Number(e.target.value) })}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Wording: Settings → Email → template "Overdue reminder". Per-client on/off and "To": Settings → Clients.
        </p>
      </JobCard>
      <JobCard {...job("weeklySapEnabled", "weekly-sap", "Weekly SAP batch")} desc="Zip of sales-order upload files for every invoice not yet posted">
        <div className="space-y-1">
          <Label className="text-xs">Send to (comma separated)</Label>
          <Input value={form.sapBatchRecipients} onChange={(e) => setForm({ ...form, sapBatchRecipients: e.target.value })} />
        </div>
      </JobCard>
      <JobCard {...job("statementsEnabled", "statements", "Weekly client statements")} desc="Statement of account (PDF and Excel) to each ticked client that owes money">
        <div className="flex flex-wrap gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Day</Label>
            <Select value={String(form.statementsWeekday)} onValueChange={(v) => setForm({ ...form, statementsWeekday: Number(v) })}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>{WEEKDAYS.map((d, i) => <SelectItem key={d} value={String(i)}>{d}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Time (Lagos)</Label>
            <Select value={String(form.statementsHour)} onValueChange={(v) => setForm({ ...form, statementsHour: Number(v) })}>
              <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
              <SelectContent>{HOURS.map((h) => <SelectItem key={h} value={String(h)}>{hourText(h)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Send to these clients ({form.statementsClientIds.length} ticked)</Label>
          <div className="grid max-h-56 gap-1.5 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
            {clients.map((c) => {
              const on = form.statementsClientIds.includes(c.id);
              return (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={on}
                    onCheckedChange={(v) => setForm({
                      ...form,
                      statementsClientIds: v === true ? [...form.statementsClientIds, c.id] : form.statementsClientIds.filter((x) => x !== c.id),
                    })}
                  />
                  <span className="truncate">{c.code} — {c.name}</span>
                </label>
              );
            })}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Wording: Settings → Email → each client's "Statement" template (a client without one is skipped). Addresses: Settings → Clients → Email, statement addresses.
        </p>
      </JobCard>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily digest</CardTitle>
          <CardDescription>A morning summary for each person who turns it on in My profile · {data.schedule.digest}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Time (Lagos)</Label>
            <Select value={String(form.digestHour)} onValueChange={(v) => setForm({ ...form, digestHour: Number(v) })}>
              <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
              <SelectContent>{HOURS.map((h) => <SelectItem key={h} value={String(h)}>{hourText(h)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button variant="outline" size="sm" onClick={() => run("digest", "Daily digest")} disabled={runJob.isPending}>Send now</Button>
        </CardContent>
      </Card>

      <Button onClick={save} disabled={update.isPending}>Save</Button>
    </div>
  );
}
