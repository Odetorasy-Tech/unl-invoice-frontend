import { DocSizeBadge } from "@/components/doc-size-badge";
import { useRef, useState } from "react";
import { UPLOAD_ACCEPT, splitAllowed, NOT_ALLOWED_MESSAGE, isAllowedFile } from "@/lib/allowed-files";
import { ArrowDown, ArrowUp, Eye, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { fetchDocBytes } from "@/lib/package-download";

export interface SupportingDoc {
  id: number;
  filename: string;
  contentType: string;
  objectPath: string;
}

const ACCEPT = UPLOAD_ACCEPT;
const isAllowed = (f: File) => isAllowedFile(f);

/**
 * The "upload corner" on a detail page: drop or pick files, see them in the
 * order they will be merged into the full package, reorder, view and remove.
 */
export function SupportingDocuments({
  documents,
  uploading,
  onUpload,
  onMove,
  onDelete,
  description = "Attached files are added after the main document when you download the full package.",
}: {
  documents: SupportingDoc[];
  uploading: boolean;
  onUpload: (files: File[]) => void;
  onMove: (id: number, direction: "up" | "down") => void;
  onDelete: (doc: SupportingDoc) => void;
  description?: string;
}) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);

  const handleFiles = (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    const ok = files.filter(isAllowed);
    const rejected = files.filter((f) => !isAllowed(f));
    if (rejected.length) {
      toast({
        title: NOT_ALLOWED_MESSAGE,
        description: rejected.map((f) => f.name).join(", "),
        variant: "destructive",
      });
    }
    if (ok.length) onUpload(ok);
  };

  const view = async (doc: SupportingDoc) => {
    setOpeningId(doc.id);
    try {
      const bytes = await fetchDocBytes(doc);
      const url = URL.createObjectURL(new Blob([bytes], { type: doc.contentType }));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      toast({ title: "Could not open this file", variant: "destructive" });
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="flex items-center gap-2 text-base">
          <Paperclip className="h-4 w-4 text-muted-foreground" />
          Supporting documents
          {documents.length > 0 && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{documents.length}</span>
          )}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-5">
        <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }} />

        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
            dragging ? "border-primary bg-primary/5" : "border-border bg-muted/30 hover:border-primary/50 hover:bg-primary/5",
          )}
        >
          {uploading ? <Loader2 className="h-7 w-7 animate-spin text-primary" /> : <UploadCloud className="h-7 w-7 text-primary" />}
          <span className="text-sm font-medium">{uploading ? "Uploading…" : "Tap to choose files, or drop them here"}</span>
          <span className="text-xs text-muted-foreground">PDF, JPG or PNG</span>
        </button>

        {documents.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">No files attached yet.</p>
        ) : (
          <ul className="space-y-2">
            {documents.map((doc, idx) => (
              <li key={doc.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card p-2.5 sm:flex-nowrap">
                <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", doc.contentType === "application/pdf" ? "bg-red-500/10 text-red-500" : "bg-blue-500/10 text-blue-500")}>
                  {doc.contentType === "application/pdf" ? <FileText className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={doc.filename}>{doc.filename}</p>
                  <p className="text-xs text-muted-foreground">Page group {idx + 2} · {doc.contentType.split("/")[1]?.toUpperCase()} <DocSizeBadge doc={doc} /></p>
                </div>
                <div className="flex w-full shrink-0 items-center justify-end border-t pt-1 sm:w-auto sm:border-0 sm:pt-0">
                  <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => view(doc)} disabled={openingId === doc.id} aria-label={`View ${doc.filename}`}>
                    {openingId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                  </Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => onMove(doc.id, "up")} disabled={idx === 0} aria-label="Move up">
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => onMove(doc.id, "down")} disabled={idx === documents.length - 1} aria-label="Move down">
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(doc)} aria-label={`Delete ${doc.filename}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
