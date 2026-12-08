"use client";
/**
 * A progress chip for work that takes a moment (here: adding several tasks at once). While running, its background
 * fills over `expectedMs` (holding at 90% until the work ends) and a timer counts; done washes it green with a check;
 * error shakes it, turns it red with a retry arrow, and makes it tappable (onRetry).
 * The original component, ported to this app: lucide icons instead of Hugeicons, and plain CSS (CallChip.module.css)
 * instead of Tailwind 4 classes. Same props, states, timings and animations.
 */
import React, { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, FileText, ListChecks, Pencil, RotateCw, Search, Terminal, type LucideIcon } from "lucide-react";
import s from "@/components/CallChip.module.css";

export type CallChipStatus = "idle" | "running" | "done" | "error";
export type CallChipIcon = "terminal" | "file" | "search" | "edit" | "tasks";

export interface CallChipProps {
  icon?: CallChipIcon | ReactNode;
  name?: string;
  argument?: string;
  status?: CallChipStatus;
  expectedMs?: number;
  size?: number;
  radius?: number;
  color?: string;
  surfaceColor?: string;
  progressColor?: string;
  progressOpacity?: number;
  doneColor?: string;
  errorColor?: string;
  washOpacity?: number;
  shake?: number;
  showTimer?: boolean;
  onRetry?: () => void;
  className?: string;
  style?: CSSProperties;
}

type Glyph = "tool" | "check" | "retry";

const HOLD_AT = 0.9;
const SHAKE = [0, -1, 1, -0.66, 0.66, -0.33, 0];
const ICONS: Record<CallChipIcon, LucideIcon> = { terminal: Terminal, file: FileText, search: Search, edit: Pencil, tasks: ListChecks };
const WORDS: Record<CallChipStatus, string> = { running: "running", done: "done", error: "failed", idle: "queued" };

const fmt = (ms: number) => (ms < 10000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const glyphOf = (st: CallChipStatus): Glyph => (st === "done" ? "check" : st === "error" ? "retry" : "tool");

const CallChip: React.FC<CallChipProps> = ({
  icon = "terminal",
  name = "bash",
  argument = "npm test",
  status = "running",
  expectedMs = 2500,
  size = 34,
  radius = 10,
  color = "currentColor",
  surfaceColor = "#27272a",
  progressColor = "currentColor",
  progressOpacity = 0.08,
  doneColor = "#22c55e",
  errorColor = "#ef4444",
  washOpacity = 0.14,
  shake = 6,
  showTimer = true,
  onRetry,
  className = "",
  style,
}) => {
  const rootRef = useRef<HTMLSpanElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);
  const mountedRef = useRef(false);
  const fraction = useRef(0);
  const clock = useRef({ ms: 0 });
  const shakeAnim = useRef<Animation | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const [mounted, setMounted] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [announce, setAnnounce] = useState("");
  const roll = useRef<{ cur: Glyph; prev: Glyph | null }>({ cur: glyphOf(status), prev: null });
  if (glyphOf(status) !== roll.current.cur) roll.current = { cur: glyphOf(status), prev: roll.current.cur };

  const setFraction = (f: number, instant: boolean) => {
    const fill = fillRef.current;
    if (!fill) return;
    fraction.current = f;
    if (instant) fill.style.transition = "none";
    fill.style.transform = `scaleX(${f})`;
    if (instant) {
      void fill.getBoundingClientRect();
      fill.style.transition = "";
    }
  };
  const apply = (st: CallChipStatus, animate: boolean) => {
    if (st === "running") {
      shakeAnim.current?.cancel();
      setFraction(0, true);
      if (animate) setFraction(HOLD_AT, false);
    } else if (st === "done") {
      setFraction(1, !animate);
    } else if (st === "error") {
      const fill = fillRef.current;
      const live = fill ? new DOMMatrix(getComputedStyle(fill).transform).a : fraction.current;
      setFraction(Math.min(1, Math.max(0, live)), true);
      if (animate && shake > 0 && !reduceMotion() && rootRef.current) {
        shakeAnim.current = rootRef.current.animate(
          SHAKE.map((k) => ({ transform: `translateX(${k * shake}px)`, easing: "cubic-bezier(0.77, 0, 0.175, 1)" })),
          { duration: 450, composite: "add" },
        );
      }
    } else setFraction(0, true);
  };

  useEffect(() => {
    mountedRef.current = true;
    setMounted(true);
    apply(statusRef.current, statusRef.current === "running");
    return () => {
      mountedRef.current = false;
      shakeAnim.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    if (mountedRef.current) apply(status, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    const write = (ms: number) => {
      clock.current.ms = ms;
      if (timerRef.current) timerRef.current.textContent = fmt(ms);
    };
    if (status !== "running") {
      if ((status === "idle" || !clock.current.ms) && timerRef.current) timerRef.current.textContent = "—";
      return undefined;
    }
    const startedAt = performance.now();
    write(0);
    if (reduceMotion()) {
      const id = setInterval(() => write(performance.now() - startedAt), 100);
      return () => {
        clearInterval(id);
        write(performance.now() - startedAt);
      };
    }
    let raf = 0;
    const tick = () => {
      write(performance.now() - startedAt);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      write(performance.now() - startedAt);
    };
  }, [status]);
  useEffect(() => {
    const ms = showTimer && clock.current.ms ? Math.round(clock.current.ms) : 0;
    const when = status === "done" && ms ? ` in ${ms} ms` : status === "error" && ms ? ` after ${ms} ms` : "";
    setAnnounce(`${name} ${argument}, ${WORDS[status] ?? status}${when}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const font = Math.max(11, Math.round(size * 0.38));
  const glyphState = (g: Glyph) => (g === roll.current.cur ? "in" : g === roll.current.prev ? "out" : undefined);
  const ToolIcon = typeof icon === "string" ? (ICONS[icon as CallChipIcon] ?? ICONS.terminal) : null;
  const iconSize = font + 2;

  return (
    <span
      ref={rootRef}
      role="status"
      aria-busy={status === "running" || undefined}
      data-status={status}
      data-mounted={mounted ? "" : undefined}
      data-pressed={pressed ? "" : undefined}
      className={`${s.chip}${className ? ` ${className}` : ""}`}
      style={
        {
          "--cc-size": `${size}px`,
          "--cc-font": `${font}px`,
          "--cc-pad": `${Math.round(size * 0.35)}px`,
          "--cc-gap": `${Math.round(font * 0.55)}px`,
          "--cc-radius": `${radius}px`,
          "--cc-color": color,
          "--cc-surface": surfaceColor,
          "--cc-progress": progressColor,
          "--cc-progress-pct": `${progressOpacity * 100}%`,
          "--cc-done": doneColor,
          "--cc-error": errorColor,
          "--cc-wash-pct": `${washOpacity * 100}%`,
          "--cc-expected": `${expectedMs}ms`,
          ...style,
        } as CSSProperties
      }
    >
      <span ref={fillRef} className={s.fill} aria-hidden="true" />
      <span className={s.glyphs} aria-hidden="true">
        <span className={s.glyph} data-state={glyphState("tool")}>
          {ToolIcon ? <ToolIcon size={iconSize} strokeWidth={1.8} /> : icon}
        </span>
        <span className={s.glyph} data-state={glyphState("check")}>
          <Check size={iconSize} strokeWidth={2.2} />
        </span>
        <span className={s.glyph} data-state={glyphState("retry")}>
          <RotateCw size={iconSize} strokeWidth={2} />
        </span>
      </span>
      <span className={s.name} aria-hidden="true">{name}</span>
      <span className={s.argument} aria-hidden="true">{argument}</span>
      {showTimer ? <span ref={timerRef} className={s.timer} aria-hidden="true">0 ms</span> : null}
      {status === "error" && onRetry ? (
        <button
          type="button"
          className={s.retry}
          aria-label={`Retry ${name} ${argument}`}
          onClick={() => onRetry()}
          onPointerDown={() => setPressed(true)}
          onPointerUp={() => setPressed(false)}
          onPointerCancel={() => setPressed(false)}
        />
      ) : null}
      <span className={s.srOnly}>{announce}</span>
    </span>
  );
};

export default CallChip;
