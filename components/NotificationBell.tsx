"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Bell, CalendarClock, CheckCheck, Flame, Moon, Sprout, Trophy, X } from "lucide-react";
import { addDays, clock, dayLabel, today } from "@/lib/days";
import { todoApi, type Task } from "@/lib/todo";
import { currentStreak, habitApi, indexEntries, isDone, isPlanned, isSkipped, type EntryIndex, type Habit } from "@/lib/habits";
import { cn } from "@/lib/utils";
import { TabIcon } from "@/components/TabIcons";

type Tone = "red" | "amber" | "blue" | "neutral";
interface Note { id: string; tone: Tone; icon: typeof Bell; message: string; detail: string; tab: "tasks" | "habits"; /** Shown at the card's top right, like "2 days ago". */ time: string }

const TONE: Record<Tone, string> = {
  red: "bg-accent-extreme/15 text-accent-extreme",
  amber: "bg-accent-fast/15 text-accent-fast",
  blue: "bg-accent-slow/15 text-accent-slow",
  neutral: "bg-overlay/10 text-ink-muted",
};
/** Icon tiles: a solid colour with a white icon. */
const TILE: Record<Tone, string> = { red: "#F2453D", amber: "#F59A23", blue: "#3478F6", neutral: "#8C8F98" };
const KEY = "pacewise-todo-notifications";
/** Read and cleared notifications, remembered on this device only. */
function loadSeen(): { read: string[]; gone: string[] } {
  try { return { read: [], gone: [], ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { read: [], gone: [] }; }
}
function saveSeen(s: { read: string[]; gone: string[] }) {
  // Keep the lists short: only the last 300 of each.
  try { localStorage.setItem(KEY, JSON.stringify({ read: s.read.slice(-300), gone: s.gone.slice(-300) })); } catch { /* storage blocked */ }
}
/** "yesterday", "today", or "Wed 18 Nov" (only the relative words in lower case). */
const when = (day: string, now: string) => { const l = dayLabel(day, now); return /^(Today|Yesterday|Tomorrow)$/.test(l) ? l.toLowerCase() : l; };
/** "today", "yesterday", "3 days ago", or the date once it is more than a week back. */
const ago = (day: string, now: string) => {
  const n = Math.round((Date.parse(`${now}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
  return n <= 0 ? "today" : n === 1 ? "yesterday" : n <= 7 ? `${n} days ago` : dayLabel(day, now);
};
const names = (hs: Habit[]) => (hs.length <= 3 ? hs.map((h) => h.name).join(", ") : `${hs.slice(0, 3).map((h) => h.name).join(", ")} and ${hs.length - 3} more`);

/** What deserves a notification right now, from the tasks and habits (nothing is sent to the server). */
function build(tasks: Task[], habits: Habit[], index: EntryIndex, now: string, minutes: number): Note[] {
  const out: Note[] = [];
  const open = tasks.filter((t) => t.status === "open");

  // Missed tasks: past their due day and not done (past days are locked).
  for (const t of open.filter((t) => t.dueDay < now).sort((a, b) => b.dueDay.localeCompare(a.dueDay))) {
    out.push({ id: `missed-${t.id}`, tone: "red", icon: AlertCircle, message: `Missed: ${t.title}`, detail: `Was due ${when(t.dueDay, now)} · not done`, tab: "tasks", time: ago(t.dueDay, now) });
  }
  // Today's tasks: starting within the hour first, then the rest still to do.
  for (const t of open.filter((t) => t.startDay <= now && t.dueDay >= now)) {
    const at = t.startTime && t.startDay === now ? Number(t.startTime.slice(0, 2)) * 60 + Number(t.startTime.slice(3, 5)) : null;
    const soon = at !== null && at >= minutes && at - minutes <= 60;
    const planned = t.startTime && t.endTime ? `${clock(t.startTime)} – ${clock(t.endTime)}` : t.dueDay === now ? "today" : `until ${when(t.dueDay, now)}`;
    out.push({ id: `today-${now}-${t.id}${soon ? "-soon" : ""}`, tone: soon ? "amber" : "blue", icon: CalendarClock, message: soon ? `Starts soon: ${t.title}` : `Due ${t.dueDay === now ? "today" : "soon"}: ${t.title}`, detail: soon ? `At ${clock(t.startTime!)}` : `Planned ${planned}`, tab: "tasks", time: soon ? (at! - minutes < 1 ? "now" : `in ${at! - minutes} min`) : "today" });
  }

  const active = habits.filter((h) => !h.archived);
  const todays = active.filter((h) => isPlanned(h, now) && !isSkipped(index.get(h.id)?.get(now)));
  const left = todays.filter((h) => !isDone(h, index.get(h.id)?.get(now)));
  const sleep = left.find((h) => h.kind === "sleep");
  const others = left.filter((h) => h.kind !== "sleep");

  // Streaks at risk: a habit with a streak of 2+ days that is not done yet today.
  for (const h of others) {
    const s = currentStreak(h, index.get(h.id), now);
    if (s >= 2) out.push({ id: `streak-${now}-${h.id}`, tone: "amber", icon: Flame, message: `Keep your ${s}-day streak: ${h.name}`, detail: "Not done yet today", tab: "habits", time: "today" });
  }
  if (others.length) out.push({ id: `habits-${now}-${others.length}`, tone: "neutral", icon: Sprout, message: `${others.length} habit${others.length === 1 ? "" : "s"} left today`, detail: names(others), tab: "habits", time: "today" });
  else if (todays.length) out.push({ id: `habits-done-${now}`, tone: "blue", icon: Trophy, message: `All ${todays.length} habit${todays.length === 1 ? "" : "s"} done today`, detail: "Nice work. Your streaks are safe.", tab: "habits", time: "today" });
  if (sleep) out.push({ id: `sleep-${now}`, tone: "neutral", icon: Moon, message: "Log last night's sleep", detail: "Bed and wake time", tab: "habits", time: "today" });

  // Habits missed yesterday (planned, not done, not skipped).
  const y = addDays(now, -1);
  const missedY = active.filter((h) => isPlanned(h, y) && !isSkipped(index.get(h.id)?.get(y)) && !isDone(h, index.get(h.id)?.get(y)));
  if (missedY.length) out.push({ id: `habits-missed-${y}`, tone: "red", icon: AlertCircle, message: `Missed yesterday: ${missedY.length} habit${missedY.length === 1 ? "" : "s"}`, detail: names(missedY), tab: "habits", time: "yesterday" });
  return out;
}

/**
 * The notification bell, like Pacewise's: a round button with a red count of unread notifications. It lists missed
 * tasks, today's tasks (and ones starting within the hour), habits left today, streaks at risk, sleep to log, and
 * habits missed yesterday. Click one to open its section. Mark all read / clear one; remembered on this device.
 */
export function NotificationBell({ refreshKey, onNavigate, tab = false }: { refreshKey: number; onNavigate: (tab: "tasks" | "habits") => void; /** Phones: shown as an item of the bottom tab bar (the panel opens upwards). */ tab?: boolean }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [index, setIndex] = useState<EntryIndex>(new Map());
  const [seen, setSeen] = useState<{ read: string[]; gone: string[] }>({ read: [], gone: [] });
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const column = useRef<HTMLDivElement>(null);

  useEffect(() => setSeen(loadSeen()), []);
  const load = useCallback(async () => {
    const now = today();
    const [t, h, e] = await Promise.allSettled([todoApi.tasks(), habitApi.list(), habitApi.entries(addDays(now, -60), now)]);
    if (t.status === "fulfilled") setTasks(t.value);
    if (h.status === "fulfilled") setHabits(h.value);
    if (e.status === "fulfilled") setIndex(indexEntries(e.value));
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);
  // Every 5 minutes: "starts soon" and the day change stay current.
  useEffect(() => { const id = setInterval(() => { setTick((n) => n + 1); void load(); }, 5 * 60_000); return () => clearInterval(id); }, [load]);

  const notes = useMemo(() => {
    const d = new Date();
    return build(tasks, habits, index, today(), d.getHours() * 60 + d.getMinutes()).filter((n) => !seen.gone.includes(n.id));
  }, [tasks, habits, index, seen.gone, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = notes.filter((n) => !seen.read.includes(n.id)).length;

  const update = (next: { read: string[]; gone: string[] }) => { setSeen(next); saveSeen(next); };
  const markAll = () => update({ ...seen, read: [...new Set([...seen.read, ...notes.map((n) => n.id)])] });
  const clear = (id: string) => update({ read: seen.read, gone: [...seen.gone, id] });
  const clearAll = () => update({ read: seen.read, gone: [...new Set([...seen.gone, ...notes.map((n) => n.id)])] });

  useEffect(() => {
    if (!open) return;
    void load();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    // The page behind stays still while the centre is open.
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); html.style.overflow = overflow; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {tab ? (
        <button ref={button} type="button" data-tour="alerts" onClick={() => setOpen((o) => !o)} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} aria-haspopup="dialog"
          className="flex flex-1 flex-col items-center gap-[3px] pb-1 pt-1.5 text-[10px] font-medium tracking-[0.01em]" style={{ color: open ? "#3478F6" : "#8C8F98" }}>
          <span className="relative">
            <TabIcon name="alerts" active={open} />
            {unread > 0 && <span className="absolute -right-2.5 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#F2453D] px-1 text-[10px] font-semibold leading-none text-white">{unread > 9 ? "9+" : unread}</span>}
          </span>
          Alerts
        </button>
      ) : (
      <button ref={button} type="button" data-tour="alerts" onClick={() => setOpen((o) => !o)} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} aria-haspopup="dialog"
        className="pw-circle-btn relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#3478F6] transition-transform active:scale-95">
        <Bell className="h-[18px] w-[18px]" strokeWidth={1.9} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#F2453D] px-1 text-[11px] font-semibold leading-none text-white ring-2 ring-canvas">{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      )}
      {open && createPortal(
        // Notification Centre, as on a Mac: the whole page behind blurs and darkens; a large title with a round close
        // button, frosted cards (icon tile, bold title, time at the top right, the text below), and round pills under
        // them. A tap on the empty space closes it.
        <div className="nc-backdrop nc-fade fixed inset-0 z-[120]" onClick={(e) => { if (e.target === e.currentTarget || e.target === column.current) setOpen(false); }}>
          <div ref={column} data-tour="alerts-panel" role="dialog" aria-label="Notification Centre"
            className="ml-auto flex h-full w-full max-w-[400px] flex-col px-3 pb-4 pt-[max(14px,env(safe-area-inset-top))] sm:pr-4">
            <div className="nc-slide flex items-center justify-between gap-3 px-1.5 pb-3">
              <h2 className="text-[26px] font-bold tracking-[-0.015em] text-ink">Notification Centre</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="nc-pill grid h-8 w-8 shrink-0 place-items-center rounded-full active:scale-95">
                <X className="h-4 w-4" strokeWidth={2.25} />
              </button>
            </div>
            <div className="-mx-2 -mt-2 flex min-h-0 flex-col gap-2.5 overflow-y-auto px-2 pt-2" style={{ scrollbarWidth: "none" }}>
              {notes.length === 0
                ? <p className="nc-slide py-10 text-center text-[15px] font-medium text-ink-faint">No Notifications</p>
                : notes.map((n, i) => {
                  const Icon = n.icon;
                  const read = seen.read.includes(n.id);
                  return (
                    <SwipeToClear key={n.id} onClear={() => clear(n.id)} className="nc-slide group relative shrink-0" style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}>
                      <button type="button" onClick={() => { update({ ...seen, read: [...new Set([...seen.read, n.id])] }); setOpen(false); onNavigate(n.tab); }}
                        className={cn("nc-card flex w-full items-start gap-3.5 rounded-[22px] px-4 py-3.5 text-left transition-opacity", read && "opacity-75")}>
                        <span className="nc-tile mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-[10px] text-white" style={{ backgroundColor: TILE[n.tone] }}>
                          <Icon className="h-[22px] w-[22px]" strokeWidth={2} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span className={cn("min-w-0 flex-1 truncate text-[15px] leading-snug text-ink", read ? "font-medium" : "font-semibold")}>{n.message}</span>
                            <span className="shrink-0 text-[13px] text-ink-faint">{n.time}</span>
                          </span>
                          <span className="mt-0.5 block line-clamp-3 text-[15px] leading-snug text-ink/85">{n.detail}</span>
                          {!read && <span className="sr-only">Unread</span>}
                        </span>
                      </button>
                      {/* Clear: a small round × on the card's top left corner, shown on hover (swipe on touch screens). */}
                      <button type="button" onClick={() => clear(n.id)} aria-label="Clear notification"
                        className="nc-pill absolute -left-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100">
                        <X className="h-3 w-3" strokeWidth={2.75} />
                      </button>
                    </SwipeToClear>
                  );
                })}
            </div>
            {notes.length > 0 && (
              <div className="nc-slide flex shrink-0 items-center justify-center gap-2 pt-4">
                {unread > 0 && (
                  <button type="button" onClick={markAll} className="nc-pill flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] font-medium active:scale-95">
                    <CheckCheck className="h-4 w-4" /> Mark all read
                  </button>
                )}
                <button type="button" onClick={clearAll} aria-label="Clear all" title="Clear all" className="nc-pill grid h-9 w-9 place-items-center rounded-full active:scale-95">
                  <X className="h-4 w-4" strokeWidth={2.25} />
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * A notification card that is swiped away to clear it: drag it left or right past about a third of its width and it
 * slides off; less, and it springs back. Up and down still scroll the list, and a swipe never counts as a tap.
 */
function SwipeToClear({ onClear, className, style: css, children }: { onClear: () => void; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const g = useRef<{ x: number; y: number; dx: number; lock: "x" | "y" | null } | null>(null);
  const swiped = useRef(false);
  const style = (transform: string, opacity: string, ms: number) => {
    const s = el.current?.style;
    if (!s) return;
    s.transition = ms ? `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${ms}ms ease-out` : "none";
    s.transform = transform;
    s.opacity = opacity;
  };
  const end = () => {
    const s = g.current;
    g.current = null;
    if (!s || s.lock !== "x") return;
    const w = el.current?.offsetWidth ?? 300;
    if (Math.abs(s.dx) > w * 0.3) {
      style(`translateX(${Math.sign(s.dx) * w * 1.15}px)`, "0", 200);
      try { navigator.vibrate?.(8); } catch { /* not supported */ }
      window.setTimeout(onClear, 190);
    } else style("", "", 220);
  };
  return (
    <div ref={el} className={className} style={{ ...css, touchAction: "pan-y" }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        g.current = { x: e.clientX, y: e.clientY, dx: 0, lock: null };
        swiped.current = false;
      }}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (!s.lock) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
          s.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
          if (s.lock === "x") el.current?.setPointerCapture(e.pointerId);
        }
        if (s.lock !== "x") return;
        swiped.current = true;
        s.dx = dx;
        const w = el.current?.offsetWidth ?? 300;
        style(`translateX(${dx}px)`, String(1 - Math.min(Math.abs(dx) / w, 1) * 0.6), 0);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      // a swipe is not a tap: the card's buttons do not fire after one
      onClickCapture={(e) => { if (swiped.current) { e.stopPropagation(); e.preventDefault(); swiped.current = false; } }}>
      {children}
    </div>
  );
}
