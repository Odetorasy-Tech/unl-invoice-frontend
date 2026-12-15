// Scheduled jobs: Monday report, overdue reminders, weekly SAP batch.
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

type Form = Omit<AutomationSettings, "schedule" | "weeklyReportRecipients" | "sapBatchRecipients"> & {
  weeklyReportRecipients: string;
  sapBatchRecipients: string;
};

type EnabledKey = "weeklyReportEnabled" | "remindersEnabled" | "weeklySapEnabled";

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
      <Button onClick={save} disabled={update.isPending}>Save</Button>
    </div>
  );
}
