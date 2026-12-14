import { useCallback, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Circle, FileText, Loader2, MinusCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FileProgress } from "@/lib/upload-documents";

export type StepKey = "details" | "files" | "check" | "done";
export type StepStatus = "pending" | "active" | "done" | "error" | "skipped";

interface StepState {
  key: StepKey;
  title: string;
  status: StepStatus;
  detail?: string;
}

export interface ProgressModalState {
  open: boolean;
  title: string;
  steps: StepState[];
  files: FileProgress[];
  error: string | null;
}

const makeSteps = (labels?: Partial<Record<StepKey, string>>): StepState[] => [
  { key: "details", title: labels?.details ?? "Saving invoice details", status: "pending" },
  { key: "files", title: labels?.files ?? "Uploading files", status: "pending" },
  { key: "check", title: labels?.check ?? "Final check", status: "pending" },
  { key: "done", title: labels?.done ?? "Done", status: "pending" },
];

const INITIAL: ProgressModalState = { open: false, title: "", steps: makeSteps(), files: [], error: null };

/**
 * Drive the modal imperatively from a submit handler:
 *   p.start("Creating invoice");  p.begin("details"); ...; p.complete("details"); ... p.finish();
 */
export function useProgressModal() {
  const [state, setState] = useState<ProgressModalState>(INITIAL);

  const patchStep = (key: StepKey, patch: Partial<StepState>) =>
    setState((s) => ({ ...s, steps: s.steps.map((st) => (st.key === key ? { ...st, ...patch } : st)) }));

  const api = useMemo(
    () => ({
      start: (title: string, labels?: Partial<Record<StepKey, string>>) =>
        setState({ open: true, title, steps: makeSteps(labels), files: [], error: null }),
      begin: (key: StepKey, detail?: string) => patchStep(key, { status: "active", detail }),
      detail: (key: StepKey, detail: string) => patchStep(key, { detail }),
      complete: (key: StepKey, detail?: string) => patchStep(key, { status: "done", ...(detail ? { detail } : {}) }),
      skip: (key: StepKey, detail?: string) => patchStep(key, { status: "skipped", detail }),
      setFiles: (files: FileProgress[]) => setState((s) => ({ ...s, files })),
      /** Marks the active step as failed and keeps the modal open so the user can read why. */
      fail: (message: string) =>
        setState((s) => ({
          ...s,
          error: message,
          steps: s.steps.map((st) => (st.status === "active" ? { ...st, status: "error" } : st)),
        })),
      clearError: () => setState((s) => ({ ...s, error: null })),
      finish: (detail?: string) =>
        setState((s) => ({
          ...s,
          steps: s.steps.map((st) => (st.key === "done" ? { ...st, status: "done", detail } : st)),
        })),
      close: () => setState((s) => ({ ...s, open: false })),
    }),
    [],
  );

  return { state, ...api };
}

function StepIcon({ status }: { status: StepStatus }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="h-5 w-5 text-emerald-600" />;
    case "active":
      return <Loader2 className="h-5 w-5 animate-spin text-primary" />;
    case "error":
      return <AlertCircle className="h-5 w-5 text-destructive" />;
    case "skipped":
      return <MinusCircle className="h-5 w-5 text-muted-foreground/60" />;
    default:
      return <Circle className="h-5 w-5 text-muted-foreground/40" />;
  }
}

interface Props {
  state: ProgressModalState;
  /** Shown once the flow is finished (or has failed in a recoverable way). */
  onClose: () => void;
  closeLabel?: string;
  /** Optional: retry button for failed uploads. */
  onRetry?: () => void;
}

export function InvoiceProgressDialog({ state, onClose, closeLabel = "Close", onRetry }: Props) {
  const finished = state.steps.find((s) => s.key === "done")?.status === "done";
  const canDismiss = finished || !!state.error;
  const completed = state.steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  const pct = Math.round((completed / state.steps.length) * 100);
  const showFiles = state.files.length > 0;

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open && canDismiss) onClose();
    },
    [canDismiss, onClose],
  );

  return (
    <Dialog open={state.open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => !canDismiss && e.preventDefault()}
        onEscapeKeyDown={(e) => !canDismiss && e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{state.title}</DialogTitle>
          <DialogDescription>
            {state.error
              ? "Something needs your attention."
              : finished
                ? "All steps completed."
                : "Please keep this tab open until every step is complete."}
          </DialogDescription>
        </DialogHeader>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>

        <ol className="space-y-3">
          {state.steps.map((step) => (
            <li key={step.key} className="flex items-start gap-3">
              <div className="mt-0.5">
                <StepIcon status={step.status} />
              </div>
              <div className="min-w-0 flex-1">
                <p className={step.status === "pending" ? "text-sm text-muted-foreground" : "text-sm font-medium"}>
                  {step.title}
                </p>
                {step.detail && <p className="text-xs text-muted-foreground">{step.detail}</p>}

                {step.key === "files" && showFiles && step.status !== "skipped" && (
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto pr-1">
                    {state.files.map((f, i) => (
                      <li key={i} className="flex items-center gap-2 rounded border bg-muted/40 px-2 py-1 text-xs">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        {f.status === "uploading" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {f.status === "done" && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                        {f.status === "error" && <AlertCircle className="h-3.5 w-3.5 text-destructive" />}
                        {f.status === "queued" && <span className="text-muted-foreground">waiting</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>

        {state.error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {state.error}
          </div>
        )}

        {canDismiss && (
          <DialogFooter className="gap-2">
            {state.error && onRetry && (
              <Button variant="outline" onClick={onRetry}>
                Retry failed files
              </Button>
            )}
            <Button onClick={onClose}>{closeLabel}</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}