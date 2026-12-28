// Shows a document exactly as its PDF will be: the same generator that makes the downloaded
// and emailed file draws the preview, so screen, print and email never disagree.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ExternalLink, Loader2, Printer, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

type Bytes = ArrayBuffer | Uint8Array | Blob;

function toBlob(b: Bytes): Blob {
  return b instanceof Blob ? b : new Blob([b as BlobPart], { type: "application/pdf" });
}

/** Browsers that can show a PDF inside the page (most desktops; not Chrome on Android). */
function canShowInline(): boolean {
  const nav = navigator as Navigator & { pdfViewerEnabled?: boolean };
  if (typeof nav.pdfViewerEnabled === "boolean") return nav.pdfViewerEnabled;
  return !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function PdfPreview({
  render,
  deps,
  title,
  className = "h-[80vh]",
  delayMs = 0,
}: {
  /** draws the PDF; called again whenever `deps` change */
  render: () => Promise<Bytes>;
  deps: unknown[];
  /** shown on the toolbar and used as the window title when opened */
  title: string;
  className?: string;
  /** wait this long after the last change before drawing (for live form previews) */
  delayMs?: number;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const inline = canShowInline();

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    setBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const blob = toBlob(await render());
        if (cancelled) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "The preview could not be drawn.");
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (made) URL.revokeObjectURL(made);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  const open = () => url && window.open(url, "_blank", "noopener");
  const print = () => {
    const w = frame.current?.contentWindow;
    if (w) {
      w.focus();
      w.print();
    } else open();
  };

  return (
    <div className="overflow-hidden rounded-lg border bg-muted/30">
      <div className="flex items-center justify-between gap-2 border-b bg-background px-3 py-2">
        <span className="truncate text-sm font-medium">{title}</span>
        <div className="flex items-center gap-1">
          {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Drawing preview" />}
          {inline && (
            <Button variant="ghost" size="sm" onClick={print} disabled={!url} aria-label="Print">
              <Printer className="mr-1 h-4 w-4" /> Print
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={open} disabled={!url} aria-label="Open PDF in a new tab">
            <ExternalLink className="mr-1 h-4 w-4" /> Open
          </Button>
        </div>
      </div>
      {error ? (
        <div className="flex flex-col items-center gap-3 p-10 text-center text-sm">
          <AlertTriangle className="h-6 w-6 text-destructive" />
          <p>The preview could not be drawn: {error}</p>
          <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            <RefreshCw className="mr-1 h-4 w-4" /> Try again
          </Button>
        </div>
      ) : inline ? (
        url ? (
          <iframe ref={frame} src={url} title={title} className={`w-full bg-white ${className}`} />
        ) : (
          <div className={`flex items-center justify-center ${className}`}>
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )
      ) : (
        <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-muted-foreground">
          <p>This device opens PDFs in its own viewer.</p>
          <Button onClick={open} disabled={!url}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ExternalLink className="mr-2 h-4 w-4" />}
            View {title}
          </Button>
        </div>
      )}
    </div>
  );
}
