"use client";
/**
 * SpringCheck, ported from the supplied component: the box swells on a spring, the fill grows from the centre, the
 * tick draws itself, and (with a label) the words fade while a rule strikes through them.
 *
 * Port notes, same look and timings as the original:
 *   - No `motion` package here: the spring (visualDuration 0.2 s, the same bounce → damping) runs in a small
 *     requestAnimationFrame loop, keeping its velocity when it is turned around mid-way.
 *   - No `@hugeicons` package here: Tick02's path is inlined.
 *   - Plain CSS (SpringCheck.module.css) instead of Tailwind v4 classes.
 *   - Colours default to the app's ink and page colours (so it reads in light and dark); pass them to override.
 *   - Without a label it is just the box (used beside task, habit and goal titles); `children` are drawn over it
 *     (the coin pop), and `title` is passed to the button.
 */
import React, { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import s from "./SpringCheck.module.css";

export type StrikeSide = "left" | "center" | "right" | "none";

export interface SpringCheckProps {
  label?: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  color?: string;
  fillColor?: string;
  checkColor?: string;
  boxSize?: number;
  boxRadius?: number;
  fontSize?: number;
  bounce?: number;
  strikeLag?: number;
  doneOpacity?: number;
  strike?: StrikeSide;
  ariaLabel?: string;
  className?: string;
  title?: string;
  children?: ReactNode;
}

const VISUAL_DURATION = 0.2;
const RULE_END = 0.84;
const SWELL = 0.35;
/** Hugeicons Tick02. */
const TICK_PATH = "M5 14L8.5 17.5L19 6.5";
const ORIGIN: Record<StrikeSide, string> = { left: "left center", center: "center", right: "right center", none: "left center" };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const zetaOf = (bounce: number) => (bounce <= 0 ? 1 : -Math.log(bounce) / Math.sqrt(Math.PI ** 2 + Math.log(bounce) ** 2));

const readings = (t: number, doneOpacity: number, strikeLag: number) => {
  const held = clamp01(t);
  return {
    fill: `scale(${Math.max(t, 0)})`,
    box: `scale(${1 + SWELL * Math.max(0, t - 1)})`,
    tick: 1 - held,
    word: 1 - (1 - doneOpacity) * held,
    rule: `scaleX(${clamp01((held - strikeLag) / (RULE_END - strikeLag))})`,
  };
};

/**
 * A spring like motion's { type: "spring", visualDuration, bounce }: stiffness (2π / (1.2 · visualDuration))², damping
 * 2ζ√stiffness, mass 1. Steps in small fixed slices for stability; stops once settled.
 */
function springTo(state: { x: number; v: number }, target: number, zeta: number, onFrame: (x: number) => void) {
  const omega = (2 * Math.PI) / (VISUAL_DURATION * 1.2);
  const k = omega * omega;
  const c = 2 * zeta * omega;
  let raf = 0;
  let last = performance.now();
  const step = (now: number) => {
    let dt = Math.min(0.064, (now - last) / 1000);
    last = now;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 480);
      state.v += (-k * (state.x - target) - c * state.v) * h;
      state.x += state.v * h;
      dt -= h;
    }
    if (Math.abs(state.x - target) < 0.0005 && Math.abs(state.v) < 0.01) {
      state.x = target; state.v = 0; onFrame(target);
      return;
    }
    onFrame(state.x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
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

const SpringCheck: React.FC<SpringCheckProps> = ({
  label,
  checked,
  defaultChecked = false,
  onChange,
  disabled = false,
  color = "rgb(var(--ink))",
  fillColor = "rgb(var(--ink))",
  checkColor = "rgb(var(--canvas))",
  boxSize = 28,
  boxRadius = 9,
  fontSize = 18,
  bounce = 0.2,
  strikeLag = 0.12,
  doneOpacity = 0.42,
  strike = "left",
  ariaLabel,
  className = "",
  title,
  children,
}) => {
  const controlled = checked !== undefined;
  const [inner, setInner] = useState(defaultChecked);
  const on = controlled ? checked : inner;
  const reduce = usePrefersReducedMotion();
  const hasLabel = label !== undefined && label !== null && label !== false;

  const t = useRef({ x: on ? 1 : 0, v: 0 });
  const viaPointer = useRef(false);
  const instant = useRef(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLSpanElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const tickRef = useRef<SVGPathElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const ruleRef = useRef<HTMLSpanElement>(null);
  const cfg = useRef({ doneOpacity, strikeLag });
  cfg.current = { doneOpacity, strikeLag };

  const write = (value: number) => {
    const r = readings(value, cfg.current.doneOpacity, cfg.current.strikeLag);
    if (fillRef.current) fillRef.current.style.transform = r.fill;
    if (boxRef.current) boxRef.current.style.transform = r.box;
    if (tickRef.current) tickRef.current.style.strokeDashoffset = String(r.tick);
    if (wordRef.current) wordRef.current.style.opacity = String(r.word);
    if (ruleRef.current) ruleRef.current.style.transform = r.rule;
  };
  useLayoutEffect(() => { write(t.current.x); });

  useEffect(() => {
    const target = on ? 1 : 0;
    if (reduce || instant.current) {
      instant.current = false;
      t.current = { x: target, v: 0 };
      write(target);
      return undefined;
    }
    if (t.current.x === target && t.current.v === 0) return undefined;
    return springTo(t.current, target, zetaOf(bounce), write);
  }, [on, reduce, bounce]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || disabled) return;
    viaPointer.current = true;
    if (!reduce && rowRef.current) rowRef.current.dataset.pressed = "";
  };
  const handlePointerUp = () => { if (rowRef.current) delete rowRef.current.dataset.pressed; };
  const handlePointerCancel = () => { viaPointer.current = false; handlePointerUp(); };
  const toggle = () => {
    if (disabled) return;
    instant.current = !viaPointer.current;
    viaPointer.current = false;
    const next = !on;
    if (!controlled) setInner(next);
    onChange?.(next);
  };

  const r = readings(t.current.x, doneOpacity, strikeLag);
  const ring = boxSize >= 24 ? 2 : 1.5;
  const gap = Math.min(16, Math.max(8, Math.round(boxSize * 0.43)));
  const ruleHeight = Math.max(1.5, Math.round(fontSize / 6) / 2);

  const cssVars = {
    "--sc-ink": color,
    "--sc-fill": fillColor,
    "--sc-check": checkColor,
    "--sc-box": `${boxSize}px`,
    "--sc-radius": `${boxRadius}px`,
    "--sc-font": `${fontSize}px`,
    "--sc-ring": `${ring}px`,
    "--sc-gap": `${gap}px`,
    "--sc-row": `${Math.max(44, boxSize + 16)}px`,
    "--sc-rule": `${ruleHeight}px`,
    "--sc-origin": ORIGIN[strike] || ORIGIN.left,
    "--sc-ease-out": "cubic-bezier(0.23, 1, 0.32, 1)",
  } as CSSProperties;

  return (
    <button
      ref={rowRef}
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      className={`${s.row} ${hasLabel ? s.withLabel : s.boxOnly}${className ? ` ${className}` : ""}`}
      style={cssVars}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerCancel}
      onClick={toggle}
    >
      <span className={s.press}>
        <span ref={boxRef} className={s.box} style={{ transform: r.box }}>
          <span className={s.ring} aria-hidden="true" />
          <span ref={fillRef} className={s.fill} style={{ transform: r.fill }} />
          <svg className={s.tick} viewBox="0 0 24 24" aria-hidden="true">
            <path ref={tickRef} d={TICK_PATH} pathLength={1} strokeDasharray={1} style={{ strokeDashoffset: r.tick }} />
          </svg>
        </span>
      </span>
      {hasLabel && (
        <span className={s.labelWrap}>
          <span ref={wordRef} className={s.word} style={{ opacity: r.word }}>{label}</span>
          {strike !== "none" ? <span ref={ruleRef} className={s.rule} aria-hidden="true" style={{ transform: r.rule }} /> : null}
        </span>
      )}
      {children}
    </button>
  );
};

export default SpringCheck;
