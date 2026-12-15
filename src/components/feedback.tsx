// App-wide modals for confirmations and errors.
//   await confirmDialog({ title, description })  -> true / false
//   errorDialog({ title, message })               -> shows an error the user can act on
// Destructive toasts (toast({ variant: "destructive" })) are shown here as error modals too.
import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, HelpCircle, WifiOff, Lock, LogIn } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** red confirm button, for deleting or anything that can't be undone */
  destructive?: boolean;
};

export type ErrorOptions = {
  title?: string;
  message?: ReactNode;
};

type Confirm = ConfirmOptions & { id: number; resolve: (ok: boolean) => void };
type ErrorItem = ErrorOptions & { id: number; text: string };

let nextId = 1;
let confirms: Confirm[] = [];
let errors: ErrorItem[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Asks the user to confirm. Resolves true for confirm, false for cancel or close. */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    confirms = [...confirms, { ...opts, id: nextId++, resolve }];
    emit();
  });
}

/** Shows an error in a modal. The same message is not stacked twice. */
export function errorDialog(opts: ErrorOptions) {
  const text = typeof opts.message === "string" ? opts.message : String(opts.title ?? "");
  if (errors.some((e) => e.text === text && e.title === opts.title)) return;
  errors = [...errors, { ...opts, id: nextId++, text }];
  emit();
}

function iconFor(text: string) {
  if (/internet|reach the server/i.test(text)) return WifiOff;
  if (/signed out|sign in/i.test(text)) return LogIn;
  if (/permission|role|admin/i.test(text)) return Lock;
  return AlertTriangle;
}

export function FeedbackDialogs() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  const confirm = confirms[0];
  const error = errors[0];

  const closeConfirm = (ok: boolean) => {
    if (!confirm) return;
    confirm.resolve(ok);
    confirms = confirms.slice(1);
    emit();
  };
  const closeError = () => {
    errors = errors.slice(1);
    emit();
  };

  if (confirm) {
    return (
      <AlertDialog open onOpenChange={(o) => !o && closeConfirm(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-primary" />
              {confirm.title}
            </AlertDialogTitle>
            {confirm.description && (
              <AlertDialogDescription className="whitespace-pre-line">{confirm.description}</AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => closeConfirm(false)}>{confirm.cancelText ?? "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              className={confirm.destructive ? buttonVariants({ variant: "destructive" }) : undefined}
              onClick={() => closeConfirm(true)}
            >
              {confirm.confirmText ?? "Continue"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  if (error) {
    const Icon = iconFor(error.text);
    const signedOut = /signed out/i.test(error.text);
    return (
      <AlertDialog open onOpenChange={(o) => !o && closeError()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Icon className="h-5 w-5 text-destructive" />
              {error.title || "That didn't work"}
            </AlertDialogTitle>
            {error.message && (
              <AlertDialogDescription className="whitespace-pre-line text-foreground/80">{error.message}</AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            {signedOut ? (
              <AlertDialogAction
                onClick={() => {
                  closeError();
                  window.location.href = `${import.meta.env.BASE_URL?.replace(/\/$/, "") || ""}/login`;
                }}
              >
                Sign in
              </AlertDialogAction>
            ) : (
              <AlertDialogAction onClick={closeError}>OK</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }
  return null;
}
