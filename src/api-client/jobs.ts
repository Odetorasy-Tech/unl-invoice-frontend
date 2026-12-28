// Long requests (email, imports, SAP) run as background jobs on the API: the request answers at
// once with a job id, and this helper waits for the real result. The browser's 26 s proxy limit
// then never turns a success into a false "failed".
import { apiUrl, customFetch } from "./custom-fetch";

export type JobState = {
  id: string;
  status: "RUNNING" | "DONE" | "FAILED";
  httpStatus: number | null;
  result: unknown;
  error: string | null;
  download: string | null;
  filename: string | null;
};

function isJob(x: unknown): x is JobState {
  const j = x as JobState | null;
  return !!j && typeof j.id === "string" && "httpStatus" in j && ["RUNNING", "DONE", "FAILED"].includes(j.status);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function newKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

/**
 * Sends `path` as a background job and resolves with what the request itself would have
 * returned. Rejects with the API's own message when the task fails. `onWaiting` is called while
 * the task is still running (e.g. to show "still working…").
 */
export async function runAsJob<T>(
  path: string,
  init: RequestInit & { onWaiting?: (seconds: number) => void } = {},
): Promise<T> {
  const { onWaiting, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set("X-Run-As-Job", "1");
  headers.set("Idempotency-Key", newKey());
  const first = await customFetch<unknown>(path, { method: "POST", ...rest, headers });
  if (!isJob(first)) return first as T; // this request ran normally

  const started = Date.now();
  let job: JobState = first;
  let wait = 1000;
  while (job.status === "RUNNING") {
    await sleep(wait);
    wait = Math.min(wait * 1.5, 4000);
    onWaiting?.(Math.round((Date.now() - started) / 1000));
    try {
      job = await customFetch<JobState>(`/api/jobs/${job.id}`);
    } catch {
      // a dropped connection while waiting: the task carries on; keep asking
    }
  }
  if (job.status === "FAILED") {
    const err = new Error(job.error || "The task failed. Please try again.") as Error & { status?: number; data?: unknown };
    err.status = job.httpStatus ?? 500;
    err.data = job.result ?? { error: job.error };
    throw err;
  }
  if (job.download) {
    const a = document.createElement("a");
    a.href = apiUrl(job.download);
    a.download = job.filename || "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  return job.result as T;
}
