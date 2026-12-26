// Reads what authors write in triggers and scenes, and checks it.
import { readDuration } from "./clock.ts";
import { blanksIn, ExpressionError, idsIn, readExpression, readMemoryPath } from "./expression.ts";
import type { Expression, Scope } from "./expression.ts";
import { SLUG } from "./fields.ts";
import type { Fields } from "./fields.ts";
import { writeKdl } from "./kdl.ts";
import type { KdlNode } from "./kdl.ts";
import { readMarkup } from "./markup.ts";
import { DOMAINS, isPool, POOL_NAMES } from "./rules.ts";
import type { Domain, Pool } from "./rules.ts";

export const EVENTS = ["enter", "leave", "look", "hear", "talk", "take", "drop", "give", "use", "craft", "conflict", "harm", "defeat", "victory", "tick", "time", "signal"] as const;
export type Event = (typeof EVENTS)[number];
/** These happen by themselves, so there is no actor. */
const UNPROMPTED: readonly Event[] = ["tick", "time"];
/** There is no action to stop here. */
const ONLY_AFTER: readonly Event[] = ["harm", "defeat", "victory", "tick", "time", "signal"];

const MAX_TEXT = 2000;
const LEAST_TICK_MS = 10_000;
const LEAST_WAIT_MS = 1000;

export type OwnerKind = "region" | "location" | "exit" | "item" | "character";

/** One step of a trigger or scene, as data. */
export type Action =
  | { type: "say" | "emote"; text: string }
  | { type: "describe"; text: string; toActor: boolean }
  | { type: "stop"; text: string }
  | { type: "move"; what: string; to: string }
  | { type: "create"; item: string; in: string }
  | { type: "remove"; item: string }
  | { type: "set"; scope: Scope; name: string; value: string | number | boolean | null }
  | { type: "add"; scope: Scope; name: string; by: number }
  | { type: "reveal"; exit: string; toActor: boolean }
  | { type: "signal"; name: string }
  | { type: "scene"; scene: string }
  | { type: "roll"; skill: string; difficulty: number; success: Action[]; cost: Action[]; failure: Action[] }
  /** A negative amount heals. */
  | { type: "harm"; who: "actor" | "self"; pool: Pool; by: number }
  | { type: "conflict"; domain: Domain }
  | { type: "each visitor"; body: Action[] }
  | { type: "if"; test: Expression; then: Action[]; otherwise: Action[] }
  /** Kept as text, because it is saved while it waits. */
  | { type: "after"; delay: number; script: string };

export interface Trigger {
  /** Tells triggers of one owner apart, and stays the same when their text changes. */
  key: string;
  owner: string;
  ownerKind: OwnerKind;
  region: string;
  line: number;
  timing: "before" | "when";
  event: Event;
  once?: "actor" | "ever";
  chance?: number;
  needs?: Expression;
  /** Phrases to hear. */
  match?: string[];
  /** The item that must be involved. */
  item?: string;
  /** What the item must be used on. */
  on?: string;
  exit?: string;
  domain?: Domain;
  signal?: string;
  every?: number;
  hour?: number;
  body: Action[];
}

export interface Choice {
  label: string;
  needs?: Expression;
  body: Action[];
}

export interface Scene {
  id: string;
  region: string;
  line: number;
  /** The character that offers it. */
  with: string;
  topic: string;
  once: boolean;
  needs?: Expression;
  body: Action[];
  choices: Choice[];
}

export type Referent = "item" | "new item" | "character" | "location" | "scene" | "exit" | "style" | "skill" | "thing";

export interface Setting {
  region: string;
  owner: string;
  ownerKind: OwnerKind;
  /** Checks, once everything has been read, that something exists. */
  refer(id: string, kind: Referent, fields: Fields): void;
}

interface Moment extends Setting {
  hasActor: boolean;
  canStop: boolean;
}

export function readTriggers(fields: Fields, setting: Setting): Trigger[] {
  const nodes = [...fields.all("when"), ...fields.all("before")].sort((a, b) => a.start - b.start);
  const counts = new Map<string, number>();
  return nodes.flatMap((node) => {
    const trigger = readTrigger(fields.nested(node), node, setting);
    if (!trigger) return [];
    const label = `${trigger.timing} ${trigger.event}`;
    const count = (counts.get(label) ?? 0) + 1;
    counts.set(label, count);
    return [{ ...trigger, key: `${setting.owner} ${label} ${count}` }];
  });
}

function readTrigger(fields: Fields, node: KdlNode, setting: Setting): Trigger | undefined {
  const timing = node.name as Trigger["timing"];
  const event = EVENTS.find((known) => known === node.args[0]);
  if (!event || node.args.length > 1) {
    fields.error(`${timing} needs one event: ${EVENTS.join(", ")}.`);
    return undefined;
  }
  if (timing === "before" && ONLY_AFTER.includes(event)) fields.error(`Nothing can stop a ${event}. Use when instead of before.`);
  if (setting.ownerKind === "exit" && event !== "use") fields.error("An exit only has the event use, such as: before use { stop \"It is locked.\" }");

  const hasActor = !UNPROMPTED.includes(event);
  const trigger: Trigger = { key: "", owner: setting.owner, ownerKind: setting.ownerKind, region: setting.region, line: node.line, timing, event, body: [] };
  readConditions(fields, trigger, setting, hasActor);
  readFilters(fields, trigger, setting);
  trigger.body = readActions(node.children, fields, { ...setting, hasActor, canStop: timing === "before" });
  if (!node.children.length) fields.error("Say what happens, such as: { say \"Hello.\" }");
  fields.finish({ hasBody: true });
  return trigger;
}

function readConditions(fields: Fields, trigger: Trigger, setting: Setting, hasActor: boolean): void {
  const once = fields.optionalProperty("once", "string");
  if (once === "ever" || (once === "actor" && hasActor)) trigger.once = once;
  else if (once !== undefined) fields.error(hasActor ? "once= must be actor or ever." : "This has no actor, so once= can only be ever.");
  const chance = fields.optionalProperty("chance", "number");
  if (chance !== undefined) {
    if (chance > 0 && chance <= 100) trigger.chance = chance;
    else fields.error("chance= must be from 1 to 100.");
  }
  const needs = readCondition(fields.optionalProperty("needs", "string"), fields, setting);
  if (needs) trigger.needs = needs;
}

function readFilters(fields: Fields, trigger: Trigger, setting: Setting): void {
  const { event } = trigger;
  if (event === "hear") {
    const match = fields.optionalProperty("match", "string")?.split(",").map((phrase) => phrase.trim()).filter(Boolean);
    if (match?.length) trigger.match = match;
  }
  if (["take", "drop", "give", "use", "craft"].includes(event) && setting.ownerKind !== "exit") {
    const item = fields.optionalProperty("item", "string");
    if (item) trigger.item = reference(item, "item", fields, setting);
  }
  if (event === "use") {
    const on = fields.optionalProperty("on", "string");
    if (on) trigger.on = reference(on, "thing", fields, setting);
  }
  if (event === "enter" || event === "leave") {
    const exit = fields.optionalProperty("exit", "string");
    if (exit) trigger.exit = exit;
  }
  if (["conflict", "harm", "defeat", "victory"].includes(event)) {
    const kind = fields.optionalProperty("kind", "string");
    const domain = DOMAINS.find((known) => known === kind);
    if (domain) trigger.domain = domain;
    else if (kind !== undefined) fields.error(`kind= must be one of: ${DOMAINS.join(", ")}.`);
  }
  if (event === "signal") {
    const signal = fields.property("name", "string");
    if (signal) trigger.signal = signal;
  }
  if (event === "tick") {
    const every = duration(fields.property("every", "string"), LEAST_TICK_MS, fields);
    if (every) trigger.every = every;
  }
  if (event === "time") {
    const hour = fields.property("at", "number");
    if (hour !== undefined && Number.isInteger(hour) && hour >= 0 && hour <= 23) trigger.hour = hour;
    else if (hour !== undefined) fields.error("at= must be a whole hour from 0 to 23.");
  }
}

export function readScene(fields: Fields, node: KdlNode, id: string, setting: Omit<Setting, "owner" | "ownerKind">): Scene {
  const character = fields.text("with");
  const topic = fields.text("topic");
  const needsText = fields.optionalText("needs");
  const once = fields.flag("once");
  const [script, extra] = fields.all("do");
  if (extra) fields.error("This scene has more than one do.", extra.line);
  if (!script) fields.error("Add what happens, such as: do { say \"Hello.\" }");
  const owner = character ? reference(character, "character", fields, { ...setting, owner: "", ownerKind: "character" }) : "";
  const moment: Moment = { ...setting, owner, ownerKind: "character", hasActor: true, canStop: false };
  const scene: Scene = {
    id, region: setting.region, line: node.line, with: owner, topic, once,
    body: script ? readActions(script.children, fields.nested(script), moment) : [],
    choices: fields.all("choice").flatMap((choice) => readChoice(fields.nested(choice), choice, moment)),
  };
  const needs = readCondition(needsText, fields, moment);
  if (needs) scene.needs = needs;
  fields.finish();
  return scene;
}

function readChoice(fields: Fields, node: KdlNode, moment: Moment): Choice[] {
  const [label, extra] = node.args;
  if (typeof label !== "string" || !label.trim() || extra !== undefined) {
    fields.error('Give this choice its text, such as: choice "Ask about the lamp" { }');
    return [];
  }
  const choice: Choice = { label, body: readActions(node.children, fields, moment) };
  const needs = readCondition(fields.optionalProperty("needs", "string"), fields, moment);
  if (needs) choice.needs = needs;
  fields.finish({ hasBody: true });
  return [choice];
}

export function readActions(nodes: KdlNode[], parent: Fields, moment: Moment): Action[] {
  const actions: Action[] = [];
  for (const [index, node] of nodes.entries()) {
    const fields = parent.nested(node);
    if (node.name === "else") {
      const before = actions.at(-1);
      if (before?.type === "if" && nodes[index - 1]?.name === "if") before.otherwise = readActions(node.children, fields, moment);
      else fields.error("else must come straight after an if.");
      continue;
    }
    const action = readAction(node, fields, moment);
    if (action) actions.push(action);
  }
  return actions;
}

function readAction(node: KdlNode, fields: Fields, moment: Moment): Action | undefined {
  const finish = (hasBody = false): void => fields.finish({ hasBody });
  const word = typeof node.args[0] === "string" ? node.args[0] : undefined;
  if (word === undefined && node.name !== "reveal") {
    fields.error(ACTIONS[node.name] ? `This is not complete. Try: ${ACTIONS[node.name]}` : unknownAction(node.name));
    return undefined;
  }
  const first = word ?? "";
  switch (node.name) {
    case "say": case "emote":
      if (moment.ownerKind !== "character" && moment.ownerKind !== "item") fields.error(`A ${moment.ownerKind} cannot ${node.name}. Use describe.`);
      finish();
      return { type: node.name, text: script(first, fields, moment) };
    case "describe": {
      const toActor = isToActor(fields.optionalProperty("to", "string"), "here", fields, moment);
      finish();
      return { type: "describe", text: script(first, fields, moment), toActor };
    }
    case "stop":
      if (!moment.canStop) fields.error("Only a before trigger can stop something.");
      finish();
      return { type: "stop", text: script(first, fields, moment) };
    case "move": {
      const to = fields.property("to", "string") ?? "";
      if (first === "actor") needActor(fields, moment);
      if (first === "self" && !["item", "character"].includes(moment.ownerKind)) fields.error(`A ${moment.ownerKind} cannot move.`);
      const what = first === "actor" || first === "self" ? first : reference(first, "thing", fields, moment);
      finish();
      return { type: "move", what, to: reference(to, "location", fields, moment) };
    }
    case "create": {
      const place = fields.property("in", "string") ?? "";
      if (place === "actor") needActor(fields, moment);
      if (place === "self" && moment.ownerKind !== "character" && moment.ownerKind !== "location") fields.error(`A ${moment.ownerKind} cannot hold things. Use in=here.`);
      const holder = ["actor", "self", "here"].includes(place) ? place : reference(place, "location", fields, moment);
      finish();
      return { type: "create", item: reference(first, "new item", fields, moment), in: holder };
    }
    case "remove":
      if (first === "self" && moment.ownerKind !== "item") fields.error("Only an item can remove itself.");
      finish();
      return { type: "remove", item: first === "self" ? first : reference(first, "item", fields, moment) };
    case "set": case "add":
      return readMemoryChange(node, fields, moment);
    case "reveal": {
      const exit = fields.property("exit", "string") ?? "";
      const toActor = isToActor(fields.optionalProperty("to", "string"), "everyone", fields, moment);
      finish();
      return { type: "reveal", exit: reference(exit, "exit", fields, moment), toActor };
    }
    case "roll": return readRoll(node, first, fields, moment);
    case "harm": case "heal": {
      if (first === "actor") needActor(fields, moment);
      else if (first !== "self" || moment.ownerKind !== "character") fields.error(`${node.name} needs actor, or self for a character.`);
      const [pool, extra] = [...node.props.keys()].filter(isPool);
      const by = pool && fields.property(pool, "number");
      if (!pool || extra || !by || !Number.isInteger(by) || by < 0) fields.error(`Name one of ${POOL_NAMES.join(", ")} and a whole number, such as: ${ACTIONS[node.name]}`);
      finish();
      return { type: "harm", who: first === "self" ? "self" : "actor", pool: pool ?? "health", by: (by ?? 0) * (node.name === "heal" ? -1 : 1) };
    }
    case "conflict": {
      needActor(fields, moment);
      if (moment.ownerKind !== "character") fields.error("Only a character can start a conflict.");
      const domain = DOMAINS.find((known) => known === first);
      if (!domain) fields.error(`conflict needs one of: ${DOMAINS.join(", ")}.`);
      finish();
      return { type: "conflict", domain: domain ?? "physical" };
    }
    case "signal":
      if (!SLUG.test(first)) fields.error("Name a signal with lowercase letters, digits and hyphens.");
      finish();
      return { type: "signal", name: first };
    case "scene":
      needActor(fields, moment);
      finish();
      return { type: "scene", scene: reference(first, "scene", fields, moment) };
    case "if":
      finish(true);
      return { type: "if", test: readCondition(first, fields, moment) ?? { type: "value", value: false }, then: readActions(node.children, fields, moment), otherwise: [] };
    case "each":
      if (first !== "visitor") fields.error("each takes visitor, as: each visitor { }");
      finish(true);
      return { type: "each visitor", body: readActions(node.children, fields, { ...moment, hasActor: true, canStop: false }) };
    case "after":
      finish(true);
      // Read now to find mistakes, and again when the time comes.
      readActions(node.children, fields, { ...moment, canStop: false });
      return { type: "after", delay: duration(first, LEAST_WAIT_MS, fields) ?? LEAST_WAIT_MS, script: node.children.map((child) => writeKdl(child)).join("\n") };
    default:
      fields.error(unknownAction(node.name));
      return undefined;
  }
}

/** Every action, with an example. */
export const ACTIONS: Record<string, string> = {
  say: 'say "Good evening."',
  emote: 'emote "looks up."',
  describe: 'describe "A bell rings." to=actor',
  stop: 'stop "The door is locked."',
  move: "move self to=market-square",
  create: "create brass-key in=actor",
  remove: "remove brass-key",
  set: "set actor.memory.trust #true",
  add: "add actor.memory.visits 1",
  reveal: "reveal exit=market-square.cellar to=actor",
  signal: "signal lamps-lit",
  scene: "scene old-cellar",
  roll: "roll persuasion difficulty=40 { success { }; failure { } }",
  harm: "harm actor health=5",
  heal: "heal actor health=5",
  conflict: "conflict physical",
  if: 'if "actor.memory.trust" { }',
  each: "each visitor { }",
  after: 'after "3s" { }',
};

const unknownAction = (name: string): string => `"${name}" is not something a trigger can do. Use ${Object.keys(ACTIONS).join(", ")}.`;

function readRoll(node: KdlNode, skill: string, fields: Fields, moment: Moment): Action {
  needActor(fields, moment);
  if (skill) moment.refer(skill, "skill", fields);
  const difficulty = readDifficulty(fields);
  const outcome = (name: string): Action[] | undefined => {
    const [found, extra] = fields.all(name);
    if (extra) fields.error(`This roll has more than one ${name}.`, extra.line);
    return found && readActions(found.children, fields.nested(found), moment);
  };
  const success = outcome("success");
  const failure = outcome("failure");
  const cost = outcome("cost");
  if (!success && !failure) fields.error(`Say what follows, such as: ${ACTIONS.roll}`);
  fields.finish();
  return { type: "roll", skill, difficulty, success: success ?? [], cost: cost ?? success ?? [], failure: failure ?? [] };
}

export function readDifficulty(fields: Fields): number {
  const difficulty = fields.property("difficulty", "number") ?? 0;
  if (difficulty < 0 || difficulty > 100) fields.error("difficulty= must be from 0 to 100.");
  return difficulty;
}

/** Something hidden in a place, which a search can turn up once for each character. */
export interface Discovery {
  key: string;
  owner: string;
  region: string;
  line: number;
  skill: string;
  difficulty: number;
  body: Action[];
}

export function readDiscovery(fields: Fields, node: KdlNode, setting: Setting): Discovery | undefined {
  const id = fields.slug();
  const skill = fields.property("skill", "string") ?? "";
  if (skill) setting.refer(skill, "skill", fields);
  const difficulty = readDifficulty(fields);
  const body = readActions(node.children, fields, { ...setting, hasActor: true, canStop: false });
  if (!body.length) fields.error("Say what is found, such as: { describe \"A loose brick.\" to=actor }");
  fields.finish({ hasBody: true });
  return id ? { key: `${setting.owner} discovery ${id}`, owner: setting.owner, region: setting.region, line: node.line, skill, difficulty, body } : undefined;
}

function readMemoryChange(node: KdlNode, fields: Fields, moment: Moment): Action | undefined {
  const [path, value, extra] = node.args;
  const memory = readMemoryPath(String(path));
  if (!memory) fields.error("Name what to remember as actor.memory.something, self.memory.something or region.memory.something.");
  if (value === undefined || extra !== undefined) fields.error(`Give one value, such as: ${ACTIONS[node.name]}`);
  fields.finish();
  if (!memory || value === undefined) return undefined;
  if (memory.scope === "actor") needActor(fields, moment);
  if (node.name === "set") return { type: "set", ...memory, value: typeof value === "string" ? script(value, fields, moment) : value };
  if (typeof value === "number") return { type: "add", ...memory, by: value };
  fields.error(`add needs a number, such as: ${ACTIONS.add}`);
  return undefined;
}

function isToActor(to: string | undefined, other: string, fields: Fields, moment: Moment): boolean {
  if (to === "actor") needActor(fields, moment);
  else if (to !== undefined && to !== other) fields.error(`to= must be actor or ${other}.`);
  return to === "actor";
}

function needActor(fields: Fields, moment: Moment): void {
  if (!moment.hasActor) fields.error("Nobody sets this off, so there is no actor. Use each visitor { } to reach everyone here.");
}

/** Text to show, whose blanks must be readable. */
function script(text: string, fields: Fields, setting: Setting): string {
  if (!text.trim()) fields.error("Add some text.");
  if (text.length > MAX_TEXT) fields.error(`Keep each text under ${MAX_TEXT} characters.`);
  for (const blank of blanksIn(text)) readCondition(blank, fields, setting);
  for (const { style } of readMarkup(text, setting.region)) if (style) setting.refer(style, "style", fields);
  return text;
}

function readCondition(source: string | undefined, fields: Fields, setting: Setting): Expression | undefined {
  if (source === undefined) return undefined;
  try {
    const expression = readExpression(source);
    for (const { id, kind } of idsIn(expression)) {
      if (kind === "skill") setting.refer(id, kind, fields);
      else reference(id, kind, fields, setting);
    }
    return expression;
  } catch (error) {
    if (!(error instanceof ExpressionError)) throw error;
    fields.error(error.message);
    return undefined;
  }
}

function duration(text: string | undefined, least: number, fields: Fields): number | undefined {
  if (text === undefined) return undefined;
  const found = readDuration(text);
  if (found !== undefined && found >= least) return found;
  fields.error(`Write a time of at least ${least / 1000} seconds as a number and s, m, h or d, such as "10m".`);
  return undefined;
}

function reference(id: string, kind: Referent, fields: Fields, { region, refer }: Setting): string {
  const full = id.includes(":") ? id : `${region}:${id}`;
  if (id) refer(full, kind, fields);
  return full;
}
