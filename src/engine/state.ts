// What happens in play. Records say only how the world differs from its content.

import type { Item } from "./content.ts";

/**
 * Format 1 had no packs, versions, retired items or homes. Format 2 had no
 * clock, memory, timers, copies or moved residents. Both still read as they are.
 */
export const SAVE_FORMAT = 3;

/** Where things go when a trigger removes them. */
export const NOWHERE = "nowhere";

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
  /** A location, a character, or nowhere. */
  at: string;
}

/** One more of an item, made by a trigger. Where it is has its own record. */
export interface Copy {
  kind: "copy";
  of: string;
}

/** One of the world's own characters, away from where its content put it. */
export interface MovedResident {
  kind: "resident";
  at: string;
}

/** What triggers have written down about a thing, a visitor or a region. */
export interface Memory {
  kind: "memory";
  values: Record<string, string | number | boolean>;
  /** Triggers and scenes that happen once, and have. */
  done: string[];
  /** Hidden exits that have been shown to them. */
  revealed: string[];
  /** The scene whose choice they are facing, and which of its choices were offered. */
  facing?: { scene: string; choices: number[] };
}

/** When each of a region's timed triggers last ran, in world time. */
export interface Timers {
  kind: "timers";
  last: Record<string, number>;
}

/** The part of a trigger that comes after a delay. */
export interface Waiting {
  kind: "waiting";
  /** World time. */
  at: number;
  key: string;
  owner: string;
  region: string;
  line: number;
  script: string;
  /** The character that set it off, if they are still there when it runs. */
  actor?: string;
  words?: string;
}

/** A trigger that has failed. */
export interface Trouble {
  kind: "trouble";
  region: string;
  count: number;
  message: string;
}

/** How far the world's time is from the real time. */
export interface Clock {
  kind: "clock";
  offset: number;
  stoppedAt?: number;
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

export type StateRecord = User | Character | MovedItem | Pack | Version | RetiredItem | Counter
  | Copy | MovedResident | Memory | Timers | Waiting | Trouble | Clock;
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
export const copyKey = (id: string): string => `copy/${id}`;
export const residentKey = (id: string): string => `resident/${id}`;
export const memoryKey = (id: string): string => `memory/${id}`;
export const timersKey = (region: string): string => `timers/${region}`;
export const waitingKey = (code: string): string => `waiting/${code}`;
export const troubleKey = (trigger: string): string => `trouble/${trigger}`;
export const COUNTER_KEY = "counter";
export const CLOCK_KEY = "clock";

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

  /** Remembers this moment. Calling the result drops every change made since. */
  mark(): () => void {
    const before = new Map(this.changed);
    return () => {
      this.changed.clear();
      for (const [key, value] of before) this.changed.set(key, value);
    };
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

  memory(id: string): Memory {
    const record = this.get(memoryKey(id));
    return record?.kind === "memory" ? record : { kind: "memory", values: {}, done: [], revealed: [] };
  }

  /** Changes part of what is remembered about something. */
  remember(id: string, change: Partial<Memory>): void {
    this.set(memoryKey(id), { ...this.memory(id), ...change });
  }

  clock(): Clock | undefined {
    const record = this.get(CLOCK_KEY);
    return record?.kind === "clock" ? record : undefined;
  }

  timers(region: string): Timers | undefined {
    const record = this.get(timersKey(region));
    return record?.kind === "timers" ? record : undefined;
  }

  waiting(region: string): [code: string, Waiting][] {
    return this.withPrefix("waiting/").flatMap(([code, record]) => (record.kind === "waiting" && record.region === region ? [[code, record]] : []));
  }

  trouble(trigger: string): Trouble | undefined {
    const record = this.get(troubleKey(trigger));
    return record?.kind === "trouble" ? record : undefined;
  }

  troubles(region: string): [trigger: string, Trouble][] {
    return this.withPrefix("trouble/").flatMap(([key, record]) => (record.kind === "trouble" && record.region === region ? [[key, record]] : []));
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
  return cleanContentRecord(key, value as Record<string, unknown>) ?? cleanLivingRecord(key, value as Record<string, unknown>);
}

function cleanLivingRecord(key: string, value: Record<string, unknown>): [string, StateRecord] | undefined {
  const { kind, of, at, values, done, revealed, facing, last, owner, region, line, script, actor, words, count: failures, message, offset, stoppedAt, key: trigger } = value;
  if (kind === "copy" && key.startsWith("copy/") && text(of)) return [key, { kind, of: of as string }];
  if (kind === "resident" && key.startsWith("resident/") && text(at)) return [key, { kind, at: at as string }];
  if (kind === "memory" && key.startsWith("memory/") && isRecordOf(values, "string", "number", "boolean") && isListOfText(done) && isListOfText(revealed)) {
    const clean: Memory = { kind, values: { ...(values as Memory["values"]) }, done: [...done], revealed: [...revealed] };
    const { scene, choices } = Object(facing) as Record<string, unknown>;
    if (text(scene) && Array.isArray(choices) && count(...choices)) clean.facing = { scene: scene as string, choices: [...choices] };
    return [key, clean];
  }
  if (kind === "timers" && key.startsWith("timers/") && isRecordOf(last, "number")) return [key, { kind, last: { ...(last as Timers["last"]) } }];
  if (kind === "waiting" && key.startsWith("waiting/") && Number.isFinite(at) && text(trigger, owner, region, script) && count(line) && optionalText(actor, words)) {
    const clean = { kind, at, key: trigger, owner, region, line, script } as Waiting;
    if (actor !== undefined) clean.actor = actor as string;
    if (words !== undefined) clean.words = words as string;
    return [key, clean];
  }
  if (kind === "trouble" && key.startsWith("trouble/") && text(region, message) && count(failures)) {
    return [key, { kind, region, count: failures, message } as Trouble];
  }
  if (kind === "clock" && key === CLOCK_KEY && Number.isFinite(offset) && (stoppedAt === undefined || Number.isFinite(stoppedAt))) {
    return [key, stoppedAt === undefined ? { kind, offset: offset as number } : { kind, offset: offset as number, stoppedAt: stoppedAt as number }];
  }
  return undefined;
}

const isListOfText = (value: unknown): value is string[] => Array.isArray(value) && text(...value);
const isRecordOf = (value: unknown, ...types: string[]): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((entry) => types.includes(typeof entry));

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
    if (text(id, region, name, description) && optionalText(startsIn) && typeof fixed === "boolean" && lists) {
      const clean = { id, region, name, description, fixed, aliases, tags } as Item;
      if (startsIn !== undefined) clean.startsIn = startsIn as string;
      return [key, { kind, item: clean }];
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
