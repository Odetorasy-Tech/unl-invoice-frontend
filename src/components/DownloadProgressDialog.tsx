import { useCallback, useRef, useState } from "react";
import { AlertTriangle, Check, Circle, Loader2, Minus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type DownloadStepKey = "render" | "attachments" | "merge" | "done";
export type StepStatus = "pending" | "active" | "done" | "skipped" | "error";

export interface DownloadProgressReporter {
  begin(step: DownloadStepKey, detail?: string): void;
  detail(step: DownloadStepKey, detail: string): void;
  complete(step: DownloadStepKey, detail?: string): void;
  skip(step: DownloadStepKey, detail?: string): void;
  warn(message: string): void;
}

interface StepState {
  status: StepStatus;
  detail?: string;
}

interface DownloadState {
  open: boolean;
  running: boolean;
  steps: Record<DownloadStepKey, StepState>;
  error: string | null;
  warnings: string[];
  fileName: string | null;
}

const STEP_ORDER: DownloadStepKey[] = ["render", "attachments", "merge", "done"];

const makeInitial = (): DownloadState => ({
  open: false,
  running: false,
  steps: {
    render: { status: "pending" },
    attachments: { status: "pending" },
    merge: { status: "pending" },
    done: { status: "pending" },
  },
  error: null,
  warnings: [],
  fileName: null,
});

// Lets React paint the dialog before heavy synchronous work (jsPDF / pdf-lib) blocks the thread.
const paint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

export interface DownloadResult {
  bytes: Uint8Array | ArrayBuffer;
  fileName: string;
}

export function useDownloadProgress(renderLabel = "Rendering document") {
  const [state, setState] = useState<DownloadState>(makeInitial);
  const labelRef = useRef(renderLabel);
  labelRef.current = renderLabel;

  const patchStep = useCallback((key: DownloadStepKey, step: StepState) => {
    setState((s) => ({ ...s, steps: { ...s.steps, [key]: step } }));
  }, []);

  /**
   * Opens the modal, runs `job`, saves the file it returns, and walks the
   * "done" step. Errors are shown inside the modal.
   */
  const run = useCallback(
    async (job: (progress: DownloadProgressReporter) => Promise<DownloadResult>, save: (r: DownloadResult) => void) => {
      setState({ ...makeInitial(), open: true, running: true });
      await paint();

      // Fresh reporter bound to this run
      const r: DownloadProgressReporter = {
        begin: (k, d) => patchStep(k, { status: "active", detail: d }),
        detail: (k, d) => setState((s) => ({ ...s, steps: { ...s.steps, [k]: { ...s.steps[k], detail: d } } })),
        complete: (k, d) => patchStep(k, { status: "done", detail: d }),
        skip: (k, d) => patchStep(k, { status: "skipped", detail: d }),
        warn: (m) => setState((s) => ({ ...s, warnings: [...s.warnings, m] })),
      };

      try {
        const result = await job(r);
        r.begin("done", "Starting your download…");
        await paint();
        save(result);
        setState((s) => ({
          ...s,
          running: false,
          fileName: result.fileName,
          steps: { ...s.steps, done: { status: "done", detail: "Download started" } },
        }));
      } catch (err: any) {
        console.error(err);
        setState((s) => {
          const steps = { ...s.steps };
          const active = STEP_ORDER.find((k) => steps[k].status === "active");
          if (active) steps[active] = { ...steps[active], status: "error" };
          return { ...s, running: false, steps, error: err?.message || "Something went wrong while building the package." };
        });
      }
    },
    [patchStep],
  );

  const close = useCallback(() => setState((s) => (s.running ? s : { ...s, open: false })), []);

  return {
    run,
    isRunning: state.running,
    dialogProps: { state, renderLabel: labelRef.current, onClose: close },
  };
}

function StepIcon({ status }: { status: StepStatus }) {
  switch (status) {
    case "active":
      return <Loader2 className="h-4 w-4 animate-spin text-primary" />;
    case "done":
      return <Check className="h-4 w-4 text-emerald-600" />;
    case "skipped":
      return <Minus className="h-4 w-4 text-muted-foreground" />;
    case "error":
      return <AlertTriangle className="h-4 w-4 text-destructive" />;
    default:
      return <Circle className="h-4 w-4 text-muted-foreground/40" />;
  }
}

export function DownloadProgressDialog({
  state,
  renderLabel,
  onClose,
}: {
  state: DownloadState;
  renderLabel: string;
  onClose: () => void;
}) {
  const labels: Record<DownloadStepKey, string> = {
    render: renderLabel,
    attachments: "Downloading attachments",
    merge: "Merging into one PDF",
    done: "Done",
  };

  const finished = !state.running && !state.error && state.steps.done.status === "done";

  return (
    <Dialog open={state.open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => state.running && e.preventDefault()}
        onEscapeKeyDown={(e) => state.running && e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {state.error ? "Download failed" : finished ? "Package ready" : "Preparing your download"}
          </DialogTitle>
          <DialogDescription>
            {state.error
              ? "We couldn't finish building the package."
              : finished
                ? state.fileName ?? "Your file has been downloaded."
                : "Please keep this tab open until it finishes."}
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-3 py-2">
          {STEP_ORDER.map((key) => {
            const step = state.steps[key];
            return (
              <li key={key} className="flex items-start gap-3">
                <div className="mt-0.5">
                  <StepIcon status={step.status} />
                </div>
                <div className="min-w-0">
                  <p
                    className={cn(
                      "text-sm font-medium",
                      step.status === "pending" && "text-muted-foreground",
                      step.status === "error" && "text-destructive",
                    )}
                  >
                    {labels[key]}
                  </p>
                  {step.detail && step.status !== "pending" && (
                    <p className="text-xs text-muted-foreground">{step.detail}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {state.error && (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            {state.error}
          </p>
        )}

        {state.warnings.length > 0 && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
            <p className="mb-1 font-medium">Some attachments were skipped:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              {state.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {!state.running && (
          <div className="flex justify-end">
            <Button onClick={onClose}>{state.error ? "Close" : "Done"}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}