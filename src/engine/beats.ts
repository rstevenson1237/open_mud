// Each region has a steady beat. Contests, searching, crafting and saved
// routines wait for it, so a fast typist gains nothing over a slow one.
import type { Content } from "./content.ts";
import type { Stage } from "./stage.ts";
import { beatKey } from "./state.ts";
import type { Draft } from "./state.ts";

/** Makes sure the region's next beat happens. It rests when nothing waits for it. */
export function requestBeat({ draft, now }: Pick<Stage, "draft" | "now">, region: string): void {
  if (!draft.beat(region)) draft.set(beatKey(region), { kind: "beat", last: now });
}

/** When the region's next beat is due, if anything waits for it. */
export function nextBeat(region: string, content: Content, draft: Draft): number | undefined {
  const last = draft.beat(region)?.last;
  const length = content.regions.get(region)?.beat;
  return last === undefined || length === undefined ? undefined : (Math.floor(last / length) + 1) * length;
}

export function endBeat({ draft, now }: Pick<Stage, "draft" | "now">, region: string): void {
  if (draft.engagedIn(region).length || draft.queuedIn(region).length) draft.set(beatKey(region), { kind: "beat", last: now });
  else draft.remove(beatKey(region));
}
