// Holds every pack's text: as shipped, as published in this world, and as a draft.
import { PlayerError } from "./command.ts";
import { loadContent } from "./content.ts";
import type { Content, PackFile, Problem } from "./content.ts";
import { Draft, itemKey, packKey, retiredKey, versionKey } from "./state.ts";
import type { Pack, Version } from "./state.ts";

const MAX_VERSIONS = 50;

/** What comes with the site, before anyone changes it. */
export interface Shipped {
  packs: PackFile[];
  /** The file that each new home starts from. */
  homeTemplate: string;
}

export class Shelf {
  private readonly draft: Draft;
  private readonly shipped: Map<string, string>;

  constructor(draft: Draft, shipped: Shipped) {
    this.draft = draft;
    this.shipped = new Map(shipped.packs.map(({ name, text }) => [name.replace(/\.md$/, ""), text]));
  }

  has(id: string): boolean {
    return this.shipped.has(id) || this.draft.pack(id) !== undefined;
  }

  record(id: string): Pack {
    return this.draft.pack(id) ?? { kind: "pack", live: 0, newest: 0 };
  }

  liveText(id: string): string | undefined {
    const { live } = this.record(id);
    return live ? this.draft.version(id, live)?.text : this.shipped.get(id);
  }

  draftText(id: string): string | undefined {
    return this.record(id).draft;
  }

  /** The latest text: the draft, or what is live when there is no draft. */
  workingText(id: string): string {
    return this.draftText(id) ?? this.liveText(id) ?? "";
  }

  /** Keeps a draft. A draft that matches what is live is no draft at all. */
  saveDraft(id: string, text: string): void {
    const { draft: _, ...record } = this.record(id);
    this.draft.set(packKey(id), text === this.liveText(id) ? record : { ...record, draft: text });
  }

  add(id: string, owner: string, draft: string): void {
    this.draft.set(packKey(id), { kind: "pack", owner, live: 0, newest: 0, draft });
  }

  /** Forgets a draft. A region that was never published goes with it. */
  discard(id: string): void {
    const { draft: _, ...record } = this.record(id);
    if (this.liveText(id) === undefined) this.draft.remove(packKey(id));
    else this.draft.set(packKey(id), record);
  }

  /** Everything live, with one pack read from another text if given. */
  load(instead?: PackFile): { content: Content; problems: Problem[] } {
    const files = this.liveFiles().filter(({ name }) => name !== instead?.name);
    return loadContent(instead ? [...files, instead] : files);
  }

  problemsIn(id: string): Problem[] {
    const name = `${id}.md`;
    return this.load({ name, text: this.workingText(id) }).problems.filter(({ file }) => file === name);
  }

  publish(id: string, by: string, savedAt: string): number {
    const { draft: text, ...record } = this.record(id);
    if (text === undefined) throw new PlayerError(`There is nothing to publish in ${id}. Its draft is the same as what is live.`);
    const version = record.newest + 1;
    this.draft.set(versionKey(id, version), { kind: "version", text, by, savedAt, previous: record.live });
    this.draft.remove(versionKey(id, version - MAX_VERSIONS));
    const shipped = this.shipped.get(id);
    const next: Pack = { ...record, live: version, newest: version };
    if (shipped !== undefined && record.live === 0) next.shippedMark = mark(shipped);
    this.draft.set(packKey(id), next);
    return version;
  }

  /** Makes an earlier version live again. Without a number, the one before. */
  goBack(id: string, wanted?: number): number {
    const record = this.record(id);
    if (record.draft !== undefined) throw new PlayerError(`${id} has an unpublished draft. Publish or discard it first.`);
    const target = wanted ?? this.draft.version(id, record.live)?.previous;
    if (target === record.live) throw new PlayerError(`Version ${target} is already live.`);
    const exists = target === 0 ? this.shipped.has(id) : target !== undefined && this.draft.version(id, target);
    if (target === undefined || !exists) throw new PlayerError(wanted === undefined ? `${id} has no earlier version.` : `${id} has no version ${wanted}.`);
    this.draft.set(packKey(id), { ...record, live: target });
    return target;
  }

  versions(id: string): [number, Version][] {
    return this.draft.withPrefix(`version/${id}/`)
      .flatMap(([number, record]): [number, Version][] => (record.kind === "version" ? [[Number(number), record]] : []))
      .sort(([a], [b]) => b - a);
  }

  isShipped(id: string): boolean {
    return this.shipped.has(id);
  }

  /** Packs changed here whose shipped text has since moved on. */
  outdated(): string[] {
    return this.draft.withPrefix("pack/").flatMap(([id, record]) => {
      const shipped = this.shipped.get(id);
      const isBehind = record.kind === "pack" && record.live > 0 && shipped !== undefined && record.shippedMark !== mark(shipped);
      return isBehind ? [id] : [];
    });
  }

  /** Keeps removed items that somebody holds, and forgets those that have come back. */
  retireItems(before: Content, after: Content): void {
    const copies = this.draft.withPrefix("copy/").flatMap(([id, record]) => (record.kind === "copy" ? [{ id, of: record.of }] : []));
    const standIns = new Map(this.draft.crossings().map(([standIn, original]) => [original, standIn]));
    for (const item of before.items.values()) {
      const isHeld = [item.id, ...copies.filter(({ of }) => of === item.id).map(({ id }) => id)].some((id) => {
        const moved = this.draft.get(itemKey(standIns.get(id) ?? id));
        return moved?.kind === "item" && this.draft.character(moved.at) !== undefined;
      });
      if (isHeld && !after.items.has(item.id)) this.draft.set(retiredKey(item.id), { kind: "retired", item });
    }
    for (const [id] of this.draft.withPrefix("retired/")) {
      if (after.items.has(id)) this.draft.remove(retiredKey(id));
    }
  }

  // Every publish reads every live pack again. That suits a solo world; a
  // busy server will want to keep the packs that did not change.
  private liveFiles(): PackFile[] {
    const changed = this.draft.withPrefix("pack/").map(([id]) => id);
    return [...new Set([...this.shipped.keys(), ...changed])].flatMap((id) => {
      const text = this.liveText(id);
      return text === undefined ? [] : [{ name: `${id}.md`, text }];
    });
  }
}

/** A short mark that changes when the text does (FNV-1a). */
function mark(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(36);
}
