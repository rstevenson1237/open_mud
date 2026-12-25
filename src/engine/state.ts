// What happens in play. Records say only how the world differs from its content.

import type { Item } from "./content.ts";

/** Format 1 had no packs, versions, retired items or homes. It still reads as it is. */
export const SAVE_FORMAT = 2;

export interface User {
  kind: "user";
  /** The character in use. Without one, the user is a ghost. */
  character?: string;
  /** Where a ghost is: a location, or the void. */
  ghostAt: string;
  /** The id of the region that is their home, once they have been there. */
  home?: string;
}

/**
 * One version of a character, belonging to one region.
 * Versions of the same character share a `self`. Exactly one of them is awake:
 * the one that acts when its user plays the character.
 */
export interface Character {
  kind: "character";
  user: string;
  self: string;
  name: string;
  region: string;
  /** A location, or the void. */
  at: string;
  awake: boolean;
}

/** An item that has left the place its content put it. */
export interface MovedItem {
  kind: "item";
  /** A location or a character. */
  at: string;
}

/** A pack that has been changed in this world. Untouched packs have no record. */
export interface Pack {
  kind: "pack";
  /** Who may build in it. Without one, only administrators may. */
  owner?: string;
  /** The live version. 0 is the pack as the site ships it. */
  live: number;
  /** The newest version ever published. */
  newest: number;
  draft?: string;
  /** Marks which shipped text the changes began from. */
  shippedMark?: string;
}

export interface Version {
  kind: "version";
  text: string;
  by: string;
  savedAt: string;
  /** The version that was live before this one. */
  previous: number;
}

/** An item that somebody still holds after its content was removed. */
export interface RetiredItem {
  kind: "retired";
  item: Item;
}

export interface Counter {
  kind: "counter";
  next: number;
}

export type StateRecord = User | Character | MovedItem | Pack | Version | RetiredItem | Counter;
export type Records = Map<string, StateRecord>;

export interface Change {
  key: string;
  /** `null` removes the record. */
  value: StateRecord | null;
}

export const userKey = (id: string): string => `user/${id}`;
export const characterKey = (id: string): string => `character/${id}`;
export const itemKey = (id: string): string => `item/${id}`;
export const packKey = (id: string): string => `pack/${id}`;
export const versionKey = (id: string, version: number): string => `version/${id}/${version}`;
export const retiredKey = (id: string): string => `retired/${id}`;
export const COUNTER_KEY = "counter";

/** Collects one command's changes, so they can be saved together or dropped. */
export class Draft {
  private readonly saved: Records;
  private readonly changed = new Map<string, StateRecord | null>();

  constructor(saved: Records) {
    this.saved = saved;
  }

  get changes(): Change[] {
    return [...this.changed].map(([key, value]) => ({ key, value }));
  }

  get(key: string): StateRecord | undefined {
    const changed = this.changed.get(key);
    return changed === undefined ? this.saved.get(key) : (changed ?? undefined);
  }

  set(key: string, value: StateRecord): void {
    this.changed.set(key, value);
  }

  remove(key: string): void {
    this.changed.set(key, null);
  }

  /** Every record whose key begins this way, with the rest of its key. */
  withPrefix(prefix: string): [rest: string, record: StateRecord][] {
    const keys = new Set([...this.saved.keys(), ...this.changed.keys()]);
    return [...keys].filter((key) => key.startsWith(prefix)).flatMap((key) => {
      const record = this.get(key);
      return record ? [[key.slice(prefix.length), record]] : [];
    });
  }

  user(id: string): User | undefined {
    const record = this.get(userKey(id));
    return record?.kind === "user" ? record : undefined;
  }

  character(id: string): Character | undefined {
    const record = this.get(characterKey(id));
    return record?.kind === "character" ? record : undefined;
  }

  characters(): [id: string, character: Character][] {
    return this.withPrefix("character/").flatMap(([id, record]) => (record.kind === "character" ? [[id, record]] : []));
  }

  pack(id: string): Pack | undefined {
    const record = this.get(packKey(id));
    return record?.kind === "pack" ? record : undefined;
  }

  version(id: string, version: number): Version | undefined {
    const record = this.get(versionKey(id, version));
    return record?.kind === "version" ? record : undefined;
  }

  /** A short code that no other copy in this world has. */
  newCode(): string {
    const counter = this.get(COUNTER_KEY);
    const next = counter?.kind === "counter" ? counter.next : 1;
    this.set(COUNTER_KEY, { kind: "counter", next: next + 1 });
    return next.toString(36);
  }
}

export function applyChanges(records: Records, changes: Change[]): void {
  for (const { key, value } of changes) {
    if (value === null) records.delete(key);
    else records.set(key, value);
  }
}

export interface Backup {
  openMud: "world backup";
  format: number;
  savedAt: string;
  records: [key: string, value: StateRecord][];
}

export function makeBackup(records: Records, savedAt: string): Backup {
  return { openMud: "world backup", format: SAVE_FORMAT, savedAt, records: [...records] };
}

/** Reads a backup file that anyone may have edited. Throws a message fit to show. */
export function readBackup(text: string): Records {
  let backup: Partial<Backup> | null;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("This file is not an Open Mud backup.");
  }
  if (backup?.openMud !== "world backup" || !Array.isArray(backup.records)) {
    throw new Error("This file is not an Open Mud backup.");
  }
  if (!Number.isInteger(backup.format) || backup.format! < 1 || backup.format! > SAVE_FORMAT) {
    throw new Error(`This backup uses save format ${String(backup.format)}, and this version reads up to format ${SAVE_FORMAT}.`);
  }
  const records: Records = new Map();
  for (const entry of backup.records as unknown[]) {
    const record = Array.isArray(entry) ? cleanRecord(entry[0], entry[1]) : undefined;
    if (!record) throw new Error("This backup is damaged, so nothing was restored.");
    records.set(...record);
  }
  if (!linksAreWhole(records)) throw new Error("This backup is damaged, so nothing was restored.");
  return records;
}

function cleanRecord(key: unknown, value: unknown): [string, StateRecord] | undefined {
  if (typeof key !== "string" || typeof value !== "object" || value === null) return undefined;
  const { kind, character, ghostAt, home, user, self, name, region, at, awake, next } = value as Record<string, unknown>;

  if (kind === "user" && key.startsWith("user/") && text(ghostAt) && optionalText(character, home)) {
    const clean: User = { kind, ghostAt: ghostAt as string };
    if (character) clean.character = character as string;
    if (home) clean.home = home as string;
    return [key, clean];
  }
  if (kind === "character" && key.startsWith("character/") && text(user, self, name, region, at) && typeof awake === "boolean") {
    return [key, { kind, user, self, name, region, at, awake } as Character];
  }
  if (kind === "item" && key.startsWith("item/") && text(at)) return [key, { kind, at: at as string }];
  if (kind === "counter" && key === COUNTER_KEY && count(next) && (next as number) > 0) {
    return [key, { kind, next: next as number }];
  }
  return cleanContentRecord(key, value as Record<string, unknown>);
}

function cleanContentRecord(key: string, value: Record<string, unknown>): [string, StateRecord] | undefined {
  const { kind, owner, live, newest, draft, shippedMark, text: body, by, savedAt, previous, item } = value;
  if (kind === "pack" && key.startsWith("pack/") && count(live, newest) && optionalText(owner, draft, shippedMark)) {
    const clean = { kind, live, newest } as Pack;
    if (owner !== undefined) clean.owner = owner as string;
    if (draft !== undefined) clean.draft = draft as string;
    if (shippedMark !== undefined) clean.shippedMark = shippedMark as string;
    return [key, clean];
  }
  if (kind === "version" && key.startsWith("version/") && text(body, by, savedAt) && count(previous)) {
    return [key, { kind, text: body, by, savedAt, previous } as Version];
  }
  if (kind === "retired" && key.startsWith("retired/")) {
    const { id, region, name, description, startsIn, fixed, aliases, tags } = (item ?? {}) as Record<string, unknown>;
    const lists = [aliases, tags].every((list) => Array.isArray(list) && text(...list));
    if (text(id, region, name, description, startsIn) && typeof fixed === "boolean" && lists) {
      return [key, { kind, item: { id, region, name, description, startsIn, fixed, aliases, tags } as Item }];
    }
  }
  return undefined;
}

const text = (...values: unknown[]): boolean => values.every((value) => typeof value === "string");
const optionalText = (...values: unknown[]): boolean => values.every((value) => value === undefined || typeof value === "string");
const count = (...values: unknown[]): boolean => values.every((value) => Number.isSafeInteger(value) && (value as number) >= 0);

function linksAreWhole(records: Records): boolean {
  return [...records].every(([key, record]) => {
    if (record.kind === "user" && record.character) {
      const character = records.get(characterKey(record.character));
      return character?.kind === "character" && userKey(character.user) === key && character.awake;
    }
    if (record.kind === "pack") return record.live === 0 || records.has(versionKey(key.slice("pack/".length), record.live));
    return record.kind !== "character" || records.has(userKey(record.user));
  });
}
