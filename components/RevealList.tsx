/**
 * A list that takes part in the page's one scroll effect (lib/pageReveal.ts, run once by the app for the whole page):
 * its items pop in and out as they scroll into and out of view, in step with every other section's lists.
 * Any list can join the same way by carrying `data-reveal-list`.
 */
import type { ReactNode } from "react";

export function RevealList({ className, children }: { className?: string; children: ReactNode }) {
  return <ul data-reveal-list="" className={className}>{children}</ul>;
}
