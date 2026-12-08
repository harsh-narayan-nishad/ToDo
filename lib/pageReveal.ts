"use client";
/**
 * One scroll effect for the whole page, in the restrained style of product pages: content rises gently into place
 * as it scrolls into view, once, and then stays put.
 *
 * Every list marked `data-reveal-list` (tasks, weekly goals, calendar items, habits, goals …) is driven by this ONE
 * engine: one scroll listener, one rule for "in view", one cascade in page order. So the sections never move as
 * separate scrollers.
 *   - An item waiting below the screen sits 16px lower, slightly smaller (0.985) and transparent.
 *   - As soon as its top is a little way into the screen it rises, grows to full size and fades in (560 ms, a smooth
 *     ease-out with no overshoot). Items arriving together follow each other 40 ms apart (at most 8 steps, so a long
 *     list never keeps anyone waiting).
 *   - Once shown, an item never hides again (scrolling back up shows it as it is). Items already on screen (or above
 *     it) when they appear — a tab opened, a list loaded — are simply there: the effect only plays when you scroll.
 *     A scroll the page makes by itself just after new items appear (a shorter tab clamping the position) counts as
 *     no scroll.
 *   - With reduced motion, nothing moves: items are shown as they are.
 */
import { useEffect, type RefObject } from "react";

const HIDDEN = "translate3d(0, 16px, 0) scale(0.985)";
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const TRANSITION = `transform 560ms ${EASE}, opacity 420ms ${EASE}`;
const STAGGER = 0.04;
const MAX_STEPS = 8;
/** An item is shown once its top is this far into the screen (or it is fully in view). */
const ENTER_PX = 24;
/** Items appearing within this long of the last ones continue the same cascade. */
const CASCADE_MS = 400;
const ITEMS = "[data-reveal-list] > *";
/** After new items appear, scrolls for this long are the page settling (not you scrolling): items show without motion. */
const SETTLE_MS = 500;

/** An element's distance from the top of the page, ignoring transforms (its offsetParent chain). */
function pageTop(el: HTMLElement): number {
  let y = 0;
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
  return y;
}

/** `ready`: the page (and so `scope`) is on screen; the engine starts then. */
export function usePageReveal(scope: RefObject<HTMLElement>, ready = true) {
  useEffect(() => {
    const root = scope.current;
    if (!ready || !root) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cascade = { order: 0, at: 0 };
    let raf = 0;
    let pending = false;
    let settleUntil = 0;

    /** Shown at once, without any motion. */
    const place = (el: HTMLElement) => {
      el.dataset.reveal = "in";
      el.style.transition = "none";
      el.style.transform = "";
      el.style.opacity = "";
      el.style.willChange = "";
      el.style.transitionDelay = "";
      void el.offsetHeight;
      el.style.transition = "";
    };

    const show = (el: HTMLElement, delay: number) => {
      el.dataset.reveal = "in";
      el.style.transitionDelay = delay ? `${delay.toFixed(3)}s, ${delay.toFixed(3)}s` : "";
      el.style.transform = "";
      el.style.opacity = "";
      // The transition is only needed for the reveal: afterwards the item is left exactly as it was.
      const done = () => { el.style.transition = ""; el.style.transitionDelay = ""; el.style.willChange = ""; };
      window.setTimeout(done, 600 + delay * 1000);
    };

    /** Items still waiting that have come into view: shown, one after another in page order. */
    const reveal = () => {
      const view = window.innerHeight;
      const now = performance.now();
      if (now - cascade.at > CASCADE_MS) cascade.order = 0;
      let any = false;
      for (const el of root.querySelectorAll<HTMLElement>(ITEMS)) {
        if (el.dataset.reveal !== "wait") continue;
        if (!el.offsetParent && el.offsetHeight === 0) continue; // not shown (a closed section)
        const top = pageTop(el) - window.scrollY;
        const inView = top < view - Math.min(ENTER_PX, el.offsetHeight / 2) && top + el.offsetHeight > 0;
        if (!inView) continue;
        if (now < settleUntil) { place(el); continue; }
        show(el, Math.min(cascade.order++, MAX_STEPS) * STAGGER);
        any = true;
      }
      if (any) cascade.at = now;
    };

    /** New items: those below the screen wait (lowered, transparent); the rest are shown (in view: with the cascade). */
    const sync = () => {
      pending = false;
      const fresh = Array.from(root.querySelectorAll<HTMLElement>(ITEMS)).filter((el) => !el.dataset.reveal);
      if (reduced) { for (const el of fresh) el.dataset.reveal = "in"; return; }
      if (fresh.length) settleUntil = performance.now() + SETTLE_MS;
      const view = window.innerHeight;
      const waiting: HTMLElement[] = [];
      for (const el of fresh) {
        const top = pageTop(el) - window.scrollY;
        // On screen or above it: simply there. Only items below the screen wait for a scroll.
        if (top < view) { el.dataset.reveal = "in"; continue; }
        waiting.push(el);
      }
      if (waiting.length) {
        for (const el of waiting) {
          el.dataset.reveal = "wait";
          el.style.transition = "none";
          el.style.transform = HIDDEN;
          el.style.opacity = "0";
          el.style.willChange = "transform, opacity";
        }
        void root.offsetHeight;
        for (const el of waiting) el.style.transition = TRANSITION;
      }
      reveal();
    };
    const schedule = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(sync);
    };

    sync();
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; reveal(); });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    // Lists and items come and go (sections, loading, a task added): one observer for the whole page.
    const changes = new MutationObserver(schedule);
    changes.observe(root, { childList: true, subtree: true });

    return () => {
      cancelAnimationFrame(raf);
      changes.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [scope, ready]);
}
