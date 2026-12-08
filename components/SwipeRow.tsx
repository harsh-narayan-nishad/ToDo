"use client";
/**
 * SwipeRow, ported from the supplied component: swipe a row sideways to reveal its actions; the first action is the
 * primary one (a full swipe past `commitAt` commits it, and its block stretches to fill the row); a flick opens or
 * closes; the drag rubber-bands past its ends. Arrow keys open and close it from the keyboard.
 *
 * Port notes, same feel and numbers as the original:
 *   - No `motion` package here: the motion values are plain numbers written straight to the transforms, and the springs
 *     (`duration` + `bounce`, keeping the release velocity) and the 0.2 s ease-out run in a small rAF loop.
 *   - No `@hugeicons` package here: the default Delete icon is lucide's Trash2.
 *   - Plain CSS (SwipeRow.module.css) instead of Tailwind v4 classes.
 *   - Additions: `height="auto"` (a row as tall as its content, e.g. a whole card), `bare` (the content fills the row
 *     with no padding), and `collapse={false}` (a full swipe runs the action, e.g. a confirm dialog, then the row slides
 *     back instead of folding away). The row carries `data-swipe-row` so page-level swipes leave it alone, and the
 *     row's own taps are swallowed after a drag (a swipe never counts as a tap).
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import st from "./SwipeRow.module.css";

const HYST = 10;
const FLICK = 110;
const DECEL = 0.998;
const VMAX = 1500;
const SPRING_UI = { duration: 0.3, bounce: 0 };
const DEFAULT_ACTIONS: SwipeAction[] = [{ id: "delete", label: "Delete" }];

export interface SwipeAction {
  id: string;
  label: string;
  icon?: ReactNode;
  color?: string;
  dismiss?: boolean;
  onSelect?: () => void;
}

export interface SwipeRowProps {
  children?: ReactNode;
  actions?: SwipeAction[];
  actionColor?: string;
  drawerColor?: string;
  rowColor?: string;
  textColor?: string;
  height?: number | "auto";
  radius?: number;
  actionWidth?: number;
  direction?: "left" | "right";
  snapBounce?: number;
  resistance?: number;
  collapseMs?: number;
  commitAt?: number;
  fullSwipe?: boolean;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onAction?: (action: SwipeAction) => void;
  onCommit?: (action: SwipeAction) => void;
  closeOnAction?: boolean;
  haptic?: boolean;
  label?: string;
  className?: string;
  style?: CSSProperties;
  bare?: boolean;
  collapse?: boolean;
  /** Phones only: on wider screens the content is shown as it is, with no swipe and no wrapper. */
  phoneOnly?: boolean;
}

type Sample = [number, number];
type Phase = "idle" | "committing" | "collapsing";
type Key = "x" | "spread" | "landed";
interface Grip { id: number; x0: number; y0: number; grab: number | null; moved: boolean; hist: Sample[]; touch: boolean }
interface Live { move: (e: PointerEvent) => void; up: (e: PointerEvent) => void }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rubber = (o: number, dim: number, c: number) => (o * dim * c) / (dim + c * Math.abs(o));
const unrubber = (y: number, dim: number, c: number) => (y * dim) / (c * Math.max(1, dim - Math.abs(y)));
const project = (v: number) => ((v / 1000) * DECEL) / (1 - DECEL);
const velocityOf = (hist: Sample[]) => {
  if (hist.length < 2) return 0;
  const a = hist[0];
  const b = hist[hist.length - 1];
  return ((b[1] - a[1]) / Math.max(1, b[0] - a[0])) * 1000;
};
const onColor = (hex: string) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#ffffff";
  const h = m[1].length === 3 ? [...m[1]].map((ch) => ch + ch).join("") : m[1];
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 >= 186 ? "#111111" : "#ffffff"; // white on Apple's saturated system colours, as iOS does
};
const watchWindow = (live: { current: Live }) => {
  const onMove = (e: PointerEvent) => { if (e.isTrusted) live.current.move(e); };
  const onUp = (e: PointerEvent) => { if (e.isTrusted) live.current.up(e); };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  return () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
};
/** cubic-bezier(0.23, 1, 0.32, 1), closely. */
const easeOut = (t: number) => 1 - Math.pow(1 - t, 5);

/** A phone-sized screen (the app's phone layout, below 768px). */
function useIsPhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 767px)");
    const sync = () => setPhone(m.matches);
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  return phone;
}

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduce(m.matches);
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  return reduce;
}

const SwipeRow: React.FC<SwipeRowProps> = ({
  children,
  actions = DEFAULT_ACTIONS,
  actionColor = "#e5484d",
  drawerColor = "#3f3f46",
  rowColor = "#27272a",
  textColor = "#f5f5f5",
  height = 64,
  radius = 16,
  actionWidth = 80,
  direction = "left",
  snapBounce = 0.2,
  resistance = 0.55,
  collapseMs = 200,
  commitAt = 0.6,
  fullSwipe = true,
  disabled = false,
  open: openProp,
  onOpenChange,
  onAction,
  onCommit,
  closeOnAction = true,
  haptic = true,
  label = "List item",
  className = "",
  style,
  bare = false,
  collapse = true,
  phoneOnly = false,
}) => {
  const phone = useIsPhone();
  const uid = useId();
  const reduce = usePrefersReducedMotion();
  const s = direction === "left" ? -1 : 1;
  const A = actionWidth;
  const n = actions.length;
  const D = n * A;
  const c = clamp(resistance, 0.05, 1);
  const primary = actions[0];
  const [openState, setOpenState] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [say, setSay] = useState("");
  const open = openProp ?? openState;

  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null);
  const glyph = useRef<HTMLButtonElement>(null);
  const w = useRef(360);
  const grip = useRef<Grip | null>(null);
  const unwatch = useRef<(() => void) | null>(null);
  const live = useRef<Live>({} as Live);
  const foldTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const heading = useRef<number | null>(null);
  const swallowUntil = useRef(0);

  // The motion values (x, spread, landed), their velocities, and the animation running on each.
  const val = useRef({ x: 0, spread: 0, landed: 0 });
  const vel = useRef({ x: 0, spread: 0, landed: 0 });
  const runs = useRef<Partial<Record<Key, () => void>>>({});

  const exposed = () => s * val.current.x;
  /** The derived transforms, written straight to the elements (what motion's useTransform did). */
  const render = () => {
    const { x, spread, landed } = val.current;
    const e = s * x;
    const shift = spread * Math.max(0, e - A);
    // No transform at rest: a transform would make the row the frame for anything fixed inside it.
    if (surface.current) surface.current.style.transform = x ? `translateX(${x}px)` : "";
    if (rail.current) rail.current.style.transform = `translateX(${-s * Math.max(0, D - e)}px)`;
    if (block.current) block.current.style.transform = `translateX(${s * shift}px)`;
    // While swiped, the content's corners on the actions' side go square, so it meets the actions flush.
    root.current?.toggleAttribute("data-swiping", e > 0.5);
    if (glyph.current) glyph.current.style.transform = `translateX(${-s * landed * (shift - (w.current - A) / 2)}px)`;
  };
  const stop = (k: Key) => { runs.current[k]?.(); delete runs.current[k]; vel.current[k] = 0; };
  const set = (k: Key, v: number) => { stop(k); val.current[k] = v; render(); };
  /**
   * Animate one value: a spring (`duration`, `bounce`, starting `velocity`), or with `ease` a 0.2 s-style ease-out.
   * Resolves when it arrives (a later animation on the same value replaces it).
   */
  const animate = (k: Key, to: number, o: { duration: number; bounce?: number; velocity?: number; ease?: boolean }) => new Promise<void>((resolve) => {
    stop(k);
    const from = val.current[k];
    const t0 = performance.now();
    let last = t0;
    let raf = 0;
    const zeta = clamp(1 - (o.bounce ?? 0), 0.05, 1);
    const omega = 4.6 / (zeta * o.duration);
    vel.current[k] = o.velocity ?? 0;
    const frame = (now: number) => {
      if (o.ease) {
        const p = Math.min(1, (now - t0) / 1000 / o.duration);
        val.current[k] = from + (to - from) * easeOut(p);
        render();
        if (p < 1) { raf = requestAnimationFrame(frame); return; }
      } else {
        let dt = Math.min(0.064, (now - last) / 1000);
        last = now;
        while (dt > 0) {
          const h = Math.min(dt, 1 / 480);
          vel.current[k] += (-omega * omega * (val.current[k] - to) - 2 * zeta * omega * vel.current[k]) * h;
          val.current[k] += vel.current[k] * h;
          dt -= h;
        }
        const done = Math.abs(val.current[k] - to) < 0.3 * (k === "x" ? 1 : 0.01) && Math.abs(vel.current[k]) < (k === "x" ? 4 : 0.05);
        if (!done) { render(); raf = requestAnimationFrame(frame); return; }
      }
      val.current[k] = to;
      vel.current[k] = 0;
      delete runs.current[k];
      render();
      resolve();
    };
    raf = requestAnimationFrame(frame);
    runs.current[k] = () => cancelAnimationFrame(raf);
  });

  const commitPoint = () => Math.max(commitAt * w.current, D + A / 2);
  const canCommit = () => fullSwipe && n > 0 && commitPoint() <= w.current;
  const map = (raw: number) => {
    const W = w.current;
    if (raw < 0) return rubber(raw, W, c);
    if (raw <= D) return raw;
    if (!canCommit()) return D + rubber(raw - D, W, c);
    const C = commitPoint();
    const knee = D + (C - D) / c;
    return raw <= knee ? D + c * (raw - D) : C + rubber(raw - knee, W, c);
  };
  const inv = (ex: number) => {
    const W = w.current;
    if (ex < 0) return unrubber(ex, W, c);
    if (ex <= D) return ex;
    if (!canCommit()) return D + unrubber(ex - D, W, c);
    const C = commitPoint();
    const knee = D + (C - D) / c;
    return ex <= C ? D + (ex - D) / c : knee + unrubber(ex - C, W, c);
  };

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    w.current = el.offsetWidth || w.current;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) { w.current = width; render(); }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [phone]); // eslint-disable-line react-hooks/exhaustive-deps -- the row appears once a phone screen is known
  useLayoutEffect(() => { render(); });
  useEffect(() => () => {
    clearTimeout(foldTimer.current);
    unwatch.current?.();
    (Object.keys(runs.current) as Key[]).forEach((k) => runs.current[k]?.());
  }, []);
  /**
   * A swipe on this row belongs to the row: its touches never reach the page behind it (so a page-level swipe, such
   * as the tabs' swipe, never moves along with it). Native listeners, so they stop the page's own native ones.
   */
  useEffect(() => {
    const el = root.current;
    if (!el || disabled || n === 0) return undefined;
    const keep = (e: TouchEvent) => e.stopPropagation();
    const kinds = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;
    kinds.forEach((k) => el.addEventListener(k, keep, { passive: true }));
    return () => kinds.forEach((k) => el.removeEventListener(k, keep));
  }, [disabled, n, phone]);
  // The actions are out of reach (and of the tab order) while closed.
  useEffect(() => { if (rail.current) (rail.current as HTMLElement & { inert: boolean }).inert = !open; }, [open, phone]);

  const setOpen = (next: boolean) => {
    if (next === open) return;
    setOpenState(next);
    onOpenChange?.(next);
  };
  const settle = (target: number, v = 0) => {
    heading.current = target;
    if (reduce) { void animate("x", s * target, { duration: 0.2, ease: true }); return; }
    const flick = Math.abs(v) >= FLICK;
    void animate("x", s * target, flick
      ? { duration: 0.4, bounce: snapBounce, velocity: s * clamp(v, -VMAX, VMAX) }
      : { ...SPRING_UI, velocity: s * v });
  };
  const setSpread = (on: boolean) => {
    if ((val.current.spread === 1) === on) return;
    if (reduce) set("spread", on ? 1 : 0);
    else void animate("spread", on ? 1 : 0, SPRING_UI);
    if (on && primary) {
      setSay(`Release to ${primary.label}`);
      if (haptic && grip.current?.touch) { try { navigator.vibrate?.(8); } catch { /* not supported */ } }
    }
  };
  const commit = (a: SwipeAction, viaKey: boolean, v = 0) => {
    const leap = a === primary;
    setPhase("committing");
    setSay(a.label);
    setOpen(false);
    const fold = () => {
      if (!collapse) {
        // Run the action (a confirm dialog, say), then slide the row back.
        onCommit?.(a);
        a.onSelect?.();
        setPhase("idle");
        heading.current = 0;
        if (reduce || viaKey) { set("x", 0); set("spread", 0); set("landed", 0); return; }
        foldTimer.current = setTimeout(() => {
          void animate("x", 0, SPRING_UI);
          void animate("spread", 0, SPRING_UI);
          void animate("landed", 0, SPRING_UI);
        }, 120);
        return;
      }
      // An auto-height row folds from its measured height.
      const el = root.current;
      if (el && height === "auto") { el.style.height = `${el.offsetHeight}px`; void el.offsetHeight; }
      setPhase("collapsing");
      foldTimer.current = setTimeout(() => { onCommit?.(a); a.onSelect?.(); }, collapseMs);
    };
    if (viaKey || reduce) {
      if (leap) { set("spread", 1); set("landed", 1); }
      if (viaKey) { set("x", s * w.current); fold(); }
      else void animate("x", s * w.current, { duration: 0.2, ease: true }).then(fold);
      return;
    }
    if (leap) {
      if (val.current.spread < 1) void animate("spread", 1, SPRING_UI);
      void animate("landed", 1, SPRING_UI);
    }
    void animate("x", s * w.current, { ...SPRING_UI, velocity: s * v }).then(fold);
  };
  useEffect(() => {
    if (openProp === undefined || grip.current || phase !== "idle") return;
    const target = open ? D : 0;
    if (heading.current === target) return;
    if (Math.abs(exposed() - target) > 0.5) settle(target);
  }, [open, D]); // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || n === 0 || phase !== "idle" || grip.current || e.button !== 0) return;
    stop("x");
    heading.current = null;
    grip.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, grab: null, moved: false, hist: [], touch: e.pointerType === "touch" };
    unwatch.current?.();
    unwatch.current = watchWindow(live);
  };
  const move = (e: PointerEvent) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    if (g.grab === null) {
      const dx = e.clientX - g.x0;
      const dy = e.clientY - g.y0;
      if (Math.abs(dx) < HYST || Math.abs(dx) < Math.abs(dy)) return;
      g.grab = s * (g.x0 + Math.sign(dx) * HYST) - inv(exposed());
      g.moved = true;
      root.current?.setAttribute("data-dragging", "");
      // Captured only once it is a drag, so a plain tap still reaches the buttons inside the row.
      try { surface.current?.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    }
    const ex = map(s * e.clientX - g.grab);
    set("x", s * ex);
    g.hist.push([performance.now(), ex]);
    if (g.hist.length > 4) g.hist.shift();
    setSpread(canCommit() && ex >= commitPoint());
  };
  const up = (e: PointerEvent) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    grip.current = null;
    unwatch.current?.();
    unwatch.current = null;
    root.current?.removeAttribute("data-dragging");
    try { surface.current?.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    const ex = exposed();
    const v = velocityOf(g.hist);
    if (!g.moved) {
      if (open) {
        swallowUntil.current = performance.now() + 400; // the tap only closes the row
        setOpen(false);
        settle(0);
      }
      return;
    }
    swallowUntil.current = performance.now() + 400; // a swipe is not a tap
    if (primary && canCommit() && ex >= commitPoint()) { commit(primary, false, v); return; }
    const target = Math.abs(v) >= FLICK ? (v > 0 ? D : 0) : ex + project(v) > D / 2 ? D : 0;
    setSpread(false);
    setOpen(target === D);
    settle(target, v);
  };
  live.current = { move, up };

  /**
   * Right after a swipe a phone may still be settling the gesture and drop the tap's click, so the first tap on an
   * action did nothing and a second was needed. So a touch that lifts off an action without moving is remembered: the
   * normal click runs it as always, and if that click never comes, the action runs anyway a moment later. (Not run
   * straight away on the lift: a pop-up it opens could then catch the late click and close at once.)
   */
  const press = useRef<{ id: number; x: number; y: number; action: string } | null>(null);
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(fallback.current), []);
  const actionDown = (a: SwipeAction) => (e: React.PointerEvent<HTMLButtonElement>) => {
    press.current = e.pointerType === "mouse" ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, action: a.id };
  };
  const actionUp = (a: SwipeAction) => (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || p.action !== a.id || Math.hypot(e.clientX - p.x, e.clientY - p.y) > HYST) return;
    clearTimeout(fallback.current);
    fallback.current = setTimeout(() => { fallback.current = undefined; run(a, false); }, 350);
  };
  const act = (a: SwipeAction, e: React.MouseEvent<HTMLButtonElement>) => {
    clearTimeout(fallback.current); // the click came: no need for the fallback
    fallback.current = undefined;
    run(a, e.detail === 0);
  };
  const run = (a: SwipeAction, viaKey: boolean) => {
    if (phase !== "idle") return;
    onAction?.(a);
    if (a === primary || a.dismiss) { commit(a, viaKey); return; }
    a.onSelect?.();
    if (!closeOnAction) return;
    setOpen(false);
    if (viaKey) { heading.current = 0; set("x", 0); }
    else settle(0);
  };
  const openNow = () => { heading.current = D; set("x", s * D); setOpen(true); setSay(`${n} actions revealed`); };
  const closeNow = () => { heading.current = 0; set("x", 0); setOpen(false); };
  const onToggleKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || phase !== "idle" || n === 0) return;
    const openKey = s < 0 ? "ArrowLeft" : "ArrowRight";
    const closeKey = s < 0 ? "ArrowRight" : "ArrowLeft";
    const toggle = e.key === "Enter" || e.key === " ";
    if (e.key === openKey || (toggle && !open)) { e.preventDefault(); openNow(); }
    else if (e.key === closeKey || e.key === "Escape" || (toggle && open)) { e.preventDefault(); closeNow(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && open && primary && canCommit()) { e.preventDefault(); commit(primary, true); }
  };
  const onToggleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.detail !== 0 || disabled || phase !== "idle" || n === 0) return;
    if (open) closeNow(); else openNow();
  };

  const railId = `${uid}-rail`;
  if (phoneOnly && !phone) return <>{children}</>;
  const fixed = height !== "auto";
  return (
    <div
      ref={root}
      role="group"
      aria-label={label}
      data-swipe-row={n > 0 && !disabled ? "" : undefined}
      className={`${st.root}${fixed ? ` ${st.fixed}` : ""}${className ? ` ${className}` : ""}`}
      data-direction={direction}
      data-open={open ? "" : undefined}
      data-phase={phase}
      data-disabled={disabled ? "" : undefined}
      style={{
        "--sr-h": fixed ? `${height}px` : "auto",
        "--sr-r": `${radius}px`,
        "--sr-a": `${A}px`,
        "--sr-row": rowColor,
        "--sr-text": textColor,
        "--sr-drawer": drawerColor,
        "--sr-on-drawer": onColor(drawerColor),
        "--sr-action": actionColor,
        "--sr-on-action": onColor(actionColor),
        "--sr-collapse": `${collapseMs}ms`,
        ...style,
      } as CSSProperties}
    >
      <div className={st.frame}>
        {n > 0 && (
          <div ref={rail} id={railId} className={st.rail} aria-hidden={!open}>
            {actions.slice(1).map((a, i) => (
              <button key={a.id} type="button" className={st.action} onClick={(e) => act(a, e)} onPointerDown={actionDown(a)} onPointerUp={actionUp(a)} onPointerCancel={() => { press.current = null; }}
                style={s < 0
                  ? { right: (i + 1) * A, background: a.color ?? drawerColor, color: onColor(a.color ?? drawerColor) }
                  : { left: (i + 1) * A, background: a.color ?? drawerColor, color: onColor(a.color ?? drawerColor) }}>
                <span className={st.actionInner}>
                  {a.icon ? <span className={st.icon}>{a.icon}</span> : null}
                  <span>{a.label}</span>
                </span>
              </button>
            ))}
            {primary ? (
              <div ref={block} className={st.block}>
                <button ref={glyph} type="button" className={`${st.action} ${st.primary}`} onClick={(e) => act(primary, e)}
                  onPointerDown={actionDown(primary)} onPointerUp={actionUp(primary)} onPointerCancel={() => { press.current = null; }}>
                  <span className={st.actionInner}>
                    <span className={st.icon}>{primary.icon ?? <Trash2 size={20} strokeWidth={2} />}</span>
                    <span>{primary.label}</span>
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        )}
        <div ref={surface} className={`${st.surface}${bare ? ` ${st.bare}` : ""}`} onPointerDown={down}
          onClickCapture={(e) => { if (performance.now() < swallowUntil.current) { e.preventDefault(); e.stopPropagation(); swallowUntil.current = 0; } }}>
          {children}
          {n > 0 && (
            <button type="button" className={st.kbd} tabIndex={disabled ? -1 : 0} aria-expanded={open} aria-controls={railId}
              aria-keyshortcuts={s < 0 ? "ArrowLeft" : "ArrowRight"} onKeyDown={onToggleKey} onClick={onToggleClick}>
              {n} {n === 1 ? "action" : "actions"}
            </button>
          )}
        </div>
      </div>
      <span className="sr-only" aria-live="polite">{say}</span>
    </div>
  );
};

export default SwipeRow;
