// Responses that players save for themselves. Each answers an event with an
// ordinary command, on the next beat, with no more rights than its player.
import { hourOf, partOfDay } from "./clock.ts";
import { parseCommand, PlayerError } from "./command.ts";
import type { Verb } from "./command.ts";
import type { Problem } from "./content.ts";
import { requestBeat } from "./beats.ts";
import { blanksIn, evaluate, ExpressionError, fillBlanks, readExpression, readSheetPath } from "./expression.ts";
import type { Expression, Facts } from "./expression.ts";
import { Fields, SLUG } from "./fields.ts";
import { readKdl, writeKdl } from "./kdl.ts";
import type { KdlNode } from "./kdl.ts";
import { says } from "./names.ts";
import { isPool, isStat } from "./rules.ts";
import type { Notice, Stage } from "./stage.ts";
import { queuedKey, routinesKey } from "./state.ts";
import type { Routines as Saved } from "./state.ts";
import { originalOf, regionOf } from "./whereabouts.ts";
import type { Player } from "./whereabouts.ts";

const MAX_ROUTINES = 20;
const MAX_REPLIES = 5;
/** `round` comes on each beat of a contest in which the player has not chosen a move. */
const EVENTS = ["enter", "leave", "hear", "give", "conflict", "harm", "round"] as const;
type Event = (typeof EVENTS)[number];

/** What a routine may do. Building and administration stay in the player's own hands. */
const ALLOWED: readonly Verb[] = ["say", "emote", "look", "go", "take", "drop", "give", "use", "attack", "argue", "outwit", "defend", "concede", "search", "void"];

interface Routine {
  event: Event;
  match: string[];
  needs?: Expression;
  line: string;
}

export class Routines {
  private readonly stage: Stage;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  list(player: Player): Saved["list"] {
    return this.stage.draft.routines(player.self);
  }

  save(player: Player, name: string, fields: KdlNode[]): void {
    if (!SLUG.test(name)) throw new PlayerError("Name a routine with lowercase letters, digits and hyphens, such as greet.");
    const script = fields.map((field) => writeKdl(field)).join("\n");
    readRoutine(script);
    const others = this.list(player).filter((routine) => routine.name !== name);
    if (others.length >= MAX_ROUTINES) throw new PlayerError(`You can save up to ${MAX_ROUTINES} routines.`);
    this.store(player, [...others, { name, script, isOn: true }]);
  }

  change(player: Player, name: string, change: "on" | "off" | "remove"): void {
    const list = this.list(player);
    if (!list.some((routine) => routine.name === name)) throw new PlayerError(`You have no routine called "${name}".`);
    if (change === "remove") return this.store(player, list.filter((routine) => routine.name !== name));
    this.store(player, list.map((routine) => (routine.name === name ? { ...routine, isOn: change === "on" } : routine)));
  }

  /** Queues the answers of everyone concerned. What one routine does never sets off another. */
  notice({ event, by, place, to, words }: Notice): void {
    if (this.stage.isAutomatic()) return;
    const other = this.stage.draft.character(by)?.user;
    for (const player of this.stage.where.playersAt(place)) {
      if (other !== undefined && this.stage.where.hides(player.user, other, event === "hear")) continue;
      if (player.id === by || (to !== undefined && player.id !== to)) continue;
      for (const { name, line } of this.answers(player, event, by, words)) this.queue(player, name, line);
    }
  }

  /** The move for a player who has not chosen one. The first routine that fits decides. */
  moveFor(player: Player, foe: string): string | undefined {
    return this.answers(player, "round", foe, undefined)[0]?.line;
  }

  private answers(player: Player, event: Event, by: string, words: string | undefined): { name: string; line: string }[] {
    const facts = this.facts(player, by, words);
    return this.list(player).filter(({ isOn }) => isOn).flatMap(({ name, script }) => {
      const routine = readRoutine(script);
      const fits = routine.event === event
        && (!routine.match.length || routine.match.some((phrase) => says(words ?? "", phrase)))
        && (!routine.needs || evaluate(routine.needs, facts));
      return fits ? [{ name, line: fillLine(routine.line, facts) }] : [];
    });
  }

  private queue(player: Player, routine: string, line: string): void {
    const { draft } = this.stage;
    const region = regionOf(this.stage.where.placeOf(player.user));
    const queued = draft.queued(player.id) ?? { kind: "queued", region, replies: [] };
    if (queued.replies.length >= MAX_REPLIES || queued.replies.some((reply) => reply.routine === routine)) return;
    draft.set(queuedKey(player.id), { ...queued, region, replies: [...queued.replies, { routine, line }] });
    requestBeat(this.stage, region);
  }

  private store(player: Player, list: Saved["list"]): void {
    if (list.length) this.stage.draft.set(routinesKey(player.self), { kind: "routines", list });
    else this.stage.draft.remove(routinesKey(player.self));
  }

  /** `self` is the player, and `actor` is whoever set the routine off. */
  private facts(player: Player, by: string, words: string | undefined): Facts {
    const { sheets, where, now } = this.stage;
    const has = (holder: string, id: string): boolean => where.itemsAt(holder).some((item) => [originalOf(item.id), originalOf(item.id).split(":")[1]].includes(id));
    return {
      read: (path) => {
        const found = readSheetPath(path);
        if (found) {
          const id = found.scope === "self" ? player.id : by;
          if (isPool(found.name)) return sheets.left(id, found.name);
          return isStat(found.name) ? sheets.statsOf(id)[found.name] : sheets.levelOf(id, found.name);
        }
        switch (path) {
          case "self.name": return player.name;
          case "actor.name": return where.nameOf(by);
          case "region.name": return this.stage.content().regions.get(regionOf(player.id))?.name ?? null;
          case "time.hour": return hourOf(now);
          case "time.part": return partOfDay(now);
          case "words": return words ?? null;
          default: return null;
        }
      },
      has: (scope, id) => has(scope === "self" ? player.id : by, id),
      isHere: (id) => where.locationOf(id.includes(":") ? id : `${regionOf(player.id)}:${id}`) === where.placeOf(player.user),
    };
  }
}

const EXAMPLE = 'routine greet { when enter; do "say Hello, {actor.name}!" }';

function readRoutine(script: string): Routine {
  const result = readKdl(script);
  if ("problems" in result) throw new PlayerError("That routine could not be read.");
  const problems: Problem[] = [];
  const root: KdlNode = { name: "routine", args: [], props: new Map(), children: result.nodes, line: 1, start: 0, end: 0 };
  const fields = new Fields(root, "", problems);
  const [when] = fields.all("when");
  const event = EVENTS.find((known) => known === when?.args[0]);
  const line = fields.text("do");
  const needsText = fields.optionalText("needs");
  const match = String(when?.props.get("match") ?? "").split(",").map((phrase) => phrase.trim()).filter(Boolean);
  fields.finish();
  if (!event) throw new PlayerError(`Say when, with one of ${EVENTS.join(", ")}. Try: ${EXAMPLE}`);
  if (problems[0]) throw new PlayerError(`${problems[0].message} Try: ${EXAMPLE}`);
  const routine: Routine = { event, match, line };
  if (needsText !== undefined) routine.needs = readCondition(needsText);
  blanksIn(line).forEach(readCondition);
  checkLine(line);
  return routine;
}

function readCondition(text: string): Expression {
  try {
    const expression = readExpression(text);
    if (/\.memory\./.test(text)) throw new PlayerError("A routine cannot use memory. Ask about names, words, skills, health or what someone carries.");
    return expression;
  } catch (error) {
    throw error instanceof ExpressionError ? new PlayerError(error.message) : error;
  }
}

const isSpeech = (line: string): boolean => /^\s*(say|emote)\b|^\s*[":]/i.test(line);

/** Quotes each value, unless it is part of what the player says. */
function fillLine(line: string, facts: Facts): string {
  return fillBlanks(line, facts, isSpeech(line) ? undefined : (value) => JSON.stringify(value));
}

/** Refuses anything but the ordinary things a player does. */
function checkLine(line: string): void {
  const { verb } = parseCommand(isSpeech(line) ? line : line.replace(/\{[^{}]*\}/g, "someone"));
  if (!ALLOWED.includes(verb)) throw new PlayerError(`A routine cannot ${verb}. It can ${ALLOWED.join(", ")}.`);
}
