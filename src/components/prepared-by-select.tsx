import { useMemo } from "react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCurrentUser, useListUsers } from "@/api-client";
import { userDisplayName } from "@/lib/prepared-by";

const SELF = "__self__"; // Radix Select can't use "" as an item value

interface Props {
  /** "" = default to the logged-in user (preparedByPayload sends null) */
  value: string;
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function PreparedBySelect({ value, onChange, label = "Prepared By", disabled, className }: Props) {
  const { data: me } = useCurrentUser();
  const { data: usersData } = useListUsers();
  const meName = userDisplayName(me?.user);

  const options = useMemo(() => {
    const names = (Array.isArray(usersData) ? usersData : [])
      .map((u) => userDisplayName(u))
      .filter((n) => n && n !== meName);
    // Keep a previously saved name selectable even if that user isn't listed.
    if (value && value !== meName && !names.includes(value)) names.push(value);
    return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
  }, [usersData, meName, value]);

  return (
    <div className={className}>
      <Label>{label}</Label>
      <Select
        value={!value || value === meName ? SELF : value}
        onValueChange={(v) => onChange(v === SELF ? "" : v)}
        disabled={disabled}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SELF}>{meName ? `${meName} (you)` : "Me (default)"}</SelectItem>
          {options.map((n) => (
            <SelectItem key={n} value={n}>{n}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}