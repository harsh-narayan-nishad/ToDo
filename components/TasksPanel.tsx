"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LiquidGlass from "@/components/LiquidGlass";
import { TaskPlanner } from "@/components/TaskPlanner";
import { TaskHabits } from "@/components/TaskHabits";
import { TaskOverview } from "@/components/TaskOverview";
import { PanelLoader } from "@/components/WheelSpinner";
import { ArrowRight, ArrowUpRight, BarChart3, CalendarDays, Check, ChevronDown, ChevronRight, Clock, Eye, Lock, MoreHorizontal, NotebookPen, Pencil, Plus, Repeat2, Target, Timer, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, Empty, Pager } from "@/components/ui";
import { EditTaskDialog, LogTimeDialog, NotesPopup, SpentWheel } from "@/components/TaskDialogs";
import { lateFinishAllowed, lockedProblem } from "@/lib/rules";
import { addDays, clock, dayLabel, duration, rangeLabel, today } from "@/lib/days";
import { weekday } from "@/lib/repeat";
import { DropdownMenu, GlassDropdown } from "@/components/GlassDropdown";
import { taskCounts } from "@/components/CountCards";
import { changeEvent, loadEvents, type CalendarItem } from "@/lib/calendar/events";
import { RevealList } from "@/components/RevealList";
import { CONTEST_LOGO, CONTEST_PLATFORMS, contestPlatformOf, taskGoalIds, todoApi, type ContestPlatform, type Priority, type Task } from "@/lib/todo";
import { cn } from "@/lib/utils";
import SpringCheck from "@/components/SpringCheck";
import SwipeRow from "@/components/SwipeRow";
import { TaskReportSheet } from "@/components/TaskReport";
import { GoldCoin } from "@/components/GoldCoin";
import { deadlineLabel, goalsApi, periodLabel, type Goal } from "@/lib/goals";
import { GoalsPanel } from "@/components/GoalsPanel";
import { SettingsSheet } from "@/components/HabitDialogs";
import { ButtonWheel } from "@/components/WheelSpinner";

type Filter = "open" | "done" | "all";
const UP_PAGE = 10;
const RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

/** `neet` = the signed-in user is preparing for NEET: task titles then also search the NEET syllabus and NCERT chapters. */
export function TasksPanel({ onChanged, refreshKey = 0, onOpenHabits, onOpenGoals, neet = false, cse = false, onDueNow, onOpenCalendar }: { onChanged: () => void; refreshKey?: number; onOpenHabits?: () => void; /** Opens the Goals page (a tap on a weekly goal). */ onOpenGoals?: () => void; neet?: boolean; /** A software engineer (CSE): the Contests menu is shown. */ cse?: boolean; onDueNow?: (n: number) => void; onOpenCalendar?: () => void }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [editing, setEditing] = useState<Task | null>(null);
  const [logging, setLogging] = useState<Task | null>(null);
  /** The goals (cached): their names for the small 🎯 line on a task, and this week's goals above the list. */
  const [goals, setGoals] = useState<Goal[]>([]);
  useEffect(() => { goalsApi.list().then(setGoals, () => undefined); }, [refreshKey]);
  const goalNames = useMemo(() => new Map(goals.map((x) => [x.id, x.title])), [goals]);
  /** The task whose report is open. */
  const [reportFor, setReportFor] = useState<Task | null>(null);
  const weekGoals = goals.filter((g) => g.period === "week" && g.status === "open").sort((a, b) => a.dueDay.localeCompare(b.dueDay));
  /** Notes open for this task (the same popup as the option wheel). */
  const [notesFor, setNotesFor] = useState<{ task: Task; view: boolean } | null>(null);
  /** "Link to goals" open for this task: tick any number of goals. */
  const [linkFor, setLinkFor] = useState<Task | null>(null);
  /** Time spent today on the option wheel: the task and what is logged today so far. */
  const [spentFor, setSpentFor] = useState<{ task: Task; today: number } | null>(null);
  async function openSpent(t: Task) {
    try {
      const day = today();
      const logged = (await todoApi.logs(day, day)).filter((l) => l.taskId === t.id).reduce((a, l) => a + l.minutes, 0);
      setSpentFor({ task: t, today: logged });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load the time spent."); }
  }
  /** Sets today's time on a task to `minutes`: logs the extra, or replaces today's logs when it is less. */
  async function saveSpent(t: Task, before: number, minutes: number) {
    const day = today();
    if (minutes > before) await todoApi.logWork(t.id, day, minutes - before, "");
    else {
      for (const l of (await todoApi.logs(day, day)).filter((x) => x.taskId === t.id)) await todoApi.removeLog(l.id);
      if (minutes > 0) await todoApi.logWork(t.id, day, minutes, "");
    }
    replace({ ...t, loggedMinutes: Math.max(0, (t.loggedMinutes ?? 0) - before + minutes) });
    onChanged();
  }
  const [deleting, setDeleting] = useState<Task | null>(null);
  /** "Stop repeating" asked for this day of a repeating task. */
  const [stopping, setStopping] = useState<Task | null>(null);
  const [planning, setPlanning] = useState(false);
  const [overview, setOverview] = useState(false);

  /**
   * Today's own calendar events (added in the Calendar or in Pacewise, not To-do tasks): shown here too, so everything
   * planned for today is on the home screen. To-do's own copies ("todo-…", "todolog-…") are left out (they are the tasks).
   */
  const [calToday, setCalToday] = useState<CalendarItem[]>([]);
  const load = useCallback(async () => {
    void loadEvents("").then((all) => {
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const end = new Date(start); end.setDate(end.getDate() + 1);
      setCalToday(all
        .filter((e) => !e.id.startsWith("todo-") && !e.id.startsWith("todolog-") && new Date(e.start) < end && new Date(e.end) > start)
        .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start)));
    }, () => undefined);
    try { setTasks(await todoApi.tasks()); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Could not load tasks."); }
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);

  /** Coding contests: every upcoming contest of each platform switched on is a task (and so in the calendar too). */
  const [contests, setContests] = useState<ContestPlatform[] | null>(null);
  const [contestBusy, setContestBusy] = useState(false);
  /** The priority each platform's contest tasks get ("high" until one is chosen). */
  const [contestPriority, setContestPriority] = useState<Partial<Record<ContestPlatform, Priority>>>({});
  useEffect(() => {
    if (!cse) { setContests(null); return; }
    void todoApi.contests().then((r) => { setContests(r.platforms); setContestPriority(r.priorities ?? {}); if (r.added > 0 || r.changed) { void load(); onChanged(); } }, () => undefined);
  }, [load, onChanged, cse]);
  /** A platform's priority, picked from its dropdown. */
  async function pickContestPriority(p: ContestPlatform, next: Priority) {
    const was = contestPriority[p] ?? "high";
    if (next === was) return;
    setContestPriority((cur) => ({ ...cur, [p]: next }));
    try {
      const r = await todoApi.setContestPriority(p, next);
      setContestPriority(r.priorities);
      if (r.changed > 0) { await load(); onChanged(); }
    } catch (e) {
      setContestPriority((cur) => ({ ...cur, [p]: was }));
      setError(e instanceof Error ? e.message : "Could not change the priority.");
    }
  }
  async function toggleContest(p: ContestPlatform) {
    if (contestBusy || contests === null) return;
    setContestBusy(true);
    try {
      const r = await todoApi.setContests(p, !contests.includes(p));
      setContests(r.platforms);
      if (r.added > 0 || r.removed > 0) { await load(); onChanged(); }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update contests."); }
    finally { setContestBusy(false); }
  }
  const contestToggle = cse && contests !== null && (
    <GlassDropdown soft keepOpen label="Contests" className="w-40" value="" menuMinWidth={300}
      display={contestBusy ? "Contests…" : contests.length ? `Contests · ${contests.length}` : "Contests"}
      groups={[{ title: "Add contests as tasks · priority", items: CONTEST_PLATFORMS.map((p) => ({ id: p.id, label: p.label, meta: contests.includes(p.id) ? "On" : "Off",
        extra: <PriorityPicker value={contestPriority[p.id] ?? "high"} onChange={(v) => void pickContestPriority(p.id, v)} label={`${p.label} contests priority`} /> })) }]}
      onSelect={(id) => void toggleContest(id as ContestPlatform)} />
  );
  // The tour's practice task lives on this screen only: when the tour ends, it goes.
  useEffect(() => {
    const drop = () => setTasks((list) => (list ? list.filter((t) => !t.id.startsWith("tour-")) : list));
    window.addEventListener("pw-tour-end", drop);
    return () => window.removeEventListener("pw-tour-end", drop);
  }, []);

  const replace = (t: Task) => setTasks((list) => (list ?? []).map((x) => (x.id === t.id ? { ...x, ...t } : x)));

  /** Tasks just ticked done: shown checked and sliding away for a moment before they move to Done. */
  const [celebrating, setCelebrating] = useState<Set<string>>(new Set());
  /** Coins the server paid for a task just finished (shown in its "+10" while it slides away). */
  const [earned, setEarned] = useState<Map<string, number>>(new Map());
  async function toggle(t: Task) {
    const status = t.status === "done" ? "open" : "done";
    if (status === "done") {
      if (celebrating.has(t.id)) return;
      setCelebrating((s) => new Set(s).add(t.id));
      try { navigator.vibrate?.(12); } catch { /* not supported */ }
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // The tour's practice task (made on this screen only): ticking it off just removes it.
      const practice = t.id.startsWith("tour-");
      try {
        const wait = new Promise((r) => setTimeout(r, reduced ? 200 : 750));
        if (practice) {
          await wait;
          setTasks((list) => (list ?? []).filter((x) => x.id !== t.id));
        } else {
          const req = todoApi.update(t.id, { status }).then((s) => { if (s.coins) setEarned((m) => new Map(m).set(t.id, s.coins!)); return s; });
          const [saved] = await Promise.all([req, wait]);
          replace(saved);
        }
        onChanged();
      } catch (e) { setError(e instanceof Error ? e.message : "Could not update."); }
      finally { setCelebrating((s) => { const n = new Set(s); n.delete(t.id); return n; }); }
      return;
    }
    replace({ ...t, status });
    try { replace(await todoApi.update(t.id, { status })); onChanged(); } catch (e) { replace(t); setError(e instanceof Error ? e.message : "Could not update."); }
  }

  const now = today();
  /** Every group is paged (10 a page): a plan can add many tasks. Back to page 1 when the filter changes. */
  const [pages, setPages] = useState<Record<string, number>>({});
  useEffect(() => setPages({}), [filter]);
  const groups = useMemo(() => {
    const list = (tasks ?? []).filter((t) => filter === "all" || t.status === filter);
    // By due day (as before), then by start time within the day (tasks without a time first), then priority.
    const sort = (a: Task, b: Task) => a.dueDay.localeCompare(b.dueDay) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || RANK[a.priority] - RANK[b.priority];
    const open = list.filter((t) => t.status === "open").sort(sort);
    return [
      // Overdue: only what can still be ticked off (its one grace day). After that a day is Missed: it leaves To do,
      // and is listed under All and in Profile → Overdue (with a report for each).
      { key: "overdue", title: "Overdue", items: open.filter((t) => t.dueDay < now && lateFinishAllowed(t, now)) },
      { key: "today", title: "Today", items: open.filter((t) => t.startDay <= now && t.dueDay >= now) },
      // Upcoming only under All, so To do stays about what is due now.
      // Upcoming: date-wise, by the day each starts (then its time, then priority), shown under date headings.
      { key: "upcoming", title: "Upcoming", items: filter === "all" ? open.filter((t) => t.startDay > now).sort((a, b) => a.startDay.localeCompare(b.startDay) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || RANK[a.priority] - RANK[b.priority]) : [] },
      { key: "done", title: "Done", items: list.filter((t) => t.status === "done").sort((a, b) => (b.completedDay ?? "").localeCompare(a.completedDay ?? "")) },
      { key: "missed", title: "Missed", items: filter === "all" ? open.filter((t) => t.dueDay < now && !lateFinishAllowed(t, now)).reverse() : [] },
    ].filter((g) => g.items.length > 0);
  }, [tasks, filter, now]);

  const upcomingCount = (tasks ?? []).filter((t) => t.status === "open" && t.startDay > now).length;
  /**
   * Upcoming (by the day each starts) and Done (by the day each was finished) are shown date-wise: one heading per day,
   * week or month (each list's own dropdown), each with how many tasks it has in all.
   */
  const [upBy, setUpBy] = useState<UpBy>("day");
  const [doneBy, setDoneBy] = useState<UpBy>("day");
  const byOf = (key: string) => (key === "done" ? doneBy : upBy);
  const periodCounts = useMemo(() => {
    const out = new Map<string, Map<string, number>>();
    for (const g of groups) {
      if (!DATED.includes(g.key)) continue;
      const m = new Map<string, number>();
      for (const t of g.items) { const k = periodOf(datedDay(g.key, t), g.key === "done" ? doneBy : upBy, now).key; m.set(k, (m.get(k) ?? 0) + 1); }
      out.set(g.key, m);
    }
    return out;
  }, [groups, upBy, doneBy, now]);
  /** A group's current page, kept in range when tasks are added or removed. */
  const page = (key: string, n: number) => Math.min(pages[key] ?? 1, Math.max(1, Math.ceil(n / UP_PAGE)));

  /** For the phone greeting ("You have work today"). */
  const counts = useMemo(() => taskCounts(tasks ?? [], now), [tasks, now]);
  /** A calendar event ticked off here is marked done in the calendar itself ("✓ " title, outline style), like a finished task. */
  const evDone = (e: CalendarItem) => e.title.startsWith("✓ ");
  const [calCelebrating, setCalCelebrating] = useState<Set<string>>(new Set());
  useEffect(() => { if (tasks) onDueNow?.(counts.today + counts.overdue + calToday.filter((e) => !evDone(e)).length); }, [tasks, counts, calToday, onDueNow]);
  async function toggleEvent(e: CalendarItem) {
    const finishing = !evDone(e);
    const next: CalendarItem = finishing ? { ...e, title: `✓ ${e.title}`, variant: "outline" } : { ...e, title: e.title.replace(/^✓ /, ""), variant: "primary" };
    try {
      if (finishing) {
        if (calCelebrating.has(e.id)) return;
        setCalCelebrating((s) => new Set(s).add(e.id));
        try { navigator.vibrate?.(12); } catch { /* not supported */ }
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        await Promise.all([changeEvent("", e.id, { title: next.title, variant: next.variant }), new Promise((r) => setTimeout(r, reduced ? 200 : 750))]);
      } else {
        await changeEvent("", e.id, { title: next.title, variant: next.variant });
      }
      setCalToday((list) => list.map((x) => (x.id === e.id ? next : x)));
      onChanged();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update."); }
    finally { setCalCelebrating((s) => { if (!s.has(e.id)) return s; const n = new Set(s); n.delete(e.id); return n; }); }
  }
  /** Today's calendar events: open ones under To do, ticked-off ones under Done, all under All. */
  const calShown = calToday.filter((e) => filter === "all" || (filter === "done" ? evDone(e) : !evDone(e) || calCelebrating.has(e.id)));
  const showCal = calShown.length > 0;
  const calSection = showCal ? <CalendarToday key="calendar" events={calShown} onOpen={onOpenCalendar} onToggle={(e) => void toggleEvent(e)} celebrating={calCelebrating} /> : null;

  const habitsSection = <TaskHabits key="habits" refreshKey={refreshKey} onlyDone={filter === "done"} hideDone={filter === "open"} onChanged={onChanged} onOpenHabits={onOpenHabits} />;

  return (
    <div className="flex flex-col gap-8 pb-40">
      {/* Phones: To do / Done / All and Overview in one dropdown. */}
      <div className="flex items-center gap-3 md:hidden">
        <GlassDropdown soft label="Show" className="w-32" value={filter} display={filter === "open" ? "To do" : filter === "done" ? "Done" : "All"}
          groups={[
            { title: "Show", items: [
              { id: "open", label: "To do", meta: tasks ? String(tasks.filter((t) => t.status === "open").length) : undefined },
              { id: "done", label: "Done", meta: tasks ? String(tasks.filter((t) => t.status === "done").length) : undefined },
              { id: "all", label: "All", meta: tasks ? String(tasks.length) : undefined },
            ] },
            ...(tasks ? [{ title: "", items: [{ id: "overview", label: "Overview" }] }] : []),
          ]}
          onSelect={(id) => (id === "overview" ? setOverview(true) : setFilter(id as Filter))} />
      </div>
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        {(["open", "done", "all"] as Filter[]).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? "primary" : "outline"} onClick={() => setFilter(f)}>{f === "open" ? "To do" : f === "done" ? "Done" : "All"}</Button>
        ))}
        {tasks && <Button size="sm" variant="outline" onClick={() => setOverview(true)}><BarChart3 className="h-4 w-4" />Overview</Button>}
      </div>

      {error && <p className="text-sm text-accent-extreme" role="alert">{error}</p>}
      {tasks === null && !error && <PanelLoader label="Loading tasks" />}
      {/* This week's goals, just above the tasks (not under Done). */}
      {/* Shown only when there are goals this week (nothing at all otherwise). */}
      {tasks !== null && filter !== "done" && weekGoals.length > 0 && (
        <WeekGoals goals={weekGoals} total={goals.filter((g) => g.status === "open").length} onChanged={() => { void goalsApi.list().then(setGoals, () => undefined); onChanged(); }}
          onReach={async (g) => { const saved = await goalsApi.update(g.id, { status: "done" }); setGoals((l) => l.map((x) => (x.id === g.id ? saved : x))); onChanged(); }} />
      )}
      {tasks !== null && groups.length === 0 && !showCal && <Empty>{filter === "done" ? "Nothing finished yet." : filter === "open" && upcomingCount > 0 ? `Nothing due today. ${upcomingCount} upcoming task${upcomingCount === 1 ? " is" : "s are"} under All.` : "No tasks yet. Tap + to add one. It also appears in your Pacewise calendar."}</Empty>}

      {groups.flatMap((g, i) => [
        // Today's habits sit right after the tasks for now (Overdue, Today), before Upcoming and Done.
        ...((g.key === "upcoming" || g.key === "done" || g.key === "missed") && (i === 0 || groups[i - 1].key === "overdue" || groups[i - 1].key === "today") ? [calSection, habitsSection] : []),
        <section key={g.key}>
          <h2 className={cn("mb-3 flex items-center justify-between gap-3 text-sm uppercase tracking-wide", g.key === "overdue" || g.key === "missed" ? "text-accent-extreme" : "text-ink-muted")}>
            {/* "Today's Task" style headings. */}
            <span className={cn("text-lg font-medium normal-case tracking-normal", g.key !== "overdue" && g.key !== "missed" && "text-ink")}>{g.key === "today" ? "Today’s Task" : g.title} <span className="text-sm font-normal text-ink-faint">{g.items.length}</span></span>
            {DATED.includes(g.key) && <span className="shrink-0 normal-case tracking-normal"><UpcomingByPicker list={g.title} value={byOf(g.key)} onChange={(v) => { (g.key === "done" ? setDoneBy : setUpBy)(v); setPages((cur) => ({ ...cur, [g.key]: 1 })); }} /></span>}
          </h2>
          {/* Tasks pop in and out as they scroll into and out of view (see RevealList). */}
          {(() => {
            const shown = g.items.slice((page(g.key, g.items.length) - 1) * UP_PAGE, page(g.key, g.items.length) * UP_PAGE);
            const row = (t: Task) => (
              <TaskRow key={t.id} task={t} celebrating={celebrating.has(t.id)} coins={earned.get(t.id)} goal={taskGoalIds(t).map((id) => goalNames.get(id)).filter(Boolean).join(", ") || undefined} onToggle={() => void toggle(t)} onEdit={() => setEditing(t)} onLog={() => setLogging(t)} onDelete={() => setDeleting(t)}
                onLinkGoals={() => setLinkFor(t)} onStopRepeat={t.seriesId ? () => setStopping(t) : undefined}
                onNotes={() => setNotesFor({ task: t, view: false })} onViewNotes={() => setNotesFor({ task: t, view: true })} onSpent={() => void openSpent(t)} onReport={() => setReportFor(t)} />
            );
            if (!DATED.includes(g.key)) return <RevealList className="flex flex-col gap-3">{shown.map(row)}</RevealList>;
            // Date-wise (Upcoming, Done): this page's tasks under their day / week / month, with that period's full count.
            const upCounts = periodCounts.get(g.key) ?? new Map<string, number>();
            const buckets: { key: string; title: string; items: Task[] }[] = [];
            for (const t of shown) {
              const p = periodOf(datedDay(g.key, t), byOf(g.key), now);
              if (buckets[buckets.length - 1]?.key === p.key) buckets[buckets.length - 1].items.push(t);
              else buckets.push({ ...p, items: [t] });
            }
            return (
              <div className="flex flex-col gap-5">
                {buckets.map((bk) => (
                  <div key={bk.key}>
                    <p className="mb-2 flex items-baseline gap-2 px-1 text-[14px] font-semibold text-ink">{bk.title}<span className="text-[13px] font-normal text-ink-faint">{upCounts.get(bk.key) ?? bk.items.length} {(upCounts.get(bk.key) ?? bk.items.length) === 1 ? "task" : "tasks"}</span></p>
                    <RevealList className="flex flex-col gap-3">{bk.items.map(row)}</RevealList>
                  </div>
                ))}
              </div>
            );
          })()}
          {g.items.length > UP_PAGE && <div className="mt-3"><Pager page={page(g.key, g.items.length)} total={g.items.length} limit={UP_PAGE} onPage={(n) => setPages((cur) => ({ ...cur, [g.key]: n }))} /></div>}
        </section>,
      ])}
      {tasks !== null && !groups.some((g) => g.key === "upcoming" || g.key === "done" || g.key === "missed") && calSection}
      {tasks !== null && !groups.some((g) => g.key === "upcoming" || g.key === "done" || g.key === "missed") && habitsSection}

      {overview && <TaskOverview tasks={tasks ?? []} onClose={() => setOverview(false)} />}
      {/* + opens the task planner: every task is added there (one task or many, over one day or many). */}
      <AddButton onClick={() => setPlanning(true)} />
      {planning && <TaskPlanner neet={neet} contests={contestToggle || undefined} onClose={() => setPlanning(false)} onCreated={(list) => { setTasks((cur) => [...list, ...(cur ?? [])]); onChanged(); }} />}

      {reportFor && <TaskReportSheet task={tasks?.find((x) => x.id === reportFor.id) ?? reportFor} tasks={tasks ?? []} goals={goals} onClose={() => setReportFor(null)}
        onAddNote={() => { const cur = tasks?.find((x) => x.id === reportFor.id) ?? reportFor; setNotesFor({ task: cur, view: false }); }} />}
      {linkFor && (
        <LinkGoalsSheet task={linkFor} goals={goals} onClose={() => setLinkFor(null)}
          onSave={async (ids) => { replace(await todoApi.update(linkFor.id, { goalIds: ids })); void goalsApi.list().then(setGoals, () => undefined); onChanged(); }} />
      )}
      {notesFor && (
        <NotesPopup title={`${notesFor.view ? "Notes" : "Add note"} · ${notesFor.task.title}`} value={notesFor.task.notes ?? ""} readOnly={notesFor.view} onClose={() => setNotesFor(null)}
          onSave={async (notes) => { replace(await todoApi.update(notesFor.task.id, { notes })); onChanged(); }} />
      )}
      {spentFor && (
        <SpentWheel title={spentFor.task.title} value={spentFor.today} planned={planned(spentFor.task)} onClose={() => setSpentFor(null)}
          onSave={(m) => saveSpent(spentFor.task, spentFor.today, m)} />
      )}
      {editing && <EditTaskDialog task={editing} onClose={() => setEditing(null)} onSaved={(t) => { replace(t); onChanged(); }} />}
      {logging && (
        <LogTimeDialog task={logging} onClose={() => setLogging(null)} onLogged={(m) => { replace({ ...logging, loggedMinutes: (logging.loggedMinutes ?? 0) + m }); onChanged(); }} />
      )}
      {stopping && stopping.seriesId && (
        <ConfirmDialog title={`Stop repeating “${stopping.title}”?`} danger confirmLabel="Stop repeating"
          body="Its days still to come are removed from To-do and your Pacewise calendar. Days already past stay in your history."
          onClose={() => setStopping(null)}
          onConfirm={async () => { await todoApi.stopSeries(stopping.seriesId!); await load(); onChanged(); }} />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete task?"
          body={(fromCalendar) => fromCalendar
            ? `“${deleting.title}” is removed from your list and from your Pacewise calendar, including its work blocks. The hours you logged stay in your history.`
            : `“${deleting.title}” is removed from your list. It stays on your Pacewise calendar. The hours you logged stay in your history.`}
          checkbox={{ label: "Also delete from calendar", hint: "Removes it and its work blocks from your entire Pacewise calendar.", initial: true }}
          confirmLabel="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={async (_reason, fromCalendar) => {
            await todoApi.remove(deleting.id, !fromCalendar);
            setTasks((list) => (list ?? []).filter((x) => x.id !== deleting.id));
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function TaskRow({ task: t, celebrating = false, coins, goal, onLinkGoals, onStopRepeat, onToggle, onEdit, onLog, onDelete, onNotes, onViewNotes, onSpent, onReport }: { task: Task; celebrating?: boolean; onToggle: () => void; onEdit: () => void; onLog: () => void; onDelete: () => void; onNotes: () => void; onViewNotes: () => void; onSpent: () => void; /** Opens this task's report. */ onReport: () => void; /** Coins the server paid for finishing it just now. */ coins?: number; /** The goal it counts toward. */ goal?: string; /** Link to goals (any number). */ onLinkGoals: () => void; /** A day of a repeating task: stop it repeating. */ onStopRepeat?: () => void }) {
  const done = t.status === "done" || celebrating;
  /** An official contest (added from the platform's list): its title starts with the platform's logo. */
  const platform = contestPlatformOf(t.notes);
  const logo = platform && (
    <img src={CONTEST_LOGO[platform]} alt={CONTEST_PLATFORMS.find((p) => p.id === platform)?.label ?? ""} title={`Official ${CONTEST_PLATFORMS.find((p) => p.id === platform)?.label ?? ""} contest`}
      width={20} height={20} className={cn("mr-2 inline-block h-5 w-5 rounded-[5px] bg-white object-contain p-[2px] align-[-4px] ring-1 ring-black/10", done && "opacity-50")} />
  );
  /** Past days are read-only: no ticking, logging, editing or deleting. */
  const locked = lockedProblem(t, today());
  /** Overdue since yesterday: still can be ticked done today (only that). */
  const lateOk = !celebrating && lateFinishAllowed(t, today());
  const tickTitle = lateOk ? "Overdue since yesterday: you can still tick it done today" : (locked ?? undefined);
  return (
    <li data-task-title={t.title} data-task-id={t.id} className={cn(celebrating && "task-done-out")}>
      {/*
        Phones: one symmetric grid. Row 1: the day and time, with the ⋯ menu on the right. Row 2: a round check beside
        the title. Below: the link / notes and the chips, all on the title's left edge. Same 16px inset on every side.
      */}
      {/* Swipe the card left for its actions: Delete (a full swipe asks, as the menu's Delete does), Edit, Note. */}
      <SwipeRow height="auto" bare collapse={false} radius={20} actionWidth={70} rowColor="transparent" textColor="rgb(var(--ink))" actionColor="#FF453A"
        label={t.title} className="pw-card"
        actions={locked ? [] : [
          { id: "delete", label: "Delete", icon: <Trash2 size={20} strokeWidth={2} />, onSelect: onDelete },
          { id: "edit", label: "Edit", icon: <Pencil size={20} strokeWidth={2} />, color: "#0A84FF", onSelect: onEdit },
          { id: "note", label: "Note", icon: <NotebookPen size={20} strokeWidth={2} />, color: "#5E5CE6", onSelect: onNotes },
        ]}>
      <div className="pw-card grid grid-cols-[22px_minmax(0,1fr)_32px] items-center gap-x-3 gap-y-1.5 rounded-[22px] bg-canvas-raised px-4 py-3.5">
        {/* The day, time and length: tap to set the time spent on the option wheel. */}
        <button type="button" onClick={onSpent} disabled={!!locked} aria-label={`${rangeLabel(t.startDay, t.dueDay)}${t.startTime ? `, ${clock(t.startTime)}` : ""}. Set the time spent`} title={locked ? undefined : "Set the time spent"}
          className="col-start-2 -mx-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 rounded-md px-1 py-0.5 text-left text-[13px] text-ink-muted transition-colors active:bg-overlay/[0.08] disabled:active:bg-transparent">
          <span className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden />{rangeLabel(t.startDay, t.dueDay)}</span>
          {t.startTime && <span className="flex items-center gap-1"><Timer className="h-3.5 w-3.5" aria-hidden />{clock(t.startTime)}{planned(t) ? ` · ${duration(planned(t)!)}` : ""}</span>}
        </button>
        <div className="col-start-3 row-start-1 flex justify-end">
          {!locked && <MoreMenu compact onLog={onLog} onEdit={onEdit} onDelete={onDelete} onNotes={onNotes} onLinkGoals={onLinkGoals} onStopRepeat={onStopRepeat} onViewNotes={t.notes?.trim() ? onViewNotes : undefined} onReport={onReport} />}
        </div>

        <SpringCheck checked={done} onChange={() => onToggle()} disabled={!!locked && !lateOk && !celebrating} title={tickTitle} ariaLabel={done ? "Mark as not done" : "Mark as done"}
          boxSize={22} boxRadius={7} className={cn("col-start-1 row-start-2 self-start", celebrating && "check-burst")}>
          {celebrating && !!coins && <CoinPop amount={coins} />}
        </SpringCheck>
        <button type="button" onClick={onReport} title="Task report" className={cn("col-span-2 col-start-2 row-start-2 block min-w-0 break-words text-left text-[17px] font-medium leading-[22px] tracking-[-0.01em]", done ? "text-ink-faint line-through" : "text-ink")}>{logo}{t.title}</button>

        {t.notes?.trim() && <NotesText notes={t.notes} platform={platform} className="col-span-2 col-start-2 text-[14px] leading-snug text-ink-muted" />}
        <div className="col-span-2 col-start-2 mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-muted">
          <PriorityChip priority={t.priority} />
          {t.seriesId && t.repeatUntil && <Chip title={`Repeats on ${t.repeatDays ?? 0} days, until ${t.repeatUntil}`}><Repeat2 className="h-3 w-3" aria-hidden />until {repeatEnd(t.repeatUntil)}</Chip>}
          {goal && <Chip title={`Counts toward: ${goal}`}><Target className="h-3 w-3 shrink-0 text-[#FF9500]" aria-hidden /><span className="max-w-[160px] truncate">{goal}</span></Chip>}
          {(t.loggedMinutes ?? 0) > 0 && <Chip title="Time logged"><Clock className="h-3 w-3" aria-hidden />{duration(t.loggedMinutes ?? 0)}</Chip>}
          {done && t.completedDay && <Chip>finished {rangeLabel(t.completedDay, t.completedDay).toLowerCase()}</Chip>}
          {locked && (lateOk ? <Chip title={tickTitle} className="text-[#FF9500]">last day to tick off</Chip> : <Chip title={locked}><Lock className="h-3 w-3" aria-hidden />locked</Chip>)}
        </div>
      </div>
      </SwipeRow>
    </li>
  );
}

/**
 * Link to goals: every goal in progress (and any already linked) as a checklist; tick as many as this task serves.
 * Each linked goal counts the task in its progress, report and Goal review.
 */
function LinkGoalsSheet({ task, goals, onClose, onSave }: { task: Task; goals: Goal[]; onClose: () => void; onSave: (ids: string[]) => Promise<void> }) {
  const [ids, setIds] = useState<string[]>(taskGoalIds(task));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = goals.filter((g) => g.status === "open" || ids.includes(g.id)).sort((a, b) => a.dueDay.localeCompare(b.dueDay));
  const toggle = (id: string) => setIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  async function save() {
    setBusy(true); setError(null);
    try { await onSave(ids); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "Could not link the goals."); setBusy(false); }
  }
  return (
    <SettingsSheet label="Link to goals" onClose={onClose}>
      <p className="-mt-1 mb-5 px-1 text-[15px] text-ink-muted">“{task.title}” counts toward every goal you tick.</p>
      {list.length === 0 ? (
        <p className="pw-group mb-6 rounded-[14px] px-4 py-3.5 text-[15px] text-ink-faint">No goals yet. Add one in More → New goal.</p>
      ) : (
        <ul className="pw-group mb-2 overflow-hidden rounded-[14px]">
          {list.map((g, i) => {
            const on = ids.includes(g.id);
            return (
              <li key={g.id}>
                <button type="button" onClick={() => toggle(g.id)} aria-pressed={on} className="flex w-full items-center gap-3 pl-4 text-left transition-colors active:bg-overlay/[0.06]">
                  <span className={cn("grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-2 transition-colors", on ? "border-[#3478F6] bg-[#3478F6] text-white" : "border-overlay/25")}>
                    {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                  <span className={cn("flex min-w-0 flex-1 items-center gap-3 py-3 pr-4", i > 0 && "border-t border-overlay/10")}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] text-ink">{g.title}</span>
                      <span className="block truncate text-[13px] text-ink-muted">{periodLabel(g.period)} · {g.status === "done" ? "reached" : deadlineLabel(g).text}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mb-6 px-4 text-[13px] text-ink-muted">{ids.length === 0 ? "Not linked to any goal." : `Linked to ${ids.length} goal${ids.length === 1 ? "" : "s"}.`}</p>
      {error && <p className="-mt-3 mb-5 px-4 text-[15px] text-accent-extreme" role="alert">{error}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={onClose} disabled={busy} className="h-12 flex-1 rounded-full bg-overlay/[0.08] text-[17px] font-medium text-ink transition-transform active:scale-[0.98] disabled:opacity-40">Cancel</button>
        <button type="button" onClick={() => void save()} disabled={busy}
          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[#3478F6] text-[17px] font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-40">
          {busy ? <ButtonWheel /> : <Check className="h-[18px] w-[18px]" strokeWidth={2.5} />}{busy ? "Saving…" : "Save"}
        </button>
      </div>
    </SettingsSheet>
  );
}

/**
 * This week's goals above the task list. Each card: a round tick to mark it reached right here, the name, the deadline
 * and the days left, its tasks, and a progress ring. "All goals" at the bottom opens every goal (weekly, monthly,
 * quarterly, yearly, long-term) in a sheet, to add, reach, edit or delete them.
 */
function WeekGoals({ goals, total, onReach, onChanged }: { goals: Goal[]; total: number; onReach: (g: Goal) => Promise<void>; onChanged: () => void }) {
  const [all, setAll] = useState(false);
  /** Ticked just now: shown checked for a moment, then it leaves the list. */
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const reach = async (g: Goal) => {
    if (leaving.has(g.id)) return;
    setLeaving((s) => new Set(s).add(g.id));
    try { navigator.vibrate?.(12); } catch { /* not supported */ }
    await Promise.all([onReach(g), new Promise((r) => setTimeout(r, 650))]).catch(() => undefined);
    setLeaving((s) => { const n = new Set(s); n.delete(g.id); return n; });
  };
  return (
    <section>
      <h2 className="mb-3 flex items-center justify-between gap-3 text-sm uppercase tracking-wide text-ink-muted">
        <span className="text-lg font-medium normal-case tracking-normal text-ink">This week's goals <span className="text-sm font-normal text-ink-faint">{goals.length}</span></span>
      </h2>
      {goals.length > 0 && (
        <ul data-reveal-list="" className="flex flex-col gap-3">
          {goals.map((g) => {
            const { total: n, done } = g.tasks;
            const pct = n ? Math.round((done / n) * 100) : 0;
            const d = deadlineLabel(g);
            const ticked = leaving.has(g.id);
            return (
              <li key={g.id} className={cn(ticked && "task-done-out")}>
                {/* Swipe left for Reached (a full swipe reaches it) and All goals. */}
                <SwipeRow height="auto" bare collapse={false} radius={20} actionWidth={70} rowColor="transparent" textColor="rgb(var(--ink))" actionColor="#30D158" label={g.title} className="pw-card"
                  actions={ticked ? [] : [
                    { id: "reached", label: "Reached", icon: <Check size={20} strokeWidth={2.25} />, onSelect: () => void reach(g) },
                    { id: "goals", label: "All goals", icon: <Target size={20} strokeWidth={2} />, color: "#0A84FF", onSelect: () => setAll(true) },
                  ]}>
                <div className="pw-card flex items-center gap-3.5 rounded-[24px] bg-canvas-raised px-4 py-3.5">
                  <SpringCheck checked={ticked} onChange={() => void reach(g)} ariaLabel={`Mark “${g.title}” as reached`} title="Mark as reached" boxSize={26} boxRadius={8} className="shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-[16px] font-medium leading-snug tracking-[-0.01em]", ticked ? "text-ink-faint line-through" : "text-ink")}>{g.title}</p>
                    <p className="mt-0.5 truncate text-[13px] text-ink-muted">
                      {shortDue(g.dueDay)} · <span className={cn("font-medium", d.tone === "late" ? "text-accent-extreme" : d.tone === "soon" ? "text-accent-fast" : "text-ink-muted")}>{d.text}</span>
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-ink-faint">{n ? `${done} of ${n} task${n === 1 ? "" : "s"} done` : "No tasks linked yet"}</p>
                  </div>
                  <ProgressRing pct={ticked ? 100 : pct} />
                </div>
                </SwipeRow>
              </li>
            );
          })}
        </ul>
      )}
      {/* Every goal, of every horizon: the same round pill as "All habits". */}
      <div className="mt-3 flex justify-end">
        <button type="button" onClick={() => setAll(true)} aria-label={`All goals: ${total} in progress`}
          className="pw-circle-btn inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium tabular-nums text-ink active:scale-95">
          {total} in progress <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      {all && (
        <SettingsSheet label="Goals" onClose={() => { setAll(false); onChanged(); }}>
          <GoalsPanel version={0} onChanged={onChanged} />
        </SettingsSheet>
      )}
    </section>
  );
}

/** "Due Sun 29 Nov" (with the year when it is not this year). */
const shortDue = (day: string) => {
  const d = new Date(day + "T12:00");
  return `Due ${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) })}`;
};

/** A small progress ring with the percentage inside (green when complete). */
function ProgressRing({ pct, size = 44 }: { pct: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={`${pct}% done`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={4} className="stroke-overlay/10" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={4} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)}
          className={cn("transition-[stroke-dashoffset] duration-500", pct >= 100 ? "stroke-accent-medium" : "stroke-[#FF9500]")} />
      </svg>
      <span className="absolute text-[11px] font-semibold tabular-nums text-ink">{pct}%</span>
    </span>
  );
}

/** "31 Mar 2027" (the year only when it is not this year). */
const repeatEnd = (day: string) => {
  const d = new Date(day + "T12:00");
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
};

/** The gold coins a finished task earns, popping up from its tick box. */
function CoinPop({ amount }: { amount: number }) {
  return (
    <span className="coin-pop pointer-events-none absolute left-1/2 top-1/2 z-10 flex items-center gap-1 whitespace-nowrap rounded-full bg-canvas-raised/90 py-0.5 pl-0.5 pr-2 text-[12px] font-semibold tabular-nums text-[#D99A0B] shadow-themed" aria-hidden>
      <GoldCoin size={16} />+{amount}
    </span>
  );
}

/** How long a timed task is planned for, in minutes (its start to its end, across days too); null without times. */
function planned(t: Task): number | null {
  if (!t.startTime || !t.endTime) return null;
  const m = (time: string) => { const [h, mm] = time.split(":").map(Number); return h * 60 + mm; };
  const days = Math.round((new Date(t.dueDay + "T12:00").getTime() - new Date(t.startDay + "T12:00").getTime()) / 86_400_000);
  const total = days * 1440 + m(t.endTime) - m(t.startTime);
  return total > 0 ? total : null;
}

/** Today's own calendar events, as cards like the tasks (time and length on top); a tap opens the Calendar. */
function CalendarToday({ events, onOpen, onToggle, celebrating }: { events: CalendarItem[]; onOpen?: () => void; onToggle: (e: CalendarItem) => void; celebrating: Set<string> }) {
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const when = (e: CalendarItem) => {
    if (e.allDay) return "All day";
    const s = new Date(e.start);
    const mins = Math.round((new Date(e.end).getTime() - s.getTime()) / 60_000);
    return `${clock(hhmm(s))}${mins > 0 ? ` · ${duration(mins)}` : ""}`;
  };
  return (
    <section>
      <h2 className="mb-3 text-sm uppercase tracking-wide text-ink-muted">
        <span className="text-lg font-medium normal-case tracking-normal text-ink">From your calendar <span className="text-sm font-normal text-ink-faint">{events.length}</span></span>
      </h2>
      <ul data-reveal-list="" className="flex flex-col gap-3">
        {events.map((e) => {
          const party = celebrating.has(e.id);
          const done = e.title.startsWith("✓ ") || party;
          return (
            <li key={e.id} className={cn(party && "task-done-out")}>
              {/* Swipe left for Done / Not done (a full swipe ticks it) and Calendar. */}
              <SwipeRow height="auto" bare collapse={false} radius={20} actionWidth={70} rowColor="transparent" textColor="rgb(var(--ink))" actionColor={done ? "#8E8E93" : "#30D158"} label={e.title.replace(/^✓ /, "")} className="pw-card"
                actions={party ? [] : [
                  { id: "done", label: done ? "Not done" : "Done", icon: <Check size={20} strokeWidth={2.25} />, onSelect: () => onToggle(e) },
                  ...(onOpen ? [{ id: "calendar", label: "Calendar", icon: <CalendarDays size={20} strokeWidth={2} />, color: "#0A84FF", onSelect: onOpen }] : []),
                ]}>
              <div className="pw-card flex w-full items-start gap-3 rounded-[28px] bg-canvas-raised p-3 pr-3.5">
                {/* The same tick box as a task: ticking marks the event done in the calendar. */}
                <SpringCheck checked={done} onChange={() => onToggle(e)} ariaLabel={done ? "Mark as not done" : "Mark as done"} boxSize={20} boxRadius={6}
                  className={cn("ml-1.5 mt-2.5 shrink-0", party && "check-burst")} />
                <button type="button" onClick={onOpen} className="min-w-0 flex-1 pt-2 text-left">
                  <span className="flex items-center gap-1 text-[13px] text-ink-muted"><Timer className="h-3.5 w-3.5" aria-hidden />{when(e)}</span>
                  <span className={cn("mt-1 block break-words text-[17px] leading-snug", done ? "text-ink-faint line-through" : "text-ink")}>{e.title.replace(/^✓ /, "")}</span>
                  <span className="mt-1 flex items-center gap-1 text-xs text-ink-faint"><CalendarDays className="h-3 w-3" aria-hidden />In your calendar · tap to open</span>
                </button>
              </div>
              </SwipeRow>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Phones: the ⋯ on a task card, with Add note (and View notes when there are some), Log time, Edit and Delete. */
/** Apple system colours, as soft tinted capsules: red, orange and blue for high, medium and low. */
const PRIORITY_CHIP = {
  high: "bg-[#FF3B30]/[0.12] text-[#E0352B]",
  medium: "bg-[#FF9500]/[0.14] text-[#C76E00]",
  low: "bg-[#007AFF]/[0.12] text-[#0066D6]",
} as const;
function PriorityChip({ priority }: { priority: Priority }) {
  return <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-semibold capitalize", PRIORITY_CHIP[priority])}>{priority}</span>;
}
type UpBy = "day" | "week" | "month";
/** The lists shown date-wise, and the day a task is filed under in each: Upcoming by its start, Done by its finish. */
const DATED = ["upcoming", "done"];
const datedDay = (key: string, t: Task) => (key === "done" ? t.completedDay ?? t.dueDay : t.startDay);
const UP_BY: { id: UpBy; label: string }[] = [{ id: "day", label: "Day" }, { id: "week", label: "Week" }, { id: "month", label: "Month" }];
/** The day, week (Monday to Sunday) or month a task starts in: a key to group by and its heading. */
function periodOf(day: string, by: UpBy, now: string): { key: string; title: string } {
  if (by === "day") return { key: day, title: dayLabel(day, now) };
  if (by === "week") {
    const start = addDays(day, -weekday(day));
    const thisWeek = addDays(now, -weekday(now));
    const title = start === thisWeek ? "This week" : start === addDays(thisWeek, 7) ? "Next week" : start === addDays(thisWeek, -7) ? "Last week" : `Week of ${dayLabel(start, now)}`;
    return { key: start, title };
  }
  const d = new Date(`${day}T00:00:00`);
  const sameYear = d.getFullYear() === new Date(`${now}T00:00:00`).getFullYear();
  return { key: day.slice(0, 7), title: d.toLocaleDateString(undefined, { month: "long", ...(sameYear ? {} : { year: "numeric" }) }) };
}
/** A date-wise list's "Group by" dropdown (Upcoming, Done): Day, Week or Month (a quiet pill that opens a small menu). */
function UpcomingByPicker({ list, value, onChange }: { list: string; value: UpBy; onChange: (v: UpBy) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label={`Group ${list.toLowerCase()} by: ${value}`}
        className="pw-circle-btn inline-flex h-9 items-center gap-1.5 rounded-full pl-4 pr-3 text-[13px] font-medium text-ink active:scale-95">
        By {UP_BY.find((o) => o.id === value)?.label.toLowerCase()}
        <ChevronDown className={cn("h-3.5 w-3.5 text-ink-muted transition-transform duration-200", open && "rotate-180")} strokeWidth={2.25} aria-hidden />
      </button>
      {open && (
        <DropdownMenu soft backdrop={false} anchor={trigger} label={`Group ${list.toLowerCase()} by`} value={value} minWidth={180}
          groups={[{ title: "Group by", items: UP_BY }]}
          onSelect={(id) => { setOpen(false); onChange(id as UpBy); }} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
const PRIORITY_OPTIONS: { id: Priority; label: string }[] = [{ id: "high", label: "High" }, { id: "medium", label: "Medium" }, { id: "low", label: "Low" }];
/**
 * A compact priority dropdown (the Contests menu's priority column): a quiet pill with the priority and a chevron; it opens a small High / Medium / Low menu over the Contests menu without closing it.
 */
function PriorityPicker({ value, onChange, label }: { value: Priority; onChange: (p: Priority) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${value}`}
        className="inline-flex h-8 w-[104px] items-center gap-2 rounded-full bg-overlay/[0.07] pl-3 pr-2 text-[14px] font-medium text-ink transition-colors active:bg-overlay/[0.12]">
        <span className="flex-1 text-left">{PRIORITY_OPTIONS.find((o) => o.id === value)?.label}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-200", open && "rotate-180")} strokeWidth={2.25} aria-hidden />
      </button>
      {open && (
        <DropdownMenu soft submenu backdrop={false} anchor={trigger} label={label} value={value} minWidth={180}
          groups={[{ title: "Priority", items: PRIORITY_OPTIONS }]}
          onSelect={(id) => { setOpen(false); onChange(id as Priority); }} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
/** A quiet grey capsule, the same height as the priority chip, so a row of chips lines up. */
function Chip({ children, title, className }: { children: React.ReactNode; title?: string; className?: string }) {
  return <span title={title} className={cn("inline-flex h-6 min-w-0 items-center gap-1 rounded-full bg-overlay/[0.06] px-2.5", className)}>{children}</span>;
}

const URL_SPLIT = /(https?:\/\/[^\s<>"']+)/;
/**
 * Notes with their web addresses as links (opened in a new tab). A contest task's address, which starts its notes,
 * becomes "Open on <platform> ↗"; any other address shows without its https:// part.
 */
function NotesText({ notes, platform, className }: { notes: string; platform: ContestPlatform | null; className?: string }) {
  const parts = notes.trim().split(URL_SPLIT);
  const name = platform ? CONTEST_PLATFORMS.find((p) => p.id === platform)?.label ?? "" : "";
  return (
    <p className={cn("line-clamp-2 break-words", className)}>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part ? <span key={i}>{part}</span> : null;
        const contestLink = platform && i === 1 && !parts[0].trim();
        return (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
            className={cn("font-medium text-[#007AFF] underline-offset-2 hover:underline", contestLink ? "inline-flex items-center gap-0.5" : "break-all")}>
            {contestLink ? <>Open on {name}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></> : part.replace(/^https?:\/\//, "").replace(/\/$/, "")}
          </a>
        );
      })}
    </p>
  );
}

function MoreMenu({ compact = false, onLog, onEdit, onDelete, onNotes, onViewNotes, onLinkGoals, onStopRepeat, onReport }: { /** Phones' task card: a small, flat round button that sits on the card's top row. */ compact?: boolean; onLog: () => void; onEdit: () => void; onDelete: () => void; onNotes: () => void; onViewNotes?: () => void; onLinkGoals: () => void; onStopRepeat?: () => void; onReport?: () => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label="Task actions"
        className={compact ? "grid h-8 w-8 shrink-0 place-items-center rounded-full bg-overlay/[0.06] text-ink-muted transition-colors active:scale-95 active:bg-overlay/[0.12]" : "pw-circle-btn mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink active:scale-95"}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <DropdownMenu soft anchor={trigger} label="Task actions" value="" minWidth={200}
          ghost={<span className="pw-circle-btn grid h-full w-full place-items-center rounded-full text-ink"><MoreHorizontal className="h-4 w-4" /></span>} onClose={() => setOpen(false)}
          groups={[{ title: "", items: [...(onReport ? [{ id: "report", label: "Task report", icon: BarChart3 }] : []), { id: "notes", label: "Add note", icon: NotebookPen }, ...(onViewNotes ? [{ id: "view", label: "View notes", icon: Eye }] : []), { id: "goals", label: "Link to goals", icon: Target }, { id: "log", label: "Log time", icon: Clock }, { id: "edit", label: "Edit", icon: Pencil }, ...(onStopRepeat ? [{ id: "stop", label: "Stop repeating", icon: Repeat2, danger: true }] : []), { id: "delete", label: "Delete", icon: Trash2, danger: true }] }]}
          onSelect={(id) => (id === "report" ? onReport?.() : id === "notes" ? onNotes() : id === "view" ? onViewNotes?.() : id === "goals" ? onLinkGoals() : id === "stop" ? onStopRepeat?.() : id === "log" ? onLog() : id === "edit" ? onEdit() : onDelete())} />
      )}
    </>
  );
}

/** The floating + in liquid glass, bottom right; opens the task planner. */
function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" data-tour="add" onClick={onClick} aria-label="Add tasks" title="Add tasks"
      className="glass-fab fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] right-5 z-40 grid h-14 w-14 place-items-center rounded-full text-ink max-md:bg-[#3478F6] max-md:text-white max-md:shadow-themed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-medium sm:right-8 md:bottom-10 md:right-10">
      <span className="absolute inset-0 max-md:hidden" aria-hidden><LiquidGlass width="100%" height="100%" radius={28} blur={4} /></span>
      <Plus className="relative h-6 w-6" strokeWidth={2.25} aria-hidden />
    </button>
  );
}
