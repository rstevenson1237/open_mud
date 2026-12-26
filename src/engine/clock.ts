// The world's own time. It follows the real clock, but administrators can stop
// it or move it on, and it never runs backwards.
import type { Clock } from "./state.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
/** A day in the world passes in two real hours, so a visit can see it change. */
export const WORLD_DAY = 2 * HOUR;
export const WORLD_HOUR = WORLD_DAY / 24;

const UNITS: Record<string, number> = { s: SECOND, m: MINUTE, h: HOUR, d: 24 * HOUR };

/** Reads a length of real time, such as 30s, 10m or 2h. */
export function readDuration(text: string): number | undefined {
  const [, count, unit = ""] = /^(\d{1,4})([smhd])$/.exec(text.trim()) ?? [];
  return count === undefined ? undefined : Number(count) * UNITS[unit]!;
}

export function worldTime(clock: Clock | undefined, now: string): number {
  return clock?.stoppedAt ?? Date.parse(now) + (clock?.offset ?? 0);
}

/** The hour of the world's day, from 0 to 23. */
export function hourOf(time: number): number {
  return Math.floor((time % WORLD_DAY) / WORLD_HOUR);
}

export function partOfDay(time: number): "night" | "morning" | "afternoon" | "evening" {
  const hour = hourOf(time);
  if (hour < 6 || hour >= 22) return "night";
  if (hour < 12) return "morning";
  return hour < 18 ? "afternoon" : "evening";
}

/** The last time this hour of the day began, which may be now. */
export function lastStartOf(hour: number, time: number): number {
  const today = time - (time % WORLD_DAY) + hour * WORLD_HOUR;
  return today <= time ? today : today - WORLD_DAY;
}

export function nextStartOf(hour: number, time: number): number {
  return lastStartOf(hour, time) + WORLD_DAY;
}
