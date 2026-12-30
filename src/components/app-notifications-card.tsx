// Install the app on this phone or computer, and turn push notifications on or off.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, Loader2, MonitorDown, Send, Share, Smartphone } from "lucide-react";
import { apiErrorMessage, customFetch } from "@/api-client";
import { errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import {
  currentEndpoint, isIos, isStandalone, loadPush, pushSupported, turnOffPush, turnOnPush, useInstall, type PushState,
} from "@/lib/pwa";

const KEY = ["push-state"];
type Digest = { byPush: boolean; byEmail: boolean; hour: number };

export function AppNotificationsCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const install = useInstall();
  const [busy, setBusy] = useState<"" | "on" | "off" | "test" | "events">("");
  const { data, isLoading, isError } = useQuery({ queryKey: KEY, queryFn: loadPush });
  const digest = useQuery({ queryKey: ["my-digest"], queryFn: () => customFetch<Digest>("/api/me/digest") });
  const setDigest = (patch: Partial<Digest>) => run("events", async () => {
    qc.setQueryData(["my-digest"], await customFetch<Digest>("/api/me/digest", { method: "PUT", body: JSON.stringify(patch) }));
  }, "Not saved");
  const thisOn = Boolean(data?.devices.some((d) => d.thisDevice));
  const blocked = pushSupported() && Notification.permission === "denied";
  const set = (s: PushState) => qc.setQueryData(KEY, s);

  const run = async (what: typeof busy, fn: () => Promise<void>, failTitle: string) => {
    setBusy(what);
    try {
      await fn();
    } catch (err) {
      errorDialog({ title: failTitle, message: apiErrorMessage(err) });
    } finally {
      setBusy("");
    }
  };

  const on = () => run("on", async () => {
    set(await turnOnPush(data!.publicKey));
    toast({ title: "Notifications on", description: "This device will get alerts. Send a test to check." });
  }, "Notifications not turned on");

  const off = () => run("off", async () => {
    set(await turnOffPush());
  }, "Notifications not turned off");

  const test = () => run("test", async () => {
    const endpoint = await currentEndpoint();
    await customFetch("/api/push/test", { method: "POST", body: JSON.stringify({ endpoint }) });
    toast({ title: "Test sent", description: "It should appear on this device in a few seconds." });
  }, "Test not sent");

  const toggleEvent = (key: string, checked: boolean) => run("events", async () => {
    const onKeys = (data?.events ?? []).filter((e) => (e.key === key ? checked : e.on)).map((e) => e.key);
    const endpoint = await currentEndpoint();
    set(await customFetch<PushState>(`/api/push/events${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ""}`, {
      method: "PUT", body: JSON.stringify({ on: onKeys }),
    }));
  }, "Not saved");

  const removeDevice = (id: number) => run("off", async () => {
    set(await customFetch<PushState>("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ id }) }));
  }, "Not removed");

  return (
    <Card id="app" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Smartphone className="h-5 w-5" /> App and notifications</CardTitle>
        <CardDescription>Put the app on your phone or computer like any other app, and get alerts when something needs you.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* install */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
          <div className="min-w-0">
            <p className="font-medium">Install on this device</p>
            <p className="text-sm text-muted-foreground">
              {install.installed
                ? "Installed. You are using the app now."
                : install.canPrompt
                  ? "Adds Uniterm Invoice to your home screen or desktop. It opens in its own window."
                  : install.iosManual
                    ? "On iPhone or iPad: tap Share, then Add to Home Screen."
                    : "Open this page in Chrome or Edge to install, or use your browser menu: Install app / Add to Home screen."}
            </p>
          </div>
          {install.installed ? (
            <Badge variant="secondary">Installed</Badge>
          ) : install.canPrompt ? (
            <Button onClick={() => void install.install()}><MonitorDown className="mr-2 h-4 w-4" /> Install the app</Button>
          ) : install.iosManual ? (
            <Share className="h-5 w-5 text-muted-foreground" aria-hidden />
          ) : null}
        </div>

        {/* notifications on this device */}
        <div className="space-y-4 rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">Notifications on this device</p>
              <p className="text-sm text-muted-foreground">
                {!pushSupported()
                  ? isIos() && !isStandalone()
                    ? "On iPhone or iPad, install the app first (Share, then Add to Home Screen) and open it from there."
                    : "This browser can't show notifications."
                  : blocked
                    ? "Blocked for this site. Allow notifications in the browser's site settings, then come back."
                    : thisOn
                      ? "On. Alerts arrive even when the app is closed."
                      : "Off."}
              </p>
            </div>
            {isLoading ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : isError ? (
              <span className="text-sm text-destructive">Could not load</span>
            ) : thisOn ? (
              <div className="flex gap-2">
                <Button variant="outline" onClick={test} disabled={!!busy}>
                  {busy === "test" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Send a test
                </Button>
                <Button variant="outline" onClick={off} disabled={!!busy}>
                  {busy === "off" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <BellOff className="mr-2 h-4 w-4" />} Turn off
                </Button>
              </div>
            ) : (
              <Button onClick={on} disabled={!!busy || !pushSupported() || blocked}>
                {busy === "on" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Bell className="mr-2 h-4 w-4" />} Turn on
              </Button>
            )}
          </div>

          {data && (thisOn || data.devices.length > 0) && (
            <fieldset className="space-y-2 border-t pt-4" disabled={busy === "events"}>
              <legend className="mb-2 text-sm font-medium">Tell me when</legend>
              {data.events.map((e) => (
                <label key={e.key} className="flex cursor-pointer items-start gap-3 text-sm">
                  <Checkbox checked={e.on} onCheckedChange={(v) => toggleEvent(e.key, v === true)} className="mt-0.5" />
                  <span>{e.label}</span>
                </label>
              ))}
            </fieldset>
          )}
        </div>

        {/* daily digest */}
        <div className="space-y-2 rounded-lg border p-4">
          <p className="font-medium">Daily digest</p>
          <p className="text-sm text-muted-foreground">
            A morning summary{digest.data ? ` at ${String(digest.data.hour).padStart(2, "0")}:00` : ""}: what became overdue,
            approvals waiting for you, SAP sends to check, and what needs attention.
          </p>
          {digest.data && (
            <div className="flex flex-wrap gap-5 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={digest.data.byEmail} disabled={!!busy} onCheckedChange={(v) => setDigest({ byEmail: v === true })} />
                By email
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={digest.data.byPush} disabled={!!busy} onCheckedChange={(v) => setDigest({ byPush: v === true })} />
                As a notification{!data?.devices.length ? " (turn notifications on above first)" : ""}
              </label>
            </div>
          )}
        </div>

        {data && data.devices.some((d) => !d.thisDevice) && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Your other devices with notifications on</p>
            {data.devices.filter((d) => !d.thisDevice).map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{d.device}</p>
                  <p className="text-xs text-muted-foreground">Since {new Date(d.createdAt).toLocaleDateString()}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => removeDevice(d.id)} disabled={!!busy}>Turn off</Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
