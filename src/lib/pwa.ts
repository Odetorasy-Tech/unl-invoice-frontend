// Installable app + push notifications (public/sw.js does the background part).
import { useEffect, useState, useSyncExternalStore } from "react";
import { customFetch } from "@/api-client";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

/** Call once at start-up. */
export function startPwa(onOpen: (path: string) => void) {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // we show our own "Install app" button instead of the browser bar
    deferred = e as InstallPrompt;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    emit();
  });
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* app still works without it */
    });
  });
  navigator.serviceWorker.addEventListener("message", (event) => {
    const msg = event.data as { type?: string; url?: string } | undefined;
    if (msg?.type === "open" && msg.url) {
      const u = new URL(msg.url);
      if (u.origin === location.origin) onOpen(u.pathname + u.search);
    }
    if (msg?.type === "resubscribe") void resubscribe();
  });
}

/** "Install app": what this browser can do right now. */
export function useInstall() {
  const canPrompt = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => deferred !== null,
    () => false,
  );
  const installed = isStandalone();
  return {
    installed,
    canPrompt,
    // iPhone/iPad Safari has no install prompt: the person uses Share > Add to Home Screen
    iosManual: !installed && !canPrompt && isIos(),
    install: async () => {
      if (!deferred) return false;
      const p = deferred;
      deferred = null;
      emit();
      await p.prompt();
      return (await p.userChoice).outcome === "accepted";
    },
  };
}

// ---- push

export type PushEvent = { key: string; label: string; on: boolean };
export type PushDevice = { id: number; device: string; createdAt: string; lastSentAt: string | null; thisDevice: boolean };
export type PushState = { publicKey: string; events: PushEvent[]; devices: PushDevice[] };

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function keyBytes(base64url: string): Uint8Array {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function b64(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deviceName(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : isIos() ? "iPhone/iPad" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return `${browser}${os ? ` on ${os}` : ""}${isStandalone() ? " (installed app)" : ""}`;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  const reg = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
  return navigator.serviceWorker.ready.then(() => reg);
}

export async function currentEndpoint(): Promise<string> {
  if (!pushSupported()) return "";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub?.endpoint ?? "";
}

export async function loadPush(): Promise<PushState> {
  const endpoint = await currentEndpoint();
  return customFetch<PushState>(`/api/push${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ""}`);
}

/** Ask the browser, then tell the server about this device. Throws a plain-English error. */
export async function turnOnPush(publicKey: string): Promise<PushState> {
  if (!pushSupported()) {
    throw new Error(isIos() && !isStandalone()
      ? "On iPhone or iPad, install the app first (Share, then Add to Home Screen), open it from the Home Screen, then turn notifications on."
      : "This browser can't show notifications.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notifications are blocked for this site. Allow them in the browser's site settings, then try again.");
  }
  const reg = await registration();
  if (!reg) throw new Error("This browser can't show notifications.");
  let sub = await reg.pushManager.getSubscription();
  if (sub && b64(sub.options.applicationServerKey) !== publicKey) {
    await sub.unsubscribe(); // made with an old key
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) as BufferSource });
  return customFetch<PushState>("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify({ endpoint: sub.endpoint, p256dh: b64(sub.getKey("p256dh")), auth: b64(sub.getKey("auth")), device: deviceName() }),
  });
}

export async function turnOffPush(): Promise<PushState> {
  const reg = pushSupported() ? await navigator.serviceWorker.getRegistration("/") : undefined;
  const sub = await reg?.pushManager.getSubscription();
  const endpoint = sub?.endpoint ?? "";
  await sub?.unsubscribe();
  if (!endpoint) return loadPush();
  return customFetch<PushState>("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint }) });
}

async function resubscribe() {
  try {
    const state = await loadPush();
    if (Notification.permission === "granted") await turnOnPush(state.publicKey);
  } catch {
    /* the person can turn it on again in My profile */
  }
}

/** Re-sends this device's address after sign-in, in case the browser changed it. */
export function usePushRefresh(signedIn: boolean) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!signedIn || done || !pushSupported() || Notification.permission !== "granted") return;
    setDone(true);
    void currentEndpoint().then((e) => (e ? resubscribe() : undefined));
  }, [signedIn, done]);
}
