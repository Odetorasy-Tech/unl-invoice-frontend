// Small motion helpers (no motion library). Every one is gentler or off with "reduce motion",
// and pointer effects only run with a real mouse (no sticky effects on touch screens).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

export function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function finePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
}

/**
 * Animated sorting / reordering (FLIP): children of `ref` with a data-flip-key glide from their old
 * place to their new one whenever `deps` change, instead of jumping.
 */
export function useFlip(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  const last = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-flip-key]"));
    const next = new Map<string, DOMRect>();
    for (const el of items) next.set(el.dataset.flipKey!, el.getBoundingClientRect());
    if (!reducedMotion()) {
      for (const el of items) {
        const before = last.current.get(el.dataset.flipKey!);
        const after = next.get(el.dataset.flipKey!)!;
        if (!before) continue;
        const dy = before.top - after.top;
        const dx = before.left - after.left;
        if (Math.abs(dy) < 1 && Math.abs(dx) < 1) continue;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
          { duration: 320, easing: EASE_OUT },
        );
      }
    }
    last.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Number counter: rolls from the old value to the new one (420ms) instead of swapping. */
export function CountUp({ value, format, className, fromZero }: {
  value: number; format: (n: number) => string; className?: string;
  /** also count up from 0 the first time it shows (key figures on a page) */
  fromZero?: boolean;
}) {
  const [shown, setShown] = useState(fromZero && !reducedMotion() ? 0 : value);
  const from = useRef(fromZero ? 0 : value);
  useEffect(() => {
    const start = from.current;
    if (start === value || reducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 420);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = start + (value - start) * eased;
      setShown(v);
      from.current = v;
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={className}>{format(shown)}</span>;
}

/** Magnetic button: leans a few pixels toward the mouse while it is near, springs back when it leaves. */
export function useMagnetic<T extends HTMLElement>(strength = 0.18, max = 6) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !finePointer() || reducedMotion()) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const dx = Math.max(-max, Math.min(max, (e.clientX - (r.left + r.width / 2)) * strength));
      const dy = Math.max(-max, Math.min(max, (e.clientY - (r.top + r.height / 2)) * strength));
      el.style.translate = `${dx}px ${dy}px`;
    };
    const leave = () => {
      el.style.translate = "0px 0px";
    };
    el.style.transition = `translate 260ms ${EASE_OUT}, transform 160ms ${EASE_OUT}`;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [strength, max]);
  return ref;
}

/**
 * Mouse spotlight: any element with data-spotlight gets a soft light that follows the mouse
 * (the glow itself is CSS: .spotlight in index.css). Call once at start-up.
 */
export function startSpotlight() {
  if (typeof window === "undefined" || !finePointer()) return;
  let frame = 0;
  let last: PointerEvent | null = null;
  window.addEventListener("pointermove", (e) => {
    last = e;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const ev = last!;
      const el = (ev.target as Element | null)?.closest?.<HTMLElement>("[data-spotlight]");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--spot-x", `${ev.clientX - r.left}px`);
      el.style.setProperty("--spot-y", `${ev.clientY - r.top}px`);
    });
  }, { passive: true });
}

/** Icon morphing: crossfades two icons with a little turn and blur instead of swapping them. */
export function MorphIcon({ on, a, b, className }: { on: boolean; a: ReactNode; b: ReactNode; className?: string }) {
  return (
    <span className={`morph-icon ${className ?? ""}`} data-on={on ? "b" : "a"} aria-hidden>
      <span className="morph-a">{a}</span>
      <span className="morph-b">{b}</span>
    </span>
  );
}

/**
 * Slide direction: wraps the content of a multi-step screen. Going forward the new step comes in
 * from the right; going back it comes in from the left, so you can feel where you are.
 */
export function SlideStep({ step, children, className, dir: forced }: {
  step: number; children: ReactNode; className?: string;
  /** set it when each step is its own screen (the component is new each time, so it can't tell) */
  dir?: "next" | "back" | "none";
}) {
  const prev = useRef(step);
  const dir = forced ?? (step >= prev.current ? "next" : "back");
  useEffect(() => {
    prev.current = step;
  }, [step]);
  return (
    <div key={step} className={`slide-step ${className ?? ""}`} data-dir={dir === "none" ? undefined : dir}>
      {children}
    </div>
  );
}
