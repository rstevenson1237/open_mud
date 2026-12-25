// What happens in play. Records say only how the world differs from its content.

export const SAVE_FORMAT = 1;

export interface User {
  kind: "user";
  /** The character in use. Without one, the user is a ghost. */
  character?: string;
  /** Where a ghost is: a location, or the void. */
  ghostAt: string;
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

export interface Counter {
  kind: "counter";
  next: number;
}

export type StateRecord = User | Character | MovedItem | Counter;
export type Records = Map<string, StateRecord>;

export interface Change {
  key: string;
  /** `null` removes the record. */
  value: StateRecord | null;
}

export const userKey = (id: string): string => `user/${id}`;
export const characterKey = (id: string): string => `character/${id}`;
export const itemKey = (id: string): string => `item/${id}`;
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

  user(id: string): User | undefined {
    const record = this.get(userKey(id));
    return record?.kind === "user" ? record : undefined;
  }

  character(id: string): Character | undefined {
    const record = this.get(characterKey(id));
    return record?.kind === "character" ? record : undefined;
  }

  characters(): [id: string, character: Character][] {
    const keys = new Set([...this.saved.keys(), ...this.changed.keys()]);
    return [...keys].flatMap((key) => {
      const record = this.get(key);
      return record?.kind === "character" ? [[key.slice("character/".length), record]] : [];
    });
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
  if (backup.format !== SAVE_FORMAT) {
    throw new Error(`This backup uses save format ${String(backup.format)}, and this version reads format ${SAVE_FORMAT}.`);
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
  const { kind, character, ghostAt, user, self, name, region, at, awake, next } = value as Record<string, unknown>;
  const text = (...values: unknown[]): boolean => values.every((item) => typeof item === "string");

  if (kind === "user" && key.startsWith("user/") && text(ghostAt) && (character === undefined || text(character))) {
    const clean: User = { kind, ghostAt: ghostAt as string };
    if (character) clean.character = character as string;
    return [key, clean];
  }
  if (kind === "character" && key.startsWith("character/") && text(user, self, name, region, at) && typeof awake === "boolean") {
    return [key, { kind, user, self, name, region, at, awake } as Character];
  }
  if (kind === "item" && key.startsWith("item/") && text(at)) return [key, { kind, at: at as string }];
  if (kind === "counter" && key === COUNTER_KEY && Number.isSafeInteger(next) && (next as number) > 0) {
    return [key, { kind, next: next as number }];
  }
  return undefined;
}

function linksAreWhole(records: Records): boolean {
  return [...records].every(([key, record]) => {
    if (record.kind === "user" && record.character) {
      const character = records.get(characterKey(record.character));
      return character?.kind === "character" && userKey(character.user) === key && character.awake;
    }
    return record.kind !== "character" || records.has(userKey(record.user));
  });
}
