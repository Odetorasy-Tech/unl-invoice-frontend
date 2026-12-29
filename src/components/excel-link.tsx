// "Excel" download of a list, made by the server (?format=xlsx on the list's own endpoint).
import { FileSpreadsheet } from "lucide-react";
import { apiUrl } from "@/api-client/custom-fetch";
import { Button } from "@/components/ui/button";

export function ExcelLink({ path, label = "Excel", className }: { path: string; label?: string; className?: string }) {
  const clean = path.replace(/[?&]$/, "");
  const url = apiUrl(clean + (clean.includes("?") ? "&" : "?") + "format=xlsx");
  return (
    <Button asChild variant="outline" className={className ?? "gap-2"}>
      <a href={url} download>
        <FileSpreadsheet className="h-4 w-4" /> {label}
      </a>
    </Button>
  );
}
