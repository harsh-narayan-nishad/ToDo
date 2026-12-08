"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Compass, History, Image as ImageIcon, Maximize, Menu, Minimize, Moon, MoreHorizontal, Palette, RefreshCw, Sun, Target, X } from "lucide-react";
import { cacheClear } from "@/lib/cache";
import type { User } from "@/lib/api";
import { cn } from "@/lib/utils";
import { TabIcon } from "@/components/TabIcons";
import { WallpaperPicker } from "@/components/WallpaperPicker";
import { WALLPAPERS, WALLPAPER_EVENT, loadWallpaper } from "@/lib/wallpaper";

/** Settings-style pieces: a rounded group of rows, and one row (coloured icon tile, label, value, chevron or tick). */
function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="mb-7">
      {title && <p className="mb-1.5 px-4 text-[13px] uppercase tracking-wide text-ink-muted">{title}</p>}
      <div className="pw-group overflow-hidden rounded-[14px]">{children}</div>
    </div>
  );
}
function Row({ icon: Icon, tint, label, value, mark = "chevron", danger, onClick, last, current, expanded }: {
  icon?: typeof Menu; tint?: string; label: string; value?: string; mark?: "chevron" | "check" | "none"; danger?: boolean; onClick: () => void; last?: boolean;
  current?: boolean; expanded?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} aria-current={current ? "page" : undefined} aria-expanded={expanded}
      className="flex w-full items-center gap-3 pl-4 text-left transition-colors active:bg-overlay/[0.06]">
      {Icon && <span className="grid h-[29px] w-[29px] shrink-0 place-items-center rounded-[7px] text-white" style={{ backgroundColor: tint }}><Icon className="h-[17px] w-[17px]" strokeWidth={2} aria-hidden /></span>}
      <span className={cn("flex min-h-[46px] flex-1 items-center gap-2 py-2.5 pr-4", !last && "border-b border-overlay/10", !Icon && danger && "justify-center")}>
        <span className={cn("flex-1 truncate text-[17px]", danger ? "text-center text-accent-extreme" : "text-ink")}>{label}</span>
        {value && <span className="shrink-0 text-[17px] text-ink-muted">{value}</span>}
        {mark === "chevron" && <ChevronRight className={cn("h-4 w-4 shrink-0 text-ink-faint transition-transform", expanded && "rotate-90")} aria-hidden />}
        {mark === "check" && <Check className="h-[18px] w-[18px] shrink-0 text-[#3478F6]" strokeWidth={2.5} aria-hidden />}
      </span>
    </button>
  );
}
/** Phones: full screen stays on (across reloads) until turned off in the menu. */
const FULL_KEY = "pacewise-todo-fullscreen";
/** Sections already in the phones' bottom tab bar: not repeated in the menu. */
const IN_TAB_BAR = ["tasks", "habits", "calendar", "profile"];
/** Icon tile colours per section. */
const TINT: Record<string, string> = { tasks: "#3478F6", habits: "#30C26A", goals: "#FF9500", profile: "#8C8F98", calendar: "#F2453D" };

/**
 * The hamburger menu, built like Pacewise's (Pacewise/components/Navigation/HamburgerMenu.tsx): a drawer from the
 * right over a dimmed page. Laid out as a settings list: the account on top, then rounded groups of rows (the
 * sections on phones; History and Theme), and Log out on its own.
 */
export function HamburgerMenu({ user, light, setLight, onHistory, onSignOut, sections, current, onSection, tab = false, tabActive = false, onTour, onNewGoal }: {
  user: User; light: boolean; setLight: (v: boolean) => void; onHistory: () => void; onSignOut: () => void;
  /** Phones only: the section tabs (Tasks, Habits, Profile, Calendar) live in this menu instead of on the page. */
  sections?: { id: string; label: string; icon: typeof Menu }[]; current?: string; onSection?: (id: string) => void;
  /** Phones: shown as the "More" item of the bottom tab bar; `tabActive` when the open section lives in this menu. */
  tab?: boolean; tabActive?: boolean;
  /** "Tour": opens the Tour guide (every step with a picture, and a button that plays the live tour). */
  onTour?: () => void;
  /** "New goal": the goal sheet, straight from the menu. */
  onNewGoal?: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [section, setSection] = useState<"theme" | "wallpaper" | null>(null);
  /** The wallpaper's name for its row ("Doodles", "Your photo" …), kept current when it changes. */
  const [wallpaper, setWallpaper] = useState("Doodles");
  useEffect(() => {
    const sync = () => { const id = loadWallpaper().id; setWallpaper(WALLPAPERS.find((w) => w.id === id)?.name ?? "Doodles"); };
    sync();
    window.addEventListener(WALLPAPER_EVENT, sync);
    return () => window.removeEventListener(WALLPAPER_EVENT, sync);
  }, []);
  useEffect(() => setMounted(true), []);

  /** Full screen: the whole app, where the browser allows it (not iPhone Safari, so the row is hidden there). */
  type FsDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> };
  const [canFull, setCanFull] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const d = document as FsDoc;
    setCanFull(!!(d.fullscreenEnabled || d.webkitFullscreenEnabled));
    const sync = () => setFull(!!(d.fullscreenElement || d.webkitFullscreenElement));
    sync();
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => { document.removeEventListener("fullscreenchange", sync); document.removeEventListener("webkitfullscreenchange", sync); };
  }, []);
  const enterFull = () => {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
    try { void (el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.())?.catch(() => {}); } catch { /* the browser said no */ }
  };
  const exitFull = () => {
    const d = document as FsDoc;
    try { if (d.fullscreenElement || d.webkitFullscreenElement) void (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.())?.catch(() => {}); } catch { /* already out */ }
  };
  /**
   * Phones: full screen is sticky. Once turned on it stays wanted (remembered across reloads) until turned off here;
   * if the browser leaves it (back gesture, Esc), the next tap anywhere goes back in. Browsers only allow entering
   * on a tap, so it cannot be forced sooner, and the tap still does what it normally does.
   */
  const isPhone = () => window.matchMedia("(max-width: 767px)").matches;
  const [keepFull, setKeepFull] = useState(false);
  useEffect(() => { try { setKeepFull(localStorage.getItem(FULL_KEY) === "1" && isPhone()); } catch { /* no storage */ } }, []);
  useEffect(() => {
    if (!keepFull || full) return;
    // Not from inside the menu, so turning it off there is not undone by the same tap.
    const back = (e: Event) => { if (isPhone() && !(e.target instanceof Element && e.target.closest('[role="dialog"][aria-label="Menu"]'))) enterFull(); };
    // Any touch, tap, key or scroll: a tab in the bar, the bell, a card, or a swipe up and down the list. (A browser
    // allows full screen only right after the person's own touch or key, so a scroll gets it from the swipe's touch.)
    const events = ["pointerdown", "pointerup", "touchstart", "touchend", "click", "keydown", "scroll", "wheel"] as const;
    events.forEach((t) => document.addEventListener(t, back, { capture: true, passive: true }));
    return () => events.forEach((t) => document.removeEventListener(t, back, { capture: true }));
  }, [keepFull, full]);
  const toggleFull = () => {
    if (isPhone()) {
      const on = !keepFull;
      setKeepFull(on);
      try { if (on) localStorage.setItem(FULL_KEY, "1"); else localStorage.removeItem(FULL_KEY); } catch { /* no storage */ }
      if (on) enterFull(); else exitFull();
      return;
    }
    if (full) exitFull(); else enterFull();
  };

  /** Slide out, then unmount. */
  const close = () => {
    setClosing(true);
    setTimeout(() => { setOpen(false); setClosing(false); setSection(null); }, 230);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {tab ? (
        <button type="button" onClick={() => setOpen(true)} aria-label="More" title="More" aria-haspopup="dialog"
          className="flex flex-1 items-center justify-center py-2 outline-none [-webkit-tap-highlight-color:transparent] focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-[#3478F6]/50" style={{ color: tabActive || open ? "#3478F6" : "#8C8F98" }}>
          <span className={cn("grid h-10 w-14 place-items-center rounded-full transition-[background-color,transform] duration-200 active:scale-90", (tabActive || open) && "bg-[#3478F6]/[0.12]")}>
            <TabIcon name="more" active={tabActive || open} className="h-[27px] w-[27px]" />
          </span>
        </button>
      ) : (
      <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-haspopup="dialog"
        className="pw-circle-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#3478F6] transition-transform active:scale-95">
        {/* the "more" button: three dots in the Pacewise blue */}
        <MoreHorizontal className="h-[22px] w-[22px]" strokeWidth={2.25} />
      </button>
      )}

      {mounted && open && createPortal(
        <>
          <div className={cn("fixed inset-0 z-[90] bg-[rgb(var(--shadow-color))]/50", closing ? "fade-out" : "fade-in")} onClick={close} />
          <div role="dialog" aria-modal="true" aria-label="Menu"
            className={cn("pw-grouped-bg fixed inset-y-0 right-0 z-[95] flex w-[92vw] max-w-md flex-col border-l border-overlay/10 bg-canvas shadow-themed", closing ? "drawer-out" : "drawer-in")}>
            <div className="flex items-center justify-between gap-4 px-5 pb-1 pt-5">
              <h2 className="text-[34px] font-semibold leading-tight tracking-[-0.02em] text-ink">Menu</h2>
              <button type="button" onClick={close} aria-label="Close menu" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-overlay/[0.08] text-ink-muted transition-colors active:scale-95">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 pb-8 pt-4">
              {/* The account card at the top. */}
              <div className="pw-group mb-7 flex items-center gap-3.5 rounded-[14px] px-4 py-3.5">
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#A0A3AB] to-[#7B7E86] text-xl font-medium uppercase text-white">{user.name.trim().charAt(0) || "?"}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[20px] text-ink">{user.name}</span>
                  <span className="block truncate text-[13px] text-ink-muted">@{user.username}</span>
                </span>
              </div>

              {sections && onSection && (
                <nav className="md:hidden" aria-label="Sections">
                  <Group>
                    {/* Only what the bottom tab bar does not already have (Tasks, Habits, Calendar and Profile are there). */}
                    {sections.filter((s) => !IN_TAB_BAR.includes(s.id)).map(({ id, label, icon }, i, list) => (
                      <Row key={id} icon={icon} tint={TINT[id] ?? "#8C8F98"} label={label} mark={current === id ? "check" : "chevron"} current={current === id}
                        last={i === list.length - 1} onClick={() => { onSection(id); close(); }} />
                    ))}
                  </Group>
                </nav>
              )}

              <Group title="Your To-do">
                {onTour && <Row icon={Compass} tint="#30C26A" label="Tour" value="Guide" onClick={() => { close(); onTour(); }} />}
                {/* History lives here instead of in the section tabs. */}
                {onNewGoal && <Row icon={Target} tint="#FF9500" label="New goal" mark="none" onClick={() => { close(); onNewGoal(); }} />}
                <Row icon={History} tint="#F59A23" label="History" onClick={() => { onHistory(); close(); }} />
                {/* Refresh: forget the copies kept on this device and load everything fresh from the server. */}
                <Row icon={RefreshCw} tint="#30B0C7" label="Refresh" mark="none" onClick={() => { cacheClear(); window.location.reload(); }} />
                {canFull && <Row icon={full || keepFull ? Minimize : Maximize} tint="#3478F6" label="Full screen" value={full || keepFull ? "On" : "Off"} mark="none" onClick={() => { toggleFull(); close(); }} />}
                <Row icon={Palette} tint="#6A5AE0" label="Theme" value={light ? "Light" : "Dark"} expanded={section === "theme"}
                  onClick={() => setSection(section === "theme" ? null : "theme")} />
                {section === "theme" && ([[true, "Light", Sun], [false, "Dark", Moon]] as const).map(([isLight, label, Icon], i) => (
                  <div key={label} className="pl-11">
                    <Row icon={Icon} tint={isLight ? "#F4C430" : "#64676E"} label={label} mark={light === isLight ? "check" : "none"} last={i === 1} onClick={() => setLight(isLight)} />
                  </div>
                ))}
                {section === "theme" && <div className="border-b border-overlay/10" />}
                {/* Wallpaper: Palk's chat backgrounds or your own photo (the same picker as in Profile). */}
                <Row icon={ImageIcon} tint="#00A6B4" label="Wallpaper" value={wallpaper} expanded={section === "wallpaper"} last={section !== "wallpaper"}
                  onClick={() => setSection(section === "wallpaper" ? null : "wallpaper")} />
                {section === "wallpaper" && <WallpaperPicker className="border-t border-overlay/10 px-4 pb-4 pt-3.5" />}
              </Group>

              <Group>
                <Row label="Log out" danger mark="none" last onClick={() => { close(); onSignOut(); }} />
              </Group>
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
