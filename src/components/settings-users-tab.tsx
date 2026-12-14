// Users & roles (admins only).
import { useState } from "react";
import {
  ROLES,
  apiErrorMessage,
  useAdminUsers,
  useCreateUser,
  useCurrentUser,
  useResetUser,
  useUpdateUser,
  type AdminUser,
  type Role,
} from "@/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Plus } from "lucide-react";

function RoleSelect({ value, onChange, disabled }: { value: Role; onChange: (r: Role) => void; disabled?: boolean }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Role)} disabled={disabled}>
      <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
      <SelectContent>
        {ROLES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function TempPassword({ value, onClose }: { value: { email: string; password: string } | null; onClose: () => void }) {
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Temporary password</DialogTitle>
          <DialogDescription>
            Give this to {value?.email} privately. It is shown only once. They sign in with it,
            set up two-factor, then change it in My Profile.
          </DialogDescription>
        </DialogHeader>
        <Input readOnly value={value?.password ?? ""} className="font-mono" onFocus={(e) => e.target.select()} />
        <DialogFooter>
          <Button onClick={() => { void navigator.clipboard?.writeText(value?.password ?? ""); }}>Copy</Button>
          <Button variant="outline" onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UsersTab() {
  const { data, isLoading } = useAdminUsers();
  const { data: me } = useCurrentUser();
  const create = useCreateUser();
  const update = useUpdateUser();
  const reset = useResetUser();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ email: "", firstName: "", lastName: "", position: "", role: "PREPARER" as Role });
  const [temp, setTemp] = useState<{ email: string; password: string } | null>(null);
  const [resetting, setResetting] = useState<AdminUser | null>(null);
  const [resetMfa, setResetMfa] = useState(false);

  const changeRole = async (u: AdminUser, role: Role) => {
    try {
      await update.mutateAsync({ id: u.id, data: { role } });
      toast({ title: `${u.email} is now ${ROLES.find((r) => r.value === role)?.label}` });
    } catch (err) {
      toast({ title: "Not changed", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const add = async () => {
    try {
      const res = await create.mutateAsync({ ...form, position: form.position || undefined });
      setAdding(false);
      setForm({ email: "", firstName: "", lastName: "", position: "", role: "PREPARER" });
      setTemp({ email: res.user.email, password: res.temporaryPassword });
    } catch (err) {
      toast({ title: "Not added", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  const doReset = async () => {
    if (!resetting) return;
    try {
      const res = await reset.mutateAsync({ id: resetting.id, resetMfa });
      setTemp({ email: resetting.email, password: res.temporaryPassword });
      setResetting(null);
      setResetMfa(false);
    } catch (err) {
      toast({ title: "Not reset", description: apiErrorMessage(err), variant: "destructive" });
    }
  };

  if (isLoading) return <Skeleton className="h-48 w-full rounded-2xl" />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1 text-sm text-muted-foreground">
          {ROLES.map((r) => <div key={r.value}><span className="font-medium text-foreground">{r.label}:</span> {r.help}</div>)}
        </div>
        <Button onClick={() => setAdding(true)}><Plus className="mr-2 h-4 w-4" />Add user</Button>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Position</TableHead>
            <TableHead>Two-factor</TableHead>
            <TableHead>Role</TableHead>
            <TableHead />
          </TableRow></TableHeader>
          <TableBody>
            {(data ?? []).map((u) => (
              <TableRow key={u.id}>
                <TableCell>{[u.firstName, u.lastName].filter(Boolean).join(" ") || "—"}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>{u.position || ""}</TableCell>
                <TableCell>{u.mfaEnabled ? <Badge variant="secondary">On</Badge> : <Badge variant="outline">Not set</Badge>}</TableCell>
                <TableCell>
                  <RoleSelect
                    value={(u.role ?? "VIEWER") as Role}
                    onChange={(r) => changeRole(u, r)}
                    disabled={update.isPending || u.id === me?.user?.id}
                  />
                </TableCell>
                <TableCell>
                  {u.id !== me?.user?.id && (
                    <Button size="sm" variant="ghost" onClick={() => setResetting(u)}>Reset password</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">You cannot change your own role. There must always be at least one admin.</p>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add user</DialogTitle></DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label>First name</Label>
                <Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></div>
              <div className="space-y-1"><Label>Last name</Label>
                <Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
            </div>
            <div className="space-y-1"><Label>Email</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div className="space-y-1"><Label>Position</Label>
              <Input value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} placeholder="Optional" /></div>
            <div className="space-y-1"><Label>Role</Label>
              <RoleSelect value={form.role} onChange={(role) => setForm({ ...form, role })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button>
            <Button onClick={add} disabled={create.isPending || !form.email || !form.firstName || !form.lastName}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!resetting} onOpenChange={(o) => !o && setResetting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset password for {resetting?.email}</DialogTitle>
            <DialogDescription>They are signed out everywhere and get a new temporary password.</DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={resetMfa} onCheckedChange={(v) => setResetMfa(v === true)} />
            Also reset two-factor (lost phone)
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={doReset} disabled={reset.isPending}>Reset</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TempPassword value={temp} onClose={() => setTemp(null)} />
    </div>
  );
}
