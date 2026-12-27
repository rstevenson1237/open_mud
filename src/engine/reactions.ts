// Runs triggers and scenes. Each runs with its region's rights only. One that
// fails is undone completely, and its author is told why.
import { hourOf, partOfDay } from "./clock.ts";
import { PlayerError } from "./command.ts";
import { findSkill } from "./content.ts";
import type { Item, Resident } from "./content.ts";
import type { Message, MessageKind } from "./engine.ts";
import { evaluate, explain, fillBlanks, readSheetPath } from "./expression.ts";
import type { Expression, Facts, Scope, Value } from "./expression.ts";
import { Fields } from "./fields.ts";
import { readKdl } from "./kdl.ts";
import { plain, readMarkup } from "./markup.ts";
import { says } from "./names.ts";
import { readActions } from "./script.ts";
import type { Action, Choice, Scene, Trigger } from "./script.ts";
import { isPool, isStat, roll } from "./rules.ts";
import type { Happening, Stage } from "./stage.ts";
import { copyKey, itemKey, residentKey, timersKey, troubleKey, waitingKey } from "./state.ts";
import type { Waiting } from "./state.ts";
import { timedTriggers, timersIn } from "./timers.ts";
import { originalOf } from "./whereabouts.ts";
import type { Player } from "./whereabouts.ts";

export const STEP_LIMIT = 500;
/** How many scripts can set each other off, one inside another. */
export const DEPTH_LIMIT = 30;
export const FAILURE_LIMIT = 3;
const MAX_WAITING = 100;
const MAX_COPIES = 200;
const MAX_MEMORIES = 100;
const MAX_MEMORY_LENGTH = 200;

/** One script while it runs. */
export interface Run {
  key: string;
  owner: string;
  region: string;
  line: number;
  actor?: Player | undefined;
  words?: string | undefined;
  item?: string | undefined;
}

class ScriptError extends Error {}

export class Reactions {
  private readonly stage: Stage;
  private depth = 0;
  private steps = 0;
  private chain: string[] = [];

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Runs every trigger that fits. `ran` counts them, and `stopped` means the action must not happen. */
  run(timing: Trigger["timing"], happening: Happening): { ran: number; stopped: boolean } {
    let ran = 0;
    for (const owner of new Set(happening.owners)) {
      for (const trigger of this.stage.content().triggers.get(originalOf(owner)) ?? []) {
        const { actor, place } = happening;
        if (actor && place !== undefined && this.stage.where.placeOf(actor.user) !== place) return { ran, stopped: false };
        if (trigger.timing !== timing || trigger.event !== happening.event) continue;
        const run: Run = { ...trigger, owner, actor, words: happening.words, item: happening.item };
        const obstacle = this.obstacle(trigger, run, happening);
        if (obstacle) {
          this.note(run, `did not run: ${obstacle}`);
          continue;
        }
        let stopped = false;
        const isDone = this.attempt(run, () => {
          this.markOnce(trigger, run);
          stopped = this.perform(trigger.body, run);
        });
        if (isDone) ran += 1;
        if (isDone && stopped) return { ran, stopped };
      }
    }
    return { ran, stopped: false };
  }

  /** Runs something that is not a trigger, with the same safety. */
  runScript(run: Run, body: Action[]): boolean {
    return !this.isOff(run) && this.attempt(run, () => this.perform(body, run));
  }

  /** Runs whatever a region should have done by now, once each. */
  catchUp(region: string): void {
    const { draft, now } = this.stage;
    const content = this.stage.content();
    const last = draft.timers(region)?.last ?? {};
    // A clock set back would otherwise leave timers waiting for the old time.
    const lost = Object.entries(last).filter(([, at]) => at > now).map(([key]) => key);
    const due = timersIn(region, content, draft, now).filter(({ at }) => at <= now);
    const ran = new Set(due.flatMap((timer) => ("trigger" in timer ? [timer.trigger.key] : [])));
    const next = Object.fromEntries(timedTriggers(region, content).map(({ key }) =>
      [key, ran.has(key) || lost.includes(key) || !Object.hasOwn(last, key) ? now : last[key]!]));
    if (JSON.stringify(next) !== JSON.stringify(last)) draft.set(timersKey(region), { kind: "timers", last: next });

    for (const timer of due) {
      if ("trigger" in timer) this.runTimer(timer.trigger);
      else this.resume(timer.code, timer.waiting);
    }
  }

  // Scenes

  scenesOf(resident: string, actor: Player): Scene[] {
    return [...this.stage.content().scenes.values()].filter((scene) => {
      if (scene.with !== resident) return false;
      const run = this.sceneRun(scene, actor);
      const obstacle = this.isOff(run) ? "it is switched off"
        : scene.once && this.stage.draft.memory(actor.id).done.includes(scene.id) ? "it has happened"
        : this.unmet(scene.needs, run);
      if (obstacle) this.note(run, `is not offered: ${obstacle}`);
      return !obstacle;
    });
  }

  playScene(scene: Scene, actor: Player): void {
    const run = this.sceneRun(scene, actor);
    this.attempt(run, () => this.enact(scene, run));
  }

  choose(scene: Scene, number: number, actor: Player): void {
    const run = this.sceneRun(scene, actor);
    const choice = scene.choices[this.stage.draft.memory(actor.id).facing?.choices[number - 1] ?? -1];
    if (!choice || this.unmet(choice.needs, run)) throw new PlayerError(`There is no choice ${number}.`);
    this.stage.tell([actor.user], "action", plain(choice.label));
    this.attempt(run, () => {
      this.stage.draft.remember(actor.id, { facing: undefined });
      this.perform(choice.body, run);
    });
  }

  private enact(scene: Scene, run: Run): void {
    const { draft } = this.stage;
    const actor = run.actor!;
    const { done } = draft.memory(actor.id);
    if (scene.once && !done.includes(scene.id)) draft.remember(actor.id, { done: [...done, scene.id] });
    draft.remember(actor.id, { facing: undefined });
    this.perform(scene.body, run);
    const open = scene.choices.map((choice, index): [Choice, number] => [choice, index]).filter(([{ needs }]) => !this.unmet(needs, run));
    // The scene may already have led to another, with choices of its own.
    if (!open.length || draft.memory(actor.id).facing) return;
    draft.remember(actor.id, { facing: { scene: scene.id, choices: open.map(([, index]) => index) } });
    for (const [position, [{ label }]] of open.entries()) {
      this.stage.tell([actor.user], "text", [{ text: `${position + 1}. ` }, { text: label, command: `choose ${position + 1}` }]);
    }
  }

  private sceneRun({ id, with: owner, region, line }: Scene, actor: Player): Run {
    return { key: id, owner, region, line, actor };
  }

  // Deciding what runs

  private obstacle(trigger: Trigger, run: Run, { words = "", item, on, exit, signal, domain }: Happening): string | undefined {
    const { match, once, chance, needs } = trigger;
    if (this.isOff(run)) return "it is switched off, because it failed too often";
    if (match && !match.some((phrase) => says(words, phrase))) return `nobody said ${match.join(" or ")}`;
    if (trigger.item && trigger.item !== (item && originalOf(item))) return `it is for ${trigger.item}`;
    if (trigger.on && trigger.on !== (on && originalOf(on))) return `it is for use on ${trigger.on}`;
    if (trigger.exit && trigger.exit !== exit) return `it is for the exit ${trigger.exit}`;
    if (trigger.domain && trigger.domain !== domain) return `it is for a ${trigger.domain} contest`;
    if (trigger.signal && trigger.signal !== signal) return `it is for the signal ${trigger.signal}`;
    if (once && this.doneList(once, run)?.includes(this.onceKey(run))) return "it has already happened once";
    const unmet = this.unmet(needs, run);
    if (unmet) return unmet;
    if (chance !== undefined && this.stage.random() * 100 >= chance) return `its ${chance}% chance did not come up`;
    return undefined;
  }

  private unmet(needs: Expression | undefined, run: Run): string | undefined {
    if (!needs) return undefined;
    const facts = this.facts(run);
    return evaluate(needs, facts) ? undefined : `its needs were not met (${explain(needs, facts)})`;
  }

  private isOff({ key }: Run): boolean {
    return (this.stage.draft.trouble(key)?.count ?? 0) >= FAILURE_LIMIT;
  }

  /** Copies of an item each have their own first time. */
  private onceKey({ key, owner }: Run): string {
    return owner.includes("@") ? `${key} ${owner}` : key;
  }

  private doneList(once: "actor" | "ever", { actor, region }: Run): string[] | undefined {
    const whose = once === "ever" ? region : actor?.id;
    return whose === undefined ? undefined : this.stage.draft.memory(whose).done;
  }

  private markOnce({ once }: Trigger, run: Run): void {
    const done = once && this.doneList(once, run);
    if (done) this.stage.draft.remember(once === "ever" ? run.region : run.actor!.id, { done: [...done, this.onceKey(run)] });
  }

  // Running

  /** Runs one script. If it fails, everything it set off is undone with it. */
  private attempt(run: Run, act: () => void): boolean {
    const isFirst = this.depth === 0;
    if (isFirst) {
      this.steps = 0;
      this.chain = [];
    }
    const undo = isFirst ? this.stage.mark() : undefined;
    this.depth += 1;
    this.chain.push(nameOf(run));
    try {
      if (this.depth > DEPTH_LIMIT) throw new ScriptError(`it set off ${DEPTH_LIMIT} others, one after another, so it may never end. ${this.describeChain()}`);
      act();
      this.note(run, "ran");
      return true;
    } catch (error) {
      if (!undo || !(error instanceof ScriptError)) throw error;
      undo();
      this.fail(run, error.message);
      return false;
    } finally {
      this.depth -= 1;
    }
  }

  private fail(run: Run, reason: string): void {
    const count = (this.stage.draft.trouble(run.key)?.count ?? 0) + 1;
    const message = `${nameOf(run)} failed: ${reason} Everything it did was undone.`;
    this.stage.draft.set(troubleKey(run.key), { kind: "trouble", region: run.region, count, message });
    this.stage.note(run.region, message);
    const isOff = count >= FAILURE_LIMIT ? ` It has failed ${count} times, so it is switched off until you publish ${run.region} again.` : "";
    this.stage.tellAuthors(run.region, message + isOff);
  }

  private runTimer(trigger: Trigger): void {
    const happening: Happening = { event: trigger.event, owners: [] };
    const run: Run = { ...trigger };
    const obstacle = this.obstacle(trigger, run, happening);
    if (obstacle) return this.note(run, `did not run: ${obstacle}`);
    this.attempt(run, () => {
      this.markOnce(trigger, run);
      this.perform(trigger.body, run);
    });
  }

  /** Carries on after a delay. Someone who has left is no longer the actor. */
  private resume(code: string, waiting: Waiting): void {
    const { draft } = this.stage;
    draft.remove(waitingKey(code));
    const { key, owner, region, line, words } = waiting;
    const run: Run = { key, owner, region, line, words };
    if (this.isOff(run)) return;
    if (waiting.isAutomatic) return this.stage.automatically(() => this.carryOn(waiting, run));
    this.carryOn(waiting, run);
  }

  private carryOn(waiting: Waiting, run: Run): void {
    const { draft, where } = this.stage;
    const { owner, region, line, script } = waiting;
    const user = waiting.actor === undefined ? undefined : draft.character(waiting.actor)?.user;
    const actor = user === undefined ? undefined : where.player(user);
    const place = this.placeOf(run);
    if (actor && actor.id === waiting.actor && (place === undefined ? where.usersIn(region) : where.usersAt(place)).includes(actor.user)) run.actor = actor;
    this.attempt(run, () => {
      if (!this.exists(owner)) return;
      const result = readKdl(script);
      if ("problems" in result) throw new ScriptError("the part after its delay could not be read.");
      const root = { name: "after", args: [], props: new Map(), children: result.nodes, line, start: 0, end: 0 };
      // It was checked when it was published, so only changes since can be wrong.
      const body = readActions(result.nodes, new Fields(root, "", []), { region, owner, ownerKind: "character", hasActor: true, canStop: false, refer: () => {} });
      this.perform(body, run);
    });
  }

  /** Returns true if the script stops the action it came before. */
  private perform(actions: Action[], run: Run): boolean {
    for (const action of actions) {
      this.steps += 1;
      if (this.steps > STEP_LIMIT) {
        throw new ScriptError(`it was still going after ${STEP_LIMIT} steps, so it may never end. ${this.describeChain()}`);
      }
      if (this.do(action, run)) return true;
    }
    return false;
  }

  private rollFor({ skill: name, difficulty, ...outcomes }: Extract<Action, { type: "roll" }>, run: Run): boolean {
    const { sheets, content, random, tell } = this.stage;
    if (!run.actor) return false;
    const skill = findSkill(content(), run.region, name);
    if (!skill) throw new ScriptError(`the skill ${name} no longer exists.`);
    const { result, teaches } = roll(sheets.ability(run.actor.id, skill), difficulty, random());
    this.note(run, `rolled ${name} against ${difficulty}: ${result}`);
    if (teaches) tell([run.actor.user], "notice", plain(`Your ${skill.name} improves to ${sheets.learn(run.actor.id, skill)}.`));
    return this.perform(outcomes[result], run);
  }

  private describeChain(): string {
    const names = [...new Set(this.chain)];
    return `It ran ${names.slice(0, 4).join(", then ")}${names.length > 4 ? " and others" : ""}.`;
  }

  private do(action: Action, run: Run): boolean {
    const { stage } = this;
    switch (action.type) {
      case "say": {
        const words = this.fill(action.text, run);
        this.showHere(run, "speech", [{ text: `${this.ownerName(run)} says, “` }, ...words, { text: "”" }], action.text);
        const place = this.placeOf(run);
        if (place !== undefined) stage.notice({ event: "hear", by: run.owner, place, words: words.map(({ text }) => text).join("") });
        break;
      }
      case "emote": this.showHere(run, "action", [{ text: `${this.ownerName(run)} ` }, ...this.fill(action.text, run)], action.text); break;
      case "describe":
        if (!action.toActor) this.showHere(run, "text", this.fill(action.text, run), action.text);
        else if (run.actor) stage.tell([run.actor.user], "text", this.fill(action.text, run));
        break;
      case "stop":
        if (run.actor) stage.tell([run.actor.user], "text", this.fill(action.text, run));
        return true;
      case "if": return this.perform(evaluate(action.test, this.facts(run)) ? action.then : action.otherwise, run);
      case "roll": return this.rollFor(action, run);
      case "harm": {
        const id = action.who === "self" ? run.owner : run.actor?.id;
        if (id !== undefined) stage.sheets.hurt(id, action.pool, action.by);
        break;
      }
      case "conflict":
        if (run.actor) stage.contest(run.owner, run.actor, action.domain);
        break;
      case "each visitor":
        for (const actor of this.visitors(run)) {
          const { item: _, ...rest } = run;
          this.perform(action.body, { ...rest, actor });
        }
        break;
      case "move": this.move(action.what, action.to, run); break;
      case "create": this.create(action.item, action.in, run); break;
      case "remove": this.remove(action.item, run); break;
      case "set": this.remember(action.scope, action.name, typeof action.value === "string" ? fillBlanks(action.value, this.facts(run)) : action.value, run); break;
      case "add": {
        const before = this.recall(action.scope, action.name, run);
        this.remember(action.scope, action.name, (typeof before === "number" ? before : 0) + action.by, run);
        break;
      }
      case "reveal": this.reveal(action.exit, action.toActor ? run.actor?.id : run.region); break;
      case "signal": this.signal(action.name, run); break;
      case "after": this.wait(action.delay, action.script, run); break;
      case "scene": {
        const scene = stage.content().scenes.get(action.scene);
        if (!scene) throw new ScriptError(`the scene ${action.scene} no longer exists.`);
        if (run.actor) {
          const next = this.sceneRun(scene, run.actor);
          this.attempt(next, () => this.enact(scene, next));
        }
      }
    }
    return false;
  }

  // Doing

  private move(what: string, to: string, run: Run): void {
    const { stage } = this;
    const { locations, residents } = stage.content();
    if (!locations.has(to)) throw new ScriptError(`the location ${to} no longer exists.`);
    if (what === "actor") {
      if (run.actor && stage.where.placeOf(run.actor.user) !== to) stage.travel(run.actor.user, to);
      return;
    }
    const resident = residents.get(what === "self" ? run.owner : what);
    if (resident) return this.moveResident(resident, to);
    const item = what === "self" ? run.owner : this.findItem(what, run)?.id;
    if (item) stage.draft.set(itemKey(item), { kind: "item", at: to });
  }

  private moveResident(resident: Resident, to: string): void {
    const { where, draft } = this.stage;
    const from = where.whereResident(resident);
    if (from === to) return;
    const exit = this.stage.content().locations.get(from)?.exits.find((known) => known.to === to && !known.hidden);
    const leaves = exit ? `leaves by the ${exit.name} exit` : "leaves";
    this.stage.tell(where.usersAt(from), "action", plain(`${resident.name} ${leaves}.`));
    draft.set(residentKey(resident.id), { kind: "resident", at: to });
    this.stage.tell(where.usersAt(to), "action", plain(`${resident.name} arrives.`));
    this.stage.notice({ event: "leave", by: resident.id, place: from });
    this.stage.notice({ event: "enter", by: resident.id, place: to });
  }

  private create(item: string, holder: string, run: Run): void {
    const { draft } = this.stage;
    if (!this.stage.content().items.has(item)) throw new ScriptError(`the item ${item} no longer exists.`);
    const at = holder === "actor" ? run.actor?.id : holder === "self" ? run.owner : holder === "here" ? this.placeOf(run) : holder;
    if (at === undefined) return;
    if (draft.withPrefix(`copy/${run.region}:`).length >= MAX_COPIES) throw new ScriptError(`${run.region} already has ${MAX_COPIES} created items, which is the most allowed.`);
    const id = `${item}@${draft.newCode()}`;
    draft.set(copyKey(id), { kind: "copy", of: item });
    draft.set(itemKey(id), { kind: "item", at });
  }

  private remove(wanted: string, run: Run): void {
    const id = wanted === "self" ? run.owner : this.findItem(wanted, run)?.id;
    if (id !== undefined) this.stage.draft.destroyItem(id);
  }

  /** The nearest one: the item this is about, then the actor's, the owner's, one here, and any other. */
  private findItem(wanted: string, run: Run): Item | undefined {
    const { where } = this.stage;
    const all = where.items().filter(({ id }) => originalOf(id) === wanted && where.locationOf(id) !== undefined);
    const heldBy = (holder: string | undefined): Item | undefined =>
      holder === undefined ? undefined : where.itemsAt(holder).find(({ id }) => originalOf(id) === wanted);
    return all.find(({ id }) => id === run.item) ?? heldBy(run.actor?.id) ?? heldBy(run.owner) ?? heldBy(this.placeOf(run)) ?? all[0];
  }

  private reveal(exit: string, whose: string | undefined): void {
    if (whose === undefined) return;
    const { revealed } = this.stage.draft.memory(whose);
    if (!revealed.includes(exit)) this.stage.draft.remember(whose, { revealed: [...revealed, exit] });
  }

  private signal(signal: string, { region, actor, words }: Run): void {
    const owners = [...this.stage.content().triggers].flatMap(([owner, triggers]) =>
      triggers.some((trigger) => trigger.region === region && trigger.signal === signal) ? [owner] : []);
    const happening: Happening = { event: "signal", owners, signal };
    if (actor) happening.actor = actor;
    if (words !== undefined) happening.words = words;
    this.run("when", happening);
  }

  private wait(delay: number, script: string, { key, owner, region, line, actor, words }: Run): void {
    const { draft, now } = this.stage;
    if (draft.waiting(region).length >= MAX_WAITING) throw new ScriptError(`${region} already has ${MAX_WAITING} delays running, which is the most allowed.`);
    const waiting: Waiting = { kind: "waiting", at: now + delay, key, owner, region, line, script };
    if (actor) waiting.actor = actor.id;
    if (words !== undefined) waiting.words = words;
    if (this.stage.isAutomatic()) waiting.isAutomatic = true;
    draft.set(waitingKey(draft.newCode()), waiting);
  }

  // Remembering

  private whoseMemory(scope: Scope, { owner, region, actor }: Run): string | undefined {
    return scope === "self" ? owner : scope === "region" ? region : actor?.id;
  }

  private recall(scope: Scope, name: string, run: Run): Value {
    const whose = this.whoseMemory(scope, run);
    const values = whose === undefined ? {} : this.stage.draft.memory(whose).values;
    return Object.hasOwn(values, name) ? values[name]! : null;
  }

  private remember(scope: Scope, name: string, value: Value, run: Run): void {
    const whose = this.whoseMemory(scope, run);
    if (whose === undefined) return;
    const values = new Map(Object.entries(this.stage.draft.memory(whose).values));
    if (value === null) values.delete(name);
    else values.set(name, typeof value === "string" ? value.slice(0, MAX_MEMORY_LENGTH) : value);
    if (values.size > MAX_MEMORIES) throw new ScriptError(`${whose} already remembers ${MAX_MEMORIES} things, which is the most allowed.`);
    this.stage.draft.remember(whose, { values: Object.fromEntries(values) });
  }

  // Finding out

  private facts(run: Run): Facts {
    const { where, now } = this.stage;
    const full = (id: string): string => (id.includes(":") ? id : `${run.region}:${id}`);
    return {
      read: (path) => {
        switch (path) {
          case "actor.name": return run.actor?.name ?? null;
          case "self.name": return this.ownerName(run);
          case "region.name": return this.stage.content().regions.get(run.region)?.name ?? null;
          case "time.hour": return hourOf(now);
          case "time.part": return partOfDay(now);
          case "words": return run.words ?? null;
        }
        const found = readSheetPath(path);
        if (found) {
          const { sheets, content } = this.stage;
          const id = found.scope === "self" ? run.owner : run.actor?.id;
          if (id === undefined || (found.scope === "self" && !content().residents.has(id))) return null;
          if (isPool(found.name)) return sheets.left(id, found.name);
          return isStat(found.name) ? sheets.statsOf(id)[found.name] : sheets.levelOf(id, found.name);
        }
        const [scope, , name = ""] = path.split(".");
        return this.recall(scope as Scope, name, run);
      },
      has: (scope, id) => {
        const holder = scope === "actor" ? run.actor?.id : run.owner;
        return holder !== undefined && where.itemsAt(holder).some((item) => originalOf(item.id) === full(id));
      },
      isHere: (id) => {
        const place = this.placeOf(run);
        return place !== undefined && where.locationOf(full(id)) === place;
      },
    };
  }

  /** Where the owner is. A region is not in any one place. */
  private placeOf({ owner, region }: Run): string | undefined {
    return owner === region ? undefined : this.stage.where.locationOf(owner);
  }

  /** A region's own triggers reach everyone in it. Whoever repeats a player's words reaches only those who would hear that player. */
  private showHere(run: Run, kind: MessageKind, parts: Message["parts"], written: string): void {
    const { where } = this.stage;
    const place = this.placeOf(run);
    const users = run.owner === run.region ? where.usersIn(run.region) : place === undefined ? [] : where.usersAt(place);
    const speaker = run.words !== undefined && /\{[^{}]*\bwords\b[^{}]*\}/.test(written) ? run.actor?.user : undefined;
    if (speaker === undefined) this.stage.tell(users, kind, parts);
    else this.stage.tell(users.filter((user) => !where.hides(user, speaker, true)), kind, parts, speaker);
  }

  private visitors(run: Run): Player[] {
    const { where } = this.stage;
    const place = this.placeOf(run);
    if (run.owner !== run.region) return place === undefined ? [] : where.playersAt(place);
    return where.usersIn(run.region).flatMap((user) => where.player(user) ?? []);
  }

  private exists(owner: string): boolean {
    return this.stage.content().regions.has(owner) || this.stage.where.locationOf(owner) !== undefined;
  }

  private ownerName({ owner }: Run): string {
    const { residents, items, locations, regions } = this.stage.content();
    const id = originalOf(owner);
    return (residents.get(id) ?? items.get(id) ?? locations.get(id) ?? regions.get(id))?.name ?? "Something";
  }

  /** Fills blanks after reading the markup, so what players write is never markup. */
  private fill(text: string, run: Run): Message["parts"] {
    const facts = this.facts(run);
    return readMarkup(text, run.region).map((part) => ({ ...part, text: fillBlanks(part.text, facts) }));
  }

  private note(run: Run, text: string): void {
    this.stage.note(run.region, `${nameOf(run)} ${text}`);
  }
}

/** Names a script for its author, such as: old-marta when hear 1 (line 40) */
function nameOf({ key, line }: Run): string {
  return `${key.slice(key.indexOf(":") + 1)} (line ${line})`;
}

