// Finds what a region should do by itself, and when. A region sleeps while
// nobody is in it, and each timer catches up at most once when it wakes.
import { lastStartOf, nextStartOf } from "./clock.ts";
import type { Content } from "./content.ts";
import type { Trigger } from "./script.ts";
import type { Draft, Waiting } from "./state.ts";

export type Due = { at: number } & ({ trigger: Trigger } | { code: string; waiting: Waiting });

export function timersIn(region: string, content: Content, draft: Draft, now: number): Due[] {
  const last = draft.timers(region)?.last ?? {};
  const triggers = timedTriggers(region, content).map((trigger): Due => ({ at: dueTime(trigger, Object.hasOwn(last, trigger.key) ? last[trigger.key] : undefined, now), trigger }));
  const waiting = draft.waiting(region).map(([code, record]): Due => ({ at: record.at, code, waiting: record }));
  return [...triggers, ...waiting].sort((a, b) => a.at - b.at);
}

export function timedTriggers(region: string, content: Content): Trigger[] {
  return [...content.triggers.values()].flat().filter((trigger) => trigger.region === region && (trigger.every ?? trigger.hour) !== undefined);
}

function dueTime({ every, hour }: Trigger, last: number | undefined, now: number): number {
  if (every !== undefined) return (last ?? now) + every;
  // A schedule that has never run starts with its latest hour, so characters are where they should be.
  const latest = lastStartOf(hour ?? 0, now);
  return last === undefined || latest > last ? latest : nextStartOf(hour ?? 0, now);
}
