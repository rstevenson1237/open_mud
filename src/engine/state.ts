// What happens in play. Records say only how the world differs from its content.

import type { Item } from "./content.ts";
import type { Domain } from "./rules.ts";
import { DOMAINS } from "./rules.ts";

/**
 * Format 1 had no packs, versions, retired items or homes. Format 2 had no
 * clock, memory, timers, copies or moved residents. Format 3 had no sheets,
 * harm, contests, queued actions or routines. Format 4 had no crossings.
 * Format 5 had no muting, blocking, reports or penalties.
 * All still read as they are.
 */
export const SAVE_FORMAT = 6;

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
  quality?: "rough" | "fine";
  /** Given by the player who made it, and always shown as plain text. */
  name?: string;
  description?: string;
}

/**
 * A copy that stands in for an item from another region. The original is
 * nowhere until the copy crosses back, so there is only ever one to use.
 */
export interface Crossing {
  kind: "crossing";
  original: string;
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
  /** A saved routine set this off, so it may not set off another. */
  isAutomatic?: boolean;
}

/** A trigger that has failed. */
export interface Trouble {
  kind: "trouble";
  region: string;
  count: number;
  message: string;
}

/** What a character can do. Every version of the character shares it. */
export interface Sheet {
  kind: "sheet";
  stats: Record<string, number>;
  skills: Record<string, number>;
}

/** Points lost from each pool, and when they were last counted. */
export interface Harm {
  kind: "harm";
  lost: Record<string, number>;
  at: number;
}

/** One side of a contest. */
export interface Engaged {
  kind: "engaged";
  region: string;
  foe: string;
  domain: Domain;
  /** The skill they chose, or their best when missing. */
  skill?: string;
  isDefending: boolean;
  /** They chose this move themselves since the last beat. */
  isChosen: boolean;
  /** A skill that this contest has tested. */
  tested?: string;
}

/** What a character will do on the next beat. */
export interface Queued {
  kind: "queued";
  region: string;
  effort?: Effort;
  /** Commands from their saved routines. */
  replies: { routine: string; line: string }[];
}

export type Effort = { type: "search" } | { type: "craft"; recipe: string; name?: string; description?: string };

/** One player asking another for a contest. */
export interface Challenge {
  kind: "challenge";
  from: string;
  domain: Domain;
  skill?: string;
}

/** The last beat of a region that has something to do on the next. */
export interface Beat {
  kind: "beat";
  last: number;
}

/** A player's saved responses, as they wrote them. Every version of the character shares them. */
export interface Routines {
  kind: "routines";
  list: { name: string; script: string; isOn: boolean }[];
}

/** The places a character has been. */
export interface Visited {
  kind: "visited";
  places: string[];
}

/** An administrator can fix every roll, to try each outcome. */
export interface Dice {
  kind: "dice";
  fixed: number;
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

/** Somebody who plays, by the name they were known by at the time. */
export interface Person {
  user: string;
  name: string;
}

/** Whom a user does not want to hear, or to meet at all. */
export interface Hidden {
  kind: "safety";
  muted: Person[];
  blocked: Person[];
}

/** Something a user may not do, for a time or until it is lifted. */
export interface Penalty {
  why: string;
  /** Real time. */
  until?: string;
}

/** How a user stands with the administrator. */
export interface Standing {
  kind: "standing";
  silenced?: Penalty;
  suspended?: Penalty;
  /** Messages for when they next arrive. */
  letters: string[];
}

/** A report about a player or a place, or an appeal against a penalty. */
export interface Report {
  kind: "report";
  isAppeal: boolean;
  by: Person;
  about?: Person;
  words: string;
  place: string;
  /** What the person had seen when they made it. */
  seen: string[];
  at: string;
  closed?: string;
}

/** Something the administrator did. */
export interface LogEntry {
  kind: "log";
  at: string;
  by: string;
  text: string;
}

export type StateRecord = User | Character | MovedItem | Pack | Version | RetiredItem | Counter
  | Copy | Crossing | MovedResident | Memory | Timers | Waiting | Trouble | Clock
  | Sheet | Harm | Engaged | Queued | Challenge | Beat | Routines | Visited | Dice
  | Hidden | Standing | Report | LogEntry;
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
export const crossingKey = (id: string): string => `crossing/${id}`;
export const residentKey = (id: string): string => `resident/${id}`;
export const memoryKey = (id: string): string => `memory/${id}`;
export const timersKey = (region: string): string => `timers/${region}`;
export const waitingKey = (code: string): string => `waiting/${code}`;
export const troubleKey = (trigger: string): string => `trouble/${trigger}`;
export const COUNTER_KEY = "counter";
export const CLOCK_KEY = "clock";
export const DICE_KEY = "dice";
export const sheetKey = (self: string): string => `sheet/${self}`;
export const harmKey = (id: string): string => `harm/${id}`;
export const engagedKey = (id: string): string => `engaged/${id}`;
export const queuedKey = (character: string): string => `queued/${character}`;
export const challengeKey = (character: string): string => `challenge/${character}`;
export const beatKey = (region: string): string => `beat/${region}`;
export const routinesKey = (self: string): string => `routines/${self}`;
export const visitedKey = (character: string): string => `visited/${character}`;

export const safetyKey = (user: string): string => `safety/${user}`;
export const standingKey = (user: string): string => `standing/${user}`;
export const reportKey = (number: number): string => `report/${number}`;
export const logKey = (number: number): string => `log/${number}`;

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

  /** The item that this one stands in for. */
  originalBehind(id: string): string | undefined {
    const record = this.get(crossingKey(id));
    return record?.kind === "crossing" ? record.original : undefined;
  }

  /** Every item that stands in for another, with the one behind it. */
  crossings(): [standIn: string, original: string][] {
    return this.withPrefix("crossing/").flatMap(([id, record]) => (record.kind === "crossing" ? [[id, record.original]] : []));
  }

  /** Uses an item up. Whatever it stood in for goes with it. */
  destroyItem(id: string): void {
    const original = this.originalBehind(id);
    this.forgetStandIn(id);
    if (original !== undefined) this.destroyItem(original);
    else if (!id.includes("@")) this.set(itemKey(id), { kind: "item", at: NOWHERE });
  }

  /** Removes a copy, and leaves whatever it stood in for alone. */
  forgetStandIn(id: string): void {
    if (this.get(crossingKey(id))) this.remove(crossingKey(id));
    if (!id.includes("@")) return;
    this.remove(copyKey(id));
    this.remove(itemKey(id));
  }

  memory(id: string): Memory {
    const record = this.get(memoryKey(id));
    return record?.kind === "memory" ? record : { kind: "memory", values: {}, done: [], revealed: [] };
  }

  /** Changes part of what is remembered about something. */
  remember(id: string, change: Partial<Memory>): void {
    this.set(memoryKey(id), { ...this.memory(id), ...change });
  }

  engaged(id: string): Engaged | undefined {
    const record = this.get(engagedKey(id));
    return record?.kind === "engaged" ? record : undefined;
  }

  engagedIn(region: string): [id: string, Engaged][] {
    return this.withPrefix("engaged/").flatMap(([id, record]) => (record.kind === "engaged" && record.region === region ? [[id, record]] : []));
  }

  queued(character: string): Queued | undefined {
    const record = this.get(queuedKey(character));
    return record?.kind === "queued" ? record : undefined;
  }

  queuedIn(region: string): [character: string, Queued][] {
    return this.withPrefix("queued/").flatMap(([id, record]) => (record.kind === "queued" && record.region === region ? [[id, record]] : []));
  }

  beat(region: string): Beat | undefined {
    const record = this.get(beatKey(region));
    return record?.kind === "beat" ? record : undefined;
  }

  routines(self: string): Routines["list"] {
    const record = this.get(routinesKey(self));
    return record?.kind === "routines" ? record.list : [];
  }

  visited(character: string): string[] {
    const record = this.get(visitedKey(character));
    return record?.kind === "visited" ? record.places : [];
  }

  dice(): Dice | undefined {
    const record = this.get(DICE_KEY);
    return record?.kind === "dice" ? record : undefined;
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

  safety(user: string): Hidden {
    const record = this.get(safetyKey(user));
    return record?.kind === "safety" ? record : { kind: "safety", muted: [], blocked: [] };
  }

  standing(user: string): Standing {
    const record = this.get(standingKey(user));
    return record?.kind === "standing" ? record : { kind: "standing", letters: [] };
  }

  /** A penalty that has not run out. */
  penalty(kind: "silenced" | "suspended", user: string, now: string): Penalty | undefined {
    const penalty = this.standing(user)[kind];
    return penalty && (penalty.until === undefined || Date.parse(penalty.until) > Date.parse(now)) ? penalty : undefined;
  }

  /** Every report, oldest first. */
  reports(): [number: number, Report][] {
    return this.withPrefix("report/").flatMap(([number, record]): [number, Report][] => (record.kind === "report" ? [[Number(number), record]] : []))
      .sort(([a], [b]) => a - b);
  }

  /** What the administrator has done, oldest first. */
  log(): LogEntry[] {
    return this.withPrefix("log/").sort(([a], [b]) => Number(a) - Number(b)).flatMap(([, record]) => (record.kind === "log" ? [record] : []));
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
  return cleanContentRecord(key, value as Record<string, unknown>) ?? cleanLivingRecord(key, value as Record<string, unknown>)
    ?? cleanRulesRecord(key, value as Record<string, unknown>) ?? cleanSafetyRecord(key, value as Record<string, unknown>);
}

function cleanSafetyRecord(key: string, value: Record<string, unknown>): [string, StateRecord] | undefined {
  const { kind, muted, blocked, silenced, suspended, letters, isAppeal, by, about, words, place, seen, at, closed, text: entry } = value;
  if (typeof kind !== "string" || !key.startsWith(`${kind}/`)) return undefined;
  const isTime = (...times: unknown[]): boolean => times.every((time) => typeof time === "string" && !Number.isNaN(Date.parse(time)));
  const isPerson = (one: unknown): boolean => text(Object(one).user, Object(one).name);
  const person = ({ user, name }: Person): Person => ({ user, name });
  const isPenalty = (one: unknown): boolean => one === undefined || (text(Object(one).why) && (Object(one).until === undefined || isTime(Object(one).until)));
  const penalty = ({ why, until }: Penalty): Penalty => (until === undefined ? { why } : { why, until });
  const isNumbered = /^\w+\/[1-9]\d*$/.test(key);
  switch (kind) {
    case "safety":
      return Array.isArray(muted) && Array.isArray(blocked) && [...muted, ...blocked].every(isPerson) ? [key, { kind, muted: muted.map(person), blocked: blocked.map(person) }] : undefined;
    case "standing": {
      if (!isPenalty(silenced) || !isPenalty(suspended) || !isListOfText(letters)) return undefined;
      const clean: Standing = { kind, letters: [...letters] };
      if (silenced) clean.silenced = penalty(silenced as Penalty);
      if (suspended) clean.suspended = penalty(suspended as Penalty);
      return [key, clean];
    }
    case "report": {
      const isWhole = isNumbered && typeof isAppeal === "boolean" && isPerson(by) && (about === undefined || isPerson(about))
        && text(words, place) && isListOfText(seen) && isTime(at) && (closed === undefined || isTime(closed));
      if (!isWhole) return undefined;
      const clean = { kind, isAppeal, by: person(by as Person), words, place, seen: [...(seen as string[])], at } as Report;
      if (about) clean.about = person(about as Person);
      if (closed) clean.closed = closed as string;
      return [key, clean];
    }
    case "log":
      return isNumbered && isTime(at) && text(by, entry) ? [key, { kind, at, by, text: entry } as LogEntry] : undefined;
    default:
      return undefined;
  }
}

function cleanLivingRecord(key: string, value: Record<string, unknown>): [string, StateRecord] | undefined {
  const { kind, of, at, values, done, revealed, facing, last, owner, region, line, script, actor, words, count: failures, message, offset, stoppedAt, key: trigger } = value;
  if (kind === "copy" && key.startsWith("copy/") && text(of)) {
    const { quality, name, description } = value;
    const clean: Copy = { kind, of: of as string };
    if (quality === "rough" || quality === "fine") clean.quality = quality;
    if (text(name)) clean.name = name as string;
    if (text(description)) clean.description = description as string;
    return [key, clean];
  }
  if (kind === "crossing" && key.startsWith("crossing/") && text(value.original)) return [key, { kind, original: value.original as string }];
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
    if (value.isAutomatic === true) clean.isAutomatic = true;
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

function cleanRulesRecord(key: string, value: Record<string, unknown>): [string, StateRecord] | undefined {
  const { kind, region, foe, domain, skill, isDefending, isChosen, tested, stats, skills, lost, at, from, last, list, places, fixed, replies, effort } = value;
  if (typeof kind !== "string" || (key !== kind && !key.startsWith(`${kind}/`))) return undefined;
  const isDomain = DOMAINS.some((known) => known === domain);
  switch (kind) {
    case "sheet":
      return isRecordOf(stats, "number") && isRecordOf(skills, "number") ? [key, { kind, stats: { ...(stats as Sheet["stats"]) }, skills: { ...(skills as Sheet["skills"]) } }] : undefined;
    case "harm":
      return isRecordOf(lost, "number") && Number.isFinite(at) ? [key, { kind, lost: { ...(lost as Harm["lost"]) }, at: at as number }] : undefined;
    case "engaged": {
      if (!text(region, foe) || !isDomain || !optionalText(skill, tested) || typeof isDefending !== "boolean" || typeof isChosen !== "boolean") return undefined;
      const clean = { kind, region, foe, domain, isDefending, isChosen } as Engaged;
      if (skill !== undefined) clean.skill = skill as string;
      if (tested !== undefined) clean.tested = tested as string;
      return [key, clean];
    }
    case "queued": {
      const isWhole = text(region) && Array.isArray(replies) && replies.every((reply) => text(Object(reply).routine, Object(reply).line));
      if (!isWhole) return undefined;
      const clean: Queued = { kind, region: region as string, replies: replies.map(({ routine, line }) => ({ routine, line })) };
      const { type, recipe, name, description } = Object(effort) as Record<string, unknown>;
      if (type === "search") clean.effort = { type };
      if (type === "craft" && text(recipe) && optionalText(name, description)) {
        clean.effort = { type, recipe: recipe as string, ...(name !== undefined && { name: name as string }), ...(description !== undefined && { description: description as string }) };
      }
      return [key, clean];
    }
    case "challenge":
      return text(from) && isDomain && optionalText(skill) ? [key, { kind, from, domain, ...(skill !== undefined && { skill }) } as Challenge] : undefined;
    case "beat":
      return Number.isFinite(last) ? [key, { kind, last: last as number }] : undefined;
    case "routines": {
      const isWhole = Array.isArray(list) && list.every((routine) => text(Object(routine).name, Object(routine).script) && typeof Object(routine).isOn === "boolean");
      return isWhole ? [key, { kind, list: list.map(({ name, script, isOn }) => ({ name, script, isOn })) }] : undefined;
    }
    case "visited":
      return isListOfText(places) ? [key, { kind, places: [...places] }] : undefined;
    case "dice":
      return count(fixed) && (fixed as number) >= 1 && (fixed as number) <= 100 ? [key, { kind, fixed: fixed as number }] : undefined;
    default:
      return undefined;
  }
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
    if (record.kind === "crossing") return records.has(copyKey(key.slice("crossing/".length)));
    if (record.kind === "pack") return record.live === 0 || records.has(versionKey(key.slice("pack/".length), record.live));
    return record.kind !== "character" || records.has(userKey(record.user));
  });
}
