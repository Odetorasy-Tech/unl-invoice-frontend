// Where you are logged in. Log out a lost or shared device from here.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, Loader2, LogOut } from "lucide-react";
import { apiErrorMessage, customFetch } from "@/api-client";
import { confirmDialog, errorDialog } from "@/components/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type SessionRow = { id: string; userAgent: string | null; ipAddress: string | null; expiresAt: string; isCurrent: boolean };

function device(ua: string | null): string {
  if (!ua) return "Unknown device";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android"
    : /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Linux/.test(ua) ? "Linux" : "Other";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

export function SessionsCard() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({
    queryKey: ["auth-sessions"],
    queryFn: () => customFetch<SessionRow[]>("/api/auth/sessions"),
  });

  const logOut = async (s: SessionRow) => {
    const ok = await confirmDialog({
      title: "Log out this device?",
      description: `${device(s.userAgent)} will need to log in again.`,
      confirmText: "Log out",
      destructive: true,
    });
    if (!ok) return;
    try {
      await customFetch(`/api/auth/sessions/${encodeURIComponent(s.id)}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["auth-sessions"] });
    } catch (err) {
      errorDialog({ title: "Not logged out", message: apiErrorMessage(err) });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Laptop className="h-5 w-5" /> Where you are logged in</CardTitle>
        <CardDescription>A login ends after 12 hours without use. Log out any device you don't recognise.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {isLoading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        {data.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
            <div>
              <p className="font-medium">
                {device(s.userAgent)} {s.isCurrent && <Badge variant="secondary" className="ml-1">This device</Badge>}
              </p>
              <p className="text-xs text-muted-foreground">{s.ipAddress || "address unknown"}</p>
            </div>
            {!s.isCurrent && (
              <Button variant="outline" size="sm" onClick={() => logOut(s)}>
                <LogOut className="mr-1 h-4 w-4" /> Log out
              </Button>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
