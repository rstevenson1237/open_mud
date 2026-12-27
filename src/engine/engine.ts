// The game. It takes a command and returns changes and messages. It never
// touches the screen, the network or the disk, so every host can run it.
import { build, Builder } from "./builder.ts";
import type { ClientAction, EditorSave } from "./builder.ts";
import { hourOf, nextStartOf, partOfDay, readDuration, WORLD_HOUR, worldTime } from "./clock.ts";
import { isForAdmin, NotFoundError, parseCommand, PlayerError, VERBS, writeCommand } from "./command.ts";
import type { Command, Verb } from "./command.ts";
import { findSkill, isLanding, skillsOf, VOID } from "./content.ts";
import type { Art, Content, Exit, Item, Location, Region, Resident } from "./content.ts";
import { clausesOf, isQuestion, readAnswer, readClause } from "./english.ts";
import type { Mentions, Question, Reading, Sight } from "./english.ts";
import { plain, readMarkup } from "./markup.ts";
import type { Part } from "./markup.ts";
import { checkCharacterName, cleanSpeech, findNamed, fold, matchNamed, says } from "./names.ts";
import type { Named } from "./names.ts";
import { SLUG } from "./fields.ts";
import { endBeat, nextBeat, requestBeat } from "./beats.ts";
import { Crossings } from "./crossings.ts";
import { Contests } from "./contests.ts";
import { Efforts } from "./efforts.ts";
import { FAILURE_LIMIT, Reactions } from "./reactions.ts";
import { Routines } from "./routines.ts";
import { AVERAGE_STAT, isStat, LEAST_STAT, MOST_STAT_AT_START, POOLS, STATS, UNTRAINED } from "./rules.ts";
import type { Domain } from "./rules.ts";
import { EVIDENCE_LINES, EVIDENCE_MS, Safety } from "./safety.ts";
import type { Heard } from "./safety.ts";
import { Sheets, shortName } from "./sheets.ts";
import type { Happening, Stage } from "./stage.ts";
import { Shelf } from "./shelf.ts";
import type { Shipped } from "./shelf.ts";
import { applyChanges, characterKey, challengeKey, CLOCK_KEY, DICE_KEY, Draft, harmKey, itemKey, packKey, queuedKey, troubleKey, userKey, visitedKey } from "./state.ts";
import type { Change, Character, Clock, Effort, Hidden, Records, User } from "./state.ts";
import { timersIn } from "./timers.ts";
import { regionOf, Whereabouts } from "./whereabouts.ts";

const MAX_CHARACTERS = 10;
/** How much `trace` can look back on in each region. */
const TRACE_LINES = 40;

export type MessageKind = "title" | "text" | "art" | "speech" | "action" | "notice" | "code" | "error";

export interface Message {
  to: string;
  kind: MessageKind;
  parts: Part[];
  /** What a screen reader says in place of art. */
  alt?: string;
  /** The user whose doing this is. It is for reports, and no player sees it. */
  by?: string;
}

export interface Outcome {
  /** Real time. */
  at: string;
  changes: Change[];
  messages: Message[];
  /** Something for the user's own screen to do. */
  action?: ClientAction;
  /** The content from now on, when it has changed. */
  content?: Content;
  /** What triggers did, for `trace`. */
  notes: Note[];
  /** Where the conversation with the player's own words has got to. */
  dialogue?: { user: string } & Dialogue;
}

/** What a player's next line may refer back to. It is not saved. */
interface Dialogue {
  mentions: Mentions;
  /** Asked, and not yet answered. The rest of the line waits with it. */
  asked?: { question: Question; later: Reading[]; clauses: string[] };
}

interface Note {
  region: string;
  text: string;
}

export interface EngineOptions {
  shipped: Shipped;
  /** This user is the administrator. The solo player is one. */
  root?: string;
  /** Decides what happens by chance. Tests can replace it. */
  random?: () => number;
}

/** What the prompt can offer to complete. */
export interface Surroundings {
  place: string;
  character: string | null;
  verbs: string[];
  names: string[];
}

export class Engine {
  private readonly options: EngineOptions;
  private readonly records: Records;
  private readonly present = new Set<string>();
  /** Recent notes for each region. They are not saved. */
  private readonly traces = new Map<string, string[]>();
  private readonly dialogues = new Map<string, Dialogue>();
  /** What each user has seen of other players lately, in case they report it. It is not saved. */
  private readonly heard = new Map<string, Heard[]>();
  private liveContent: Content;

  constructor(options: EngineOptions, records: Records) {
    this.options = options;
    this.records = records;
    this.liveContent = new Shelf(new Draft(records), options.shipped).load().content;
  }

  get content(): Content {
    return this.liveContent;
  }

  /** Works out what a command does. Nothing changes until `commit`. */
  run(user: string, line: string, now: string): Outcome {
    const dialogue: Dialogue = { ...(this.dialogues.get(user) ?? { mentions: {} }) };
    const outcome = this.attempt(user, now, (turn) => turn.hear(line, dialogue), line);
    return { ...outcome, dialogue: { user, ...dialogue } };
  }

  importFile(user: string, name: string, text: string, now: string): Outcome {
    return this.attempt(user, now, (turn) => turn.builder().import(name, text));
  }

  saveEdit(user: string, edit: EditorSave, now: string): Outcome {
    return this.attempt(user, now, (turn) => turn.builder().saveEdit(edit));
  }

  connect(user: string, now: string): Outcome {
    this.present.add(user);
    return this.attempt(user, now, (turn) => turn.arrive());
  }

  disconnect(user: string, now: string): Outcome {
    const outcome = this.attempt(user, now, (turn) => turn.fadeAway());
    this.present.delete(user);
    this.dialogues.delete(user);
    return outcome;
  }

  /** Does whatever is due by now in the regions that somebody is in. */
  passTime(now: string): Outcome {
    return this.attempt("", now, (turn) => turn.passTime());
  }

  /** Milliseconds until something is due, or undefined if nothing is. */
  untilNextDue(now: string): number | undefined {
    const draft = new Draft(this.records);
    if (draft.clock()?.stoppedAt !== undefined) return undefined;
    const time = worldTime(draft.clock(), now);
    const present = this.playing(draft, now);
    const where = new Whereabouts(() => this.liveContent, draft, present);
    const awake = new Set([...present].map((user) => regionOf(where.placeOf(user))));
    const due = [...awake].flatMap((region) => [timersIn(region, this.liveContent, draft, time)[0]?.at ?? [], nextBeat(region, this.liveContent, draft) ?? []].flat());
    return due.length ? Math.max(0, Math.min(...due) - time) : undefined;
  }

  commit(outcome: Outcome): void {
    applyChanges(this.records, outcome.changes);
    if (outcome.content) this.liveContent = outcome.content;
    if (outcome.dialogue) this.dialogues.set(outcome.dialogue.user, outcome.dialogue);
    for (const { region, text } of outcome.notes) {
      this.traces.set(region, [...(this.traces.get(region) ?? []), text].slice(-TRACE_LINES));
    }
    for (const { to, by, parts } of outcome.messages) {
      if (by === undefined) continue;
      const recent = (this.heard.get(to) ?? []).filter(({ at }) => Date.parse(outcome.at) - Date.parse(at) < EVIDENCE_MS);
      this.heard.set(to, [...recent, { at: outcome.at, text: parts.map(({ text }) => text).join("") }].slice(-EVIDENCE_LINES));
    }
  }

  surroundings(user: string, now: string): Surroundings {
    return this.turn(user, now).surroundings();
  }

  /** Everyone connected, apart from those who are suspended. */
  private playing(draft: Draft, now: string): Set<string> {
    return new Set([...this.present].filter((user) => !draft.penalty("suspended", user, now)));
  }

  private turn(user: string, now: string): Turn {
    const draft = new Draft(this.records);
    return new Turn({
      options: this.options, content: this.liveContent, draft, connected: this.present, present: this.playing(draft, now),
      traces: this.traces, heard: this.heard.get(user) ?? [], user, now,
    });
  }

  private attempt(user: string, now: string, act: (turn: Turn) => void, line?: string): Outcome {
    const turn = this.turn(user, now);
    try {
      turn.checkWelcome(line);
      act(turn);
      return turn.outcome();
    } catch (error) {
      if (!(error instanceof PlayerError)) throw error;
      return { at: now, changes: [], notes: [], messages: [{ to: user, kind: "error", parts: plain(error.message) }] };
    }
  }
}

interface TurnOptions {
  options: EngineOptions;
  content: Content;
  draft: Draft;
  /** Everyone with a connection, including those who are suspended. */
  connected: ReadonlySet<string>;
  present: ReadonlySet<string>;
  traces: ReadonlyMap<string, string[]>;
  heard: Heard[];
  user: string;
  now: string;
}

/** One user's command, from start to finish. */
class Turn {
  private readonly messages: Message[] = [];
  private readonly options: EngineOptions;
  private readonly draft: Draft;
  private readonly shelf: Shelf;
  private readonly present: ReadonlySet<string>;
  private readonly connected: ReadonlySet<string>;
  private readonly heard: Heard[];
  private readonly traces: ReadonlyMap<string, string[]>;
  private readonly where: Whereabouts;
  private readonly reactions: Reactions;
  private readonly stage: Stage;
  private readonly sheets: Sheets;
  private readonly contests: Contests;
  private readonly crossings: Crossings;
  private readonly efforts: Efforts;
  private readonly routines: Routines;
  private readonly notes: Note[] = [];
  private isAutomatic = false;
  /** Changes only while a trigger moves somebody else. */
  private user: string;
  private readonly now: string;
  private content: Content;
  private isContentNew = false;
  private action: ClientAction | undefined;

  private readonly actions: Partial<Record<Verb, (command: Command) => void>> = {
    look: ({ args, number }) => (args[0] === undefined ? this.lookAgain() : this.lookAt(args[0], number)),
    go: ({ args }) => this.go(args[0] ?? ""),
    take: ({ args, number }) => this.take(args[0] ?? "", number),
    drop: ({ args, number }) => this.drop(args[0] ?? "", number),
    inventory: () => this.listCarried(),
    say: ({ args }) => this.speak("speech", args[0] ?? ""),
    emote: ({ args }) => this.speak("action", args[0] ?? ""),
    who: () => this.listPresent(),
    give: ({ args, text }) => this.give(args[0] ?? "", text ?? ""),
    use: ({ args, text }) => this.use(args[0] ?? "", text),
    talk: ({ args }) => this.talk(args[0] ?? ""),
    ask: ({ args, text }) => this.ask(args[0] ?? "", text ?? ""),
    choose: ({ args }) => this.choose(args[0] ?? ""),
    attack: ({ args, text }) => this.contest("physical", args[0], text),
    argue: ({ args, text }) => this.contest("social", args[0], text),
    outwit: ({ args, text }) => this.contest("mental", args[0], text),
    defend: () => this.defend(),
    concede: () => this.concede(),
    accept: () => this.accept(),
    search: () => this.queueEffort({ type: "search" }, "You start to search."),
    recipes: () => this.listRecipes(),
    craft: ({ args, fields }) => this.craft(args[0] ?? "", fields),
    stats: ({ values }) => this.showStats(values),
    map: () => this.showMap(),
    routine: ({ args, fields }) => this.routine(args[0], args[1], fields),
    dice: ({ args }) => this.fixDice(args[0] ?? ""),
    time: ({ args }) => this.time(args[0]),
    wait: ({ args }) => this.wait(args[0] ?? ""),
    trace: ({ args }) => this.trace(args[0]),
    mute: ({ args }) => this.safety().mute(args[0]),
    unmute: ({ args }) => this.safety().unhide("muted", args[0] ?? ""),
    block: ({ args }) => this.safety().block(args[0] ?? ""),
    unblock: ({ args }) => this.safety().unhide("blocked", args[0] ?? ""),
    report: ({ args, text }) => this.safety().report(args[0], text),
    appeal: ({ args }) => this.safety().appeal(args[0] ?? ""),
    reports: ({ args }) => this.safety().reports(args[0]),
    resolve: ({ args, text }) => this.safety().resolve(args[0] ?? "", text),
    warn: ({ args, text }) => this.safety().warn(args[0] ?? "", text ?? ""),
    silence: ({ args, text }) => this.safety().punish("silenced", args[0] ?? "", args[1], text ?? ""),
    suspend: ({ args, text }) => this.safety().punish("suspended", args[0] ?? "", args[1], text ?? ""),
    reinstate: ({ args }) => this.safety().reinstate(args[0] ?? ""),
    log: () => this.safety().showLog(),
    void: () => this.returnToVoid(),
    home: () => this.goHome(),
    characters: () => this.listCharacters(),
    play: ({ args }) => this.play(args[0] ?? ""),
    import: () => { this.action = { type: "choose file" }; },
    help: () => this.showHelp(),
  };

  constructor({ options, content, draft, connected, present, traces, heard, user, now }: TurnOptions) {
    this.options = options;
    this.content = content;
    this.draft = draft;
    this.shelf = new Shelf(draft, options.shipped);
    this.present = present;
    this.connected = connected;
    this.heard = heard;
    this.traces = traces;
    this.user = user;
    this.now = now;
    this.where = new Whereabouts(() => this.content, draft, present, options.root);
    const worldNow = (): number => worldTime(draft.clock(), now);
    this.sheets = new Sheets(() => this.content, draft, worldNow);
    this.stage = {
      content: () => this.content,
      draft,
      where: this.where,
      get now() { return worldNow(); },
      sheets: this.sheets,
      random: () => {
        const fixed = draft.dice()?.fixed;
        return fixed === undefined ? (options.random ?? Math.random)() : (fixed - 1) / 100;
      },
      tell: (users, kind, parts, by) => { for (const to of users) this.messages.push({ to, kind, parts, ...(by !== undefined && { by }) }); },
      mark: () => {
        const undo = draft.mark();
        const { length } = this.messages;
        return () => {
          undo();
          this.messages.length = length;
        };
      },
      travel: (traveller, to, departure = "is gone") => this.as(traveller, () => this.travel(to, departure)),
      isAutomatic: () => this.isAutomatic,
      automatically: (act) => this.automatically(act),
      notice: (notice) => this.routines.notice(notice),
      react: (timing, happening) => this.reactions.run(timing, happening),
      contest: (resident, player, domain) => {
        const isReady = !draft.engaged(resident) && !draft.engaged(player.id) && this.sheets.left(resident, POOLS[domain]) > 0;
        if (isReady) this.contests.engage(resident, player.id, domain);
      },
      note: (region, text) => { this.notes.push({ region, text }); },
      tellAuthors: (region, text) => {
        for (const to of present) if (this.isAuthor(to, region)) this.messages.push({ to, kind: "notice", parts: plain(text) });
      },
    };
    this.reactions = new Reactions(this.stage);
    this.contests = new Contests(this.stage);
    this.crossings = new Crossings(this.stage);
    this.efforts = new Efforts(this.stage, this.reactions);
    this.routines = new Routines(this.stage);
  }

  /** Refuses somebody who is suspended, unless they are appealing. */
  checkWelcome(line = ""): void {
    const suspension = this.safety().suspension();
    if (suspension !== undefined && !/^\s*appeal\b/i.test(line)) throw new PlayerError(suspension);
  }

  /** Carries out what a player typed: an answer, a strict command, or plain English. */
  hear(line: string, dialogue: Dialogue): void {
    const { asked } = dialogue;
    delete dialogue.asked;
    const answer = asked && this.answerTo(asked.question, line);
    if (answer === "no") return this.tell("text", plain("All right."));
    if (asked && answer) return this.follow([answer, ...asked.later], asked.clauses, dialogue);

    let command: Command | undefined;
    const undo = this.stage.mark();
    try {
      command = parseCommand(line);
      this.mention(command, dialogue);
      return this.obey(command);
    } catch (error) {
      if (!(error instanceof PlayerError) || isCode(line)) throw error;
      undo();
      const english = this.readEnglish(line, dialogue, command, error);
      this.follow(english.readings, english.clauses, dialogue);
    }
  }

  private answerTo(question: Question, line: string): Command | "no" | undefined {
    return question.options.find(({ command }) => writeCommand(command) === line.trim())?.command ?? readAnswer(question, line);
  }

  /** Reads a line that the strict command line refused. If the words were a command all the same, its own complaint stands. */
  private readEnglish(line: string, { mentions }: Dialogue, strict: Command | undefined, refusal: PlayerError): { readings: Reading[]; clauses: string[] } {
    try {
      const sight = this.sight();
      const [first = "", ...clauses] = clausesOf(line, sight);
      const readings = readClause(first, sight, mentions, false);
      const isNews = !strict || refusal instanceof NotFoundError || readings.some((reading) => isQuestion(reading) || reading.verb !== strict.verb);
      if (isNews) return { readings, clauses };
    } catch (error) {
      if (!(error instanceof PlayerError) || !strict) throw error;
    }
    throw refusal;
  }

  /** Does each thing in turn, and stops to ask, or at the first that fails. */
  private follow(readings: Reading[], clauses: string[], dialogue: Dialogue): void {
    const [reading, ...later] = readings;
    if (!reading) {
      const [clause, ...rest] = clauses;
      if (clause !== undefined) this.tryStep(() => this.follow(readClause(clause, this.sight(), dialogue.mentions, true), rest, dialogue));
      return;
    }
    if (isQuestion(reading)) {
      dialogue.asked = { question: reading, later, clauses };
      return this.askWhich(reading);
    }
    const line = writeCommand(reading);
    this.tell("notice", [{ text: "(" }, { text: line, command: line }, { text: ")" }]);
    this.mention(reading, dialogue);
    if (this.tryStep(() => this.obey(reading))) this.follow(later, clauses, dialogue);
  }

  /** Undoes a step that the player got wrong, and says why. Earlier steps stand. */
  private tryStep(act: () => void): boolean {
    const undo = this.stage.mark();
    try {
      act();
      return true;
    } catch (error) {
      if (!(error instanceof PlayerError)) throw error;
      undo();
      this.tell("error", plain(error.message));
      return false;
    }
  }

  private askWhich({ options }: Question): void {
    const links = options.map(({ name, command }) => ({ text: name, command: writeCommand(command) }));
    if (links.length > 1) return this.tellList("Which do you mean", links);
    this.tell("notice", [{ text: "Do you mean " }, { ...links[0]!, text: links[0]!.command }, { text: "? Type yes or no." }]);
  }

  /** Remembers what a command names, for "it" and "them". */
  private mention({ verb, args, text }: Command, dialogue: Dialogue): void {
    const things = [...this.thingsHere(), ...this.othersHere()];
    const named = (wanted: string | undefined): Named[] => (wanted === undefined ? [] : matchNamed<Named>(wanted, things));
    const first = named(args[0]);
    const people = new Set([...this.residentsHere(), ...this.othersHere()].map(({ id }) => id));
    if (["look", "take", "drop", "give", "use"].includes(verb) && first.length === 1) dialogue.mentions = { ...dialogue.mentions, thing: first[0]!.id };
    const person = [...named(verb === "give" ? text : undefined), ...(["look", "talk", "ask", "attack", "argue", "outwit"].includes(verb) ? first : [])].filter(({ id }) => people.has(id));
    if (person.length === 1) dialogue.mentions = { ...dialogue.mentions, person: person[0]!.id };
  }

  /** What plain English may refer to: only what the player can perceive. */
  private sight(): Sight {
    const location = this.location();
    const self = this.character();
    const region = regionOf(this.place());
    const visited = self ? this.draft.visited(self.id) : [];
    const scene = self && this.content.scenes.get(this.draft.memory(self.id).facing?.scene ?? "");
    const here = this.itemsAt(this.place());
    return {
      place: location?.name ?? this.region(VOID).name,
      isVoid: !location,
      exits: (location ? this.visibleExits(location) : []).map(({ name, to }) => ({
        name, ...(visited.includes(to) && this.content.locations.has(to) && { leadsTo: this.content.locations.get(to)!.name }),
      })),
      regions: this.openRegions(),
      loose: here.filter(({ fixed }) => !fixed),
      fixed: here.filter(({ fixed }) => fixed),
      carried: this.carried(),
      people: [...this.residentsHere(), ...this.othersHere()],
      players: this.playersAround(),
      hidden: Object.values(this.hiddenPeople()).flat().map(({ user, name }) => ({ id: user, name })),
      skills: skillsOf(this.content, region),
      recipes: this.efforts.recipesFor(region),
      mine: this.myCharacters().map(([id, { name }]) => ({ id, name })),
      choices: scene ? (this.draft.memory(self.id).facing?.choices ?? []).flatMap((index) => scene.choices[index]?.label ?? []) : [],
      content: this.isAuthor(this.user, region) && region !== VOID ? this.builder().names() : [],
    };
  }

  obey(command: Command): void {
    if (command.verb === "create" && command.args[0] === "character" && !this.isBuildingCharacter(command)) return this.createCharacter(command.args[1] ?? "");
    if (isForAdmin(command.verb) && !this.isRoot()) throw new PlayerError("Only the administrator can do that.");
    const act = this.actions[command.verb];
    if (act) act(command);
    else if (!build(this.builder(), command)) throw new Error(`Nothing carries out "${command.verb}".`);
  }

  /** The same words make a player's character in the void, and one of the world's own elsewhere. */
  private isBuildingCharacter({ args, fields }: Command): boolean {
    if (fields.length) return true;
    const place = this.place();
    return place !== VOID && SLUG.test(args[1] ?? "") && this.isAuthor(this.user, regionOf(place));
  }

  outcome(): Outcome {
    const outcome: Outcome = { at: this.now, changes: this.draft.changes, messages: this.messages, notes: this.notes };
    if (this.action) outcome.action = this.action;
    if (this.isContentNew) outcome.content = this.content;
    return outcome;
  }

  builder(): Builder {
    const place = this.place();
    return new Builder({
      shelf: this.shelf,
      user: this.user,
      isRoot: this.isRoot(),
      region: regionOf(place),
      location: this.location()?.id,
      savedAt: this.now,
      tell: (text) => this.tell("notice", plain(text)),
      tellCode: (text) => this.tell("code", plain(text)),
      act: (action) => { this.action = action; },
      goLive: (region) => this.goLive(region),
    });
  }

  private safety(): Safety {
    return new Safety({
      stage: this.stage, contests: this.contests, user: this.user, root: this.options.root, now: this.now, heard: this.heard,
      isConnected: (user) => this.connected.has(user),
    });
  }

  private isRoot(): boolean {
    return this.user === this.options.root;
  }

  private isAuthor(user: string, region: string): boolean {
    return user === this.options.root || this.owns(region, user);
  }

  /** Runs some of the turn as somebody else. */
  private as(user: string, act: () => void): void {
    const before = this.user;
    this.user = user;
    try {
      act();
    } finally {
      this.user = before;
    }
  }

  private automatically(act: () => void): void {
    const before = this.isAutomatic;
    this.isAutomatic = true;
    try {
      act();
    } finally {
      this.isAutomatic = before;
    }
  }

  passTime(): void {
    for (const region of new Set([...this.present].map((user) => regionOf(this.place(user))))) this.catchUp(region);
  }

  private catchUp(region: string): void {
    this.reactions.catchUp(region);
    const next = nextBeat(region, this.content, this.draft);
    if (next !== undefined && next <= this.stage.now) this.beat(region);
  }

  /** Everything in a region that was waiting for the beat happens now. */
  private beat(region: string): void {
    const { draft } = this;
    for (const [id, side] of draft.engagedIn(region)) {
      const player = side.isChosen ? undefined : this.presentPlayer(id);
      const line = player && this.routines.moveFor(player, side.foe);
      if (player && line) this.answer(player.user, line);
    }
    for (const [id, { replies, effort }] of draft.queuedIn(region)) {
      draft.remove(queuedKey(id));
      const player = this.presentPlayer(id);
      if (!player || regionOf(this.place(player.user)) !== region) continue;
      for (const { line } of replies) this.answer(player.user, line);
      if (effort) this.attemptFor(player.user, () => this.efforts.carryOut(effort, player));
    }
    this.contests.resolve(region);
    endBeat(this.stage, region);
  }

  private presentPlayer(id: string): (Named & Character) | undefined {
    const user = this.draft.character(id)?.user;
    const player = user !== undefined && this.present.has(user) ? this.character(user) : undefined;
    return player?.id === id ? player : undefined;
  }

  /** Does what a saved routine says, as its player. */
  private answer(user: string, line: string): void {
    this.attemptFor(user, () => this.automatically(() => this.obey(parseCommand(line))));
  }

  private attemptFor(user: string, act: () => void): void {
    this.as(user, () => {
      try {
        act();
      } catch (error) {
        if (!(error instanceof PlayerError)) throw error;
        this.tell("error", plain(error.message));
      }
    });
  }

  arrive(): void {
    const isNew = !this.draft.user(this.user);
    if (isNew) this.draft.set(userKey(this.user), { kind: "user", ghostAt: VOID });
    this.catchUp(regionOf(this.place()));
    this.lookAround();
    if (isNew) {
      this.tell("notice", [
        { text: "You are a ghost: you can look and travel, but not touch or speak. To take part, type " },
        { text: 'create character "Your Name"', command: 'create character "' },
        { text: ". For everything else, type " },
        { text: "help", command: "help" },
        { text: "." },
      ]);
      if (!this.isRoot()) this.tell("notice", plain("If another player troubles you, you can mute, block or report them at any time, and they are not told."));
    }
    this.safety().greet();
    if (this.isRoot()) this.mentionNewerPacks();
    this.mentionTroubles();
    const self = this.character();
    if (self) this.tellOthers(this.place(), "action", `${self.name} appears.`);
  }

  private mentionNewerPacks(): void {
    for (const id of this.shelf.outdated()) {
      this.tell("notice", plain(`The site now ships a newer ${id} than the one you changed. Yours is still live. To see the new one, export yours, then type undo ${id} to=0.`));
    }
  }

  private mentionTroubles(): void {
    for (const [, record] of this.draft.withPrefix("trouble/")) {
      if (record.kind !== "trouble" || record.count < FAILURE_LIMIT || !this.isAuthor(this.user, record.region)) continue;
      this.tell("notice", plain(`A trigger in ${record.region} is switched off. Type trace ${record.region} to see why.`));
    }
  }

  fadeAway(): void {
    const self = this.character();
    if (self) this.tellOthers(this.place(), "action", `${self.name} fades from view.`);
  }

  surroundings(): Surroundings {
    if (this.safety().suspension() !== undefined) return { place: "suspension", character: this.character()?.name ?? null, verbs: ["appeal"], names: [] };
    const location = this.location();
    const verbs = (Object.keys(VERBS) as Verb[]).filter((verb) => this.isRoot() || !isForAdmin(verb));
    const exits = location ? this.visibleExits(location).map(({ name }) => name) : this.openRegions().map(({ id }) => id);
    const things = [...this.itemsAt(this.place()), ...this.carried()].map(({ name }) => name);
    return {
      place: location?.name ?? this.region(VOID).name,
      character: this.character()?.name ?? null,
      verbs,
      names: [...new Set([...exits, ...things, ...this.residentsHere().map(({ name }) => name), ...this.othersHere().map(({ name }) => name)])],
    };
  }

  // Looking

  private lookAround(): void {
    const place = this.place();
    const location = this.location();
    const shown = location ?? this.region(VOID);
    this.tell("title", plain(shown.name));
    this.showArt(shown.art);
    this.tell("text", readMarkup(shown.description, location?.region ?? VOID));

    if (location) {
      const exits = this.visibleExits(location).map(({ name }) => ({ text: name, command: `go ${name}` }));
      this.tellList("Exits", exits, "There is no obvious way out. Type void to leave.");
    } else {
      const regions = this.openRegions().map(({ id, name }) => ({ text: name, command: `go ${id}` }));
      this.tellList("Open regions", regions, "No regions are open.");
    }
    const loose = this.itemsAt(place).filter(({ fixed }) => !fixed);
    if (loose.length) this.tellList("You see", loose.map(lookLink));
    const others = [...this.residentsHere().map(lookLink), ...this.othersHere().map(lookLink)];
    if (others.length) this.tellList("Also here", others);
    const watching = this.usersAt(place).filter((user) => user !== this.user && !this.character(user) && !this.where.hides(this.user, user)).length;
    if (watching) this.tell("text", plain(watching === 1 ? "One ghost is watching." : `${watching} ghosts are watching.`));
  }

  private lookAgain(): void {
    this.perform({ event: "look", owners: [this.place()] }, () => this.lookAround());
  }

  private lookAt(wanted: string, nth?: number): void {
    const found = findNamed<Named & Partial<Pick<Item, "description" | "isPlain">>>(wanted, [...this.thingsHere(), ...this.othersHere().map(({ id, name }) => ({ id, name }))], nth);
    this.perform({ event: "look", owners: [found.id] }, () => {
      this.tell("title", plain(found.name));
      if (found.isPlain && found.description) this.tell("text", plain(found.description));
      else this.tell("text", found.description ? readMarkup(found.description, regionOf(found.id)) : plain("Another traveller."));
      const person = this.draft.character(found.id);
      if (person) this.offerSafety(person);
    });
  }

  private offerSafety({ user, name }: Character): void {
    const isMuted = this.hiddenPeople().muted.some((person) => person.user === user);
    const links = [isMuted ? "unmute" : "mute", "block", "report"].flatMap((verb, index) => [{ text: index ? ", " : "" }, { text: verb, command: `${verb} ${JSON.stringify(name)}` }]);
    this.tell("notice", [{ text: "If they trouble you, you can " }, ...links, { text: "." }]);
  }

  private showArt(art: Art | undefined): void {
    if (art) this.messages.push({ to: this.user, kind: "art", parts: plain(art.text), alt: art.alt });
  }

  // Moving

  private go(wanted: string): void {
    const location = this.location();
    if (!location) return this.enterRegion(wanted);
    const exit = location.exits.find(({ name }) => name === fold(wanted));
    if (!exit) throw new NotFoundError(`There is no exit called "${wanted}" here.`);
    const isMissing = exit.to !== VOID && !this.content.locations.has(exit.to);
    if (isMissing || !this.mayEnter(this.region(regionOf(exit.to)))) throw new PlayerError("That way is closed.");
    const to = this.landing(exit.to);
    const from = this.place();
    const actor = this.character();
    const through: Happening = { event: "use", owners: [`${location.id}.${exit.name}`], ...(actor && { actor }) };
    if (actor && this.reactions.run("before", through).stopped) return;
    if (this.leaving(to, exit.name, "before").stopped || this.place() !== from) return;
    this.travel(to, `leaves by the ${exit.name} exit`, exit.name);
    if (actor) this.reactions.run("when", through);
  }

  /** Another region is entered where it has an exit back, or at its entrance. */
  private landing(to: string): string {
    if (to === VOID || isLanding(this.content, to, regionOf(this.place()))) return to;
    return this.region(regionOf(to)).entrance ?? VOID;
  }

  private enterRegion(wanted: string): void {
    const unlisted = this.content.regions.get(wanted);
    const region = unlisted && unlisted.id !== VOID && this.mayEnter(unlisted) ? unlisted : findNamed(wanted, this.openRegions());
    this.travel(region.entrance ?? VOID, `sets out for ${region.name}`);
  }

  /** Each user's home is made the first time they go there. */
  private goHome(): void {
    const user = this.draft.user(this.user);
    if (!user?.home) {
      const id = `home-${this.draft.newCode()}`;
      this.shelf.add(id, this.user, this.options.shipped.homeTemplate.replaceAll("home-template", id));
      this.shelf.publish(id, this.user, this.now);
      this.updateUser({ home: id });
      this.goLive(id);
    }
    const home = this.region(this.draft.user(this.user)?.home ?? VOID);
    if (regionOf(this.place()) === home.id) throw new PlayerError("You are already home.");
    this.travel(home.entrance ?? VOID, "heads home");
    if (!user?.home) this.tell("notice", plain("This home is yours to build in. Try: dig north garden, then publish. Type help for more."));
  }

  private goLive(region: string): void {
    const before = this.content;
    this.content = this.shelf.load().content;
    this.isContentNew = true;
    this.shelf.retireItems(before, this.content);
    this.crossings.recover();
    // Its author may have mended what went wrong.
    for (const [trigger] of this.draft.troubles(region)) this.draft.remove(troubleKey(trigger));
    if (this.where.usersIn(region).length) this.catchUp(region);
    for (const user of this.present) {
      if (user !== this.user && regionOf(this.place(user)) === region) this.messages.push({ to: user, kind: "notice", parts: plain("The region around you has changed.") });
    }
  }

  private leaving(to: string, exit: string | undefined, timing: "before" | "when", from = this.place()): { stopped: boolean } {
    const actor = this.character();
    if (!actor) return { stopped: false };
    const region = regionOf(from);
    const owners = [...(regionOf(to) === region ? [] : [region]), ...this.reactorsAt(from)];
    return this.reactions.run(timing, { event: "leave", owners, actor, ...(exit !== undefined && { exit }) });
  }

  private entering(from: string, exit: string | undefined): void {
    const actor = this.character();
    if (!actor) return;
    const place = this.place();
    const region = regionOf(place);
    const owners = [...(regionOf(from) === region ? [] : [region]), ...this.reactorsAt(place)];
    this.reactions.run("when", { event: "enter", owners, actor, place, ...(exit !== undefined && { exit }) });
  }

  /** Nothing can stop this, so no region can trap a player. */
  private returnToVoid(): void {
    if (this.place() === VOID) throw new PlayerError("You are already in the void.");
    this.travel(VOID, "slips away into the void");
  }

  private travel(to: string, departure: string, exit?: string): void {
    const leaver = this.character();
    if (leaver) this.contests.concede(leaver);
    const from = this.place();
    // A region where nobody was may have been asleep.
    if (regionOf(to) !== regionOf(from)) this.catchUp(regionOf(to));
    const self = this.character();
    if (self) this.tellOthers(from, "action", `${self.name} ${departure}.`);
    if (self) {
      this.draft.remove(queuedKey(self.id));
      this.draft.remove(challengeKey(self.id));
      this.moveCharacter(self, to);
    } else this.updateUser({ ghostAt: to });
    if (self) this.tellOthers(to, "action", `${self.name} arrives.`);
    // Only an exit is a portal. Going through the void leaves belongings behind.
    const other = this.character();
    const isPortal = exit !== undefined && to !== VOID;
    const news = self && other && self.id !== other.id ? (isPortal ? this.crossings.carry(self, other) : this.crossings.leaveBehind(self)) : [];
    this.lookAround();
    for (const line of news) this.tell("notice", plain(line));
    this.leaving(to, exit, "when", from);
    const arrived = this.character();
    if (arrived) {
      this.stage.notice({ event: "leave", by: arrived.id, place: from });
      this.stage.notice({ event: "enter", by: arrived.id, place: to });
    }
    if (this.place() === to) this.entering(from, exit);
  }

  /** Crossing into another region rests this version and wakes the one that belongs there. */
  private moveCharacter(self: Named & Character, to: string): void {
    const region = regionOf(to);
    if (region === self.region) {
      this.saveCharacter(self.id, { ...self, at: to });
      return this.rememberPlace(self.id, to);
    }

    this.saveCharacter(self.id, { ...self, awake: false });
    const existing = this.draft.characters().find(([, other]) => other.self === self.self && other.region === region);
    const id = existing?.[0] ?? `${region}:${slugOf(self.id)}@${this.draft.newCode()}`;
    this.saveCharacter(id, { ...self, region, at: to, awake: true });
    this.updateUser({ character: id });
    this.rememberPlace(id, to);
    // Wounds are the traveller's own, wherever they go.
    const harm = this.draft.get(harmKey(self.id));
    if (harm) this.draft.set(harmKey(id), harm);
    else if (this.draft.get(harmKey(id))) this.draft.remove(harmKey(id));
  }

  private rememberPlace(character: string, place: string): void {
    const places = this.draft.visited(character);
    if (place !== VOID && !places.includes(place)) this.draft.set(visitedKey(character), { kind: "visited", places: [...places, place] });
  }

  // Items

  private take(wanted: string, nth?: number): void {
    const self = this.mustTakePart();
    const item = findNamed(wanted, this.itemsAt(this.place()), nth);
    if (item.fixed) throw new PlayerError(`The ${item.name} will not move.`);
    this.perform({ event: "take", owners: [item.id, this.place(), ...this.residentsHere().map(({ id }) => id)], item: item.id }, () => {
      this.draft.set(itemKey(item.id), { kind: "item", at: self.id });
      this.tell("action", plain(`You take the ${item.name}.`));
      this.tellOthers(this.place(), "action", `${self.name} takes the ${item.name}.`);
    });
  }

  private drop(wanted: string, nth?: number): void {
    const self = this.mustTakePart();
    const item = findNamed(wanted, this.carried(), nth);
    if (this.place() === VOID) throw new PlayerError("There is nowhere to put things down in the void.");
    this.perform({ event: "drop", owners: [item.id, this.place(), ...this.residentsHere().map(({ id }) => id)], item: item.id }, () => {
      this.draft.set(itemKey(item.id), { kind: "item", at: this.place() });
      this.tell("action", plain(`You drop the ${item.name}.`));
      this.tellOthers(this.place(), "action", `${self.name} drops the ${item.name}.`);
    });
  }

  /** The world's own characters keep a gift only if one of their triggers reacts to it. */
  private give(wanted: string, to: string): void {
    const self = this.mustTakePart();
    const item = findNamed(wanted, this.carried());
    const receiver = findNamed<Named>(to, [...this.residentsHere(), ...this.othersHere()]);
    const isResident = this.content.residents.has(receiver.id);
    let told: Message[] = [];
    const { ran } = this.perform({ event: "give", owners: [receiver.id, item.id], item: item.id }, () => {
      const { length } = this.messages;
      this.draft.set(itemKey(item.id), { kind: "item", at: receiver.id });
      this.tell("action", plain(`You give the ${item.name} to ${receiver.name}.`));
      this.tellOthers(this.place(), "action", `${self.name} gives the ${item.name} to ${receiver.name}.`);
      told = this.messages.slice(length);
    });
    if (told.length && !isResident) this.stage.notice({ event: "give", by: self.id, to: receiver.id, place: this.place() });
    if (!isResident || ran || !told.length) return;
    this.draft.set(itemKey(item.id), { kind: "item", at: self.id });
    for (const message of told) this.messages.splice(this.messages.indexOf(message), 1);
    this.tell("text", plain(`${receiver.name} does not want the ${item.name}.`));
  }

  private use(wanted: string, on: string | undefined): void {
    this.mustTakePart();
    const item = findNamed(wanted, [...this.carried(), ...this.itemsAt(this.place())]);
    const target = on === undefined ? undefined : findNamed<Named>(on, this.thingsHere());
    const happening = { event: "use" as const, owners: [item.id, ...(target ? [target.id] : [])], item: item.id, ...(target && { on: target.id }) };
    const { ran } = this.perform(happening, () => {});
    if (!ran) this.tell("text", plain("Nothing happens."));
  }

  private listCarried(): void {
    this.tellList("You are carrying", this.carried().map(lookLink), "You are carrying nothing.");
  }

  // Speaking

  private speak(kind: "speech" | "action", typed: string): void {
    const self = this.mustTakePart();
    this.safety().mustBeHeard();
    const words = cleanSpeech(typed);
    if (!words) throw new PlayerError("Add some words.");
    if (kind === "speech") {
      this.perform({ event: "hear", owners: [regionOf(this.place()), ...this.reactorsAt(this.place())], words }, () => {
        this.stage.tell([this.user], kind, plain(`You say, “${words}”`), this.user);
        this.tellOthers(this.place(), kind, `${self.name} says, “${words}”`, true);
        this.stage.notice({ event: "hear", by: self.id, place: this.place(), words });
      });
    } else {
      this.stage.tell([this.user], kind, plain(`${self.name} ${words}`), this.user);
      this.tellOthers(this.place(), kind, `${self.name} ${words}`, true);
    }
  }

  // Talking

  private talk(wanted: string): void {
    const actor = this.mustTakePart();
    const resident = this.findResident(wanted);
    const { ran } = this.perform({ event: "talk", owners: [resident.id] }, () => {});
    if (this.isGone(resident)) return;
    const topics = this.reactions.scenesOf(resident.id, actor).map(({ topic }) => ({
      text: topic, command: `ask ${JSON.stringify(resident.name)} about=${JSON.stringify(topic)}`,
    }));
    if (topics.length) this.tellList(`You could ask ${resident.name} about`, topics);
    else if (!ran) this.tell("text", plain(`${resident.name} has nothing to say.`));
  }

  /** Plays the scene on a topic. Without one, the character hears the words as speech. */
  private ask(wanted: string, about: string): void {
    const actor = this.mustTakePart();
    const resident = this.findResident(wanted);
    const topics = this.reactions.scenesOf(resident.id, actor).map((scene) => ({ id: scene.id, name: scene.topic, scene }));
    const words = cleanSpeech(about);
    const chosen = topics.find(({ name }) => fold(name) === fold(words)) ?? topics.find(({ name }) => says(name, words));
    this.tellOthers(this.place(), "action", `${actor.name} talks to ${resident.name}.`);
    if (chosen) return this.reactions.playScene(chosen.scene, actor);
    const { ran } = this.perform({ event: "hear", owners: [resident.id], words }, () => {});
    if (!ran) this.tell("text", plain(`${resident.name} has nothing to say about that.`));
  }

  private choose(typed: string): void {
    const actor = this.mustTakePart();
    const scene = this.content.scenes.get(this.draft.memory(actor.id).facing?.scene ?? "");
    if (!scene) throw new PlayerError("There is nothing to choose between now.");
    const resident = this.content.residents.get(scene.with);
    if (!resident || this.isGone(resident)) throw new PlayerError(`${resident?.name ?? "The one you were talking to"} is not here.`);
    this.reactions.choose(scene, Number(typed), actor);
  }

  private findResident(wanted: string): Resident {
    const here = [...this.residentsHere(), ...this.othersHere()];
    const found = this.content.residents.get(findNamed<Named>(wanted, here).id);
    if (!found) throw new PlayerError("To speak with another player, use say.");
    return found;
  }

  private isGone(resident: Resident): boolean {
    return this.where.whereResident(resident) !== this.place();
  }

  // Contests

  /** Starts a contest, or chooses the next move in one. */
  private contest(domain: Domain, wanted: string | undefined, wish: string | undefined): void {
    const self = this.mustTakePart();
    const skill = wish === undefined ? undefined : this.contestSkill(wish, domain);
    const current = this.draft.engaged(self.id);
    const foe = wanted === undefined ? current?.foe : findNamed<Named>(wanted, [...this.residentsHere(), ...this.othersHere()]).id;
    if (foe === undefined) throw new PlayerError("Say who, such as: attack bram");
    const resident = this.content.residents.get(foe);
    const name = this.where.nameOf(foe);
    if (resident && !resident.contests.includes(domain)) throw new PlayerError(`${name} will not be drawn into that.`);
    if (current?.foe === foe) {
      this.contests.choose(self.id, { domain, skill, isDefending: false });
      return this.tell("text", plain("You get ready."));
    }
    if (current) throw new PlayerError(`You are busy with ${this.where.nameOf(current.foe)}. Finish that, or concede.`);
    const pool = POOLS[domain];
    if (this.sheets.left(self.id, pool) <= 0) throw new PlayerError(`You have no ${pool} left. It comes back with rest.`);
    if (this.sheets.left(foe, pool) <= 0) throw new PlayerError(`${name} has had enough for now.`);
    if (!resident) return this.challenge(self, foe, domain, skill);
    this.perform({ event: "conflict", owners: [foe, this.place()], domain }, () => this.begin(self.id, foe, domain, skill));
  }

  private begin(id: string, foe: string, domain: Domain, skill: string | undefined): void {
    const opening = { physical: "squares up to", mental: "sets out to outwit", social: "starts an argument with" }[domain];
    const users = [id, foe].flatMap((one) => this.draft.character(one)?.user ?? []);
    this.stage.tell(this.where.witnesses(this.place(), users), "action", plain(`${this.where.nameOf(id)} ${opening} ${this.where.nameOf(foe)}.`), users[0]);
    this.contests.engage(id, foe, domain, skill);
  }

  private contestSkill(wanted: string, domain: Domain): string {
    const skill = findNamed(wanted, skillsOf(this.content, regionOf(this.place())), undefined, `You know no skill called "${wanted}" here.`);
    if (!skill.attack || !skill.stat.startsWith(domain)) throw new PlayerError(`${skill.name} is no use for that.`);
    return shortName(skill);
  }

  /** Players only face each other when both agree. */
  private challenge(self: Named & Character, foe: string, domain: Domain, skill: string | undefined): void {
    const to = this.draft.character(foe)!.user;
    this.draft.set(challengeKey(foe), { kind: "challenge", from: self.id, domain, ...(skill !== undefined && { skill }) });
    const what = { physical: "a fight", mental: "a contest of wits", social: "an argument" }[domain];
    this.tell("text", plain(`You offer ${this.where.nameOf(foe)} ${what}. It starts if they accept.`));
    if (this.where.hides(to, this.user, true)) return;
    this.stage.tell([to], "notice", [{ text: `${self.name} offers you ${what}. Type ` }, { text: "accept", command: "accept" }, { text: " to begin, or ignore it." }], this.user);
  }

  private accept(): void {
    const self = this.mustTakePart();
    const record = this.draft.get(challengeKey(self.id));
    this.draft.remove(challengeKey(self.id));
    if (record?.kind !== "challenge" || this.where.locationOf(record.from) !== this.place() || !this.presentPlayer(record.from)) throw new PlayerError("Nobody here is waiting for your answer.");
    if (this.draft.engaged(self.id) || this.draft.engaged(record.from)) throw new PlayerError("One of you is already busy.");
    this.begin(record.from, self.id, record.domain, record.skill);
  }

  private defend(): void {
    const self = this.mustTakePart();
    const side = this.draft.engaged(self.id);
    if (!side) throw new PlayerError("You are not in a contest.");
    this.contests.choose(self.id, { ...side, isDefending: true });
    this.tell("text", plain("You put up your guard."));
  }

  private concede(): void {
    const self = this.mustTakePart();
    if (!this.draft.engaged(self.id)) throw new PlayerError("You are not in a contest.");
    this.contests.concede(self);
  }

  // Skills, searching and crafting

  private queueEffort(effort: Effort, reply: string): void {
    const self = this.mustTakePart();
    if (this.draft.engaged(self.id)) throw new PlayerError("You are too busy for that. Finish the contest, or concede.");
    const region = regionOf(this.place());
    const replies = this.draft.queued(self.id)?.replies ?? [];
    this.draft.set(queuedKey(self.id), { kind: "queued", region, replies, effort });
    requestBeat(this.stage, region);
    this.tell("text", plain(reply));
  }

  private craft(wanted: string, fields: Command["fields"]): void {
    const self = this.mustTakePart();
    const recipe = findNamed(wanted, this.efforts.recipesFor(regionOf(this.place())), undefined, `You know no recipe called "${wanted}" here. Type recipes for a list.`);
    const words = new Map(fields.map(({ name, args }) => [name, String(args[0] ?? "")]));
    if ([...words.keys()].some((name) => name !== "name" && name !== "description")) throw new PlayerError('You can choose the name and description, such as: craft lantern { name "Night Eye" }');
    if (words.size) this.safety().mustBeHeard();
    this.queueEffort(this.efforts.prepare(recipe, self, words.get("name"), words.get("description")), "You set to work.");
  }

  private listRecipes(): void {
    const self = this.mustTakePart();
    const recipes = this.efforts.recipesFor(regionOf(this.place()));
    if (!recipes.length) return this.tell("text", plain("Nobody here has any recipes."));
    for (const recipe of recipes) {
      const missing = this.efforts.missing(recipe, self);
      const skill = findSkill(this.content, recipe.region, recipe.skill)?.name ?? recipe.skill;
      this.tell("text", [{ text: recipe.name, command: `craft ${shortId(recipe.id)}` }, { text: ` (${skill}): ${missing.length ? `you still need ${missing.join(" and ")}` : "you have all you need"}.` }]);
    }
  }

  private showStats(changes: Map<string, number> | undefined): void {
    const self = this.mustTakePart();
    if (changes) this.shareOutStats(self, changes);
    const stats = this.sheets.statsOf(self.id);
    const rows = (["physical", "mental", "social"] as const).map((domain) => {
      const [power, finesse, resistance] = [stats[`${domain}.power`], stats[`${domain}.finesse`], stats[`${domain}.resistance`]];
      const pool = POOLS[domain];
      return `${domain.padEnd(9)} ${String(Math.round((power + finesse + resistance) / 3)).padStart(3)}   power ${power}, finesse ${finesse}, resistance ${resistance}   ${pool} ${this.sheets.left(self.id, pool)} of ${this.sheets.size(self.id, pool)}`;
    });
    const skills = skillsOf(this.content, regionOf(this.place())).map((skill) => {
      const level = this.sheets.learnedLevel(self.id, skill) ?? UNTRAINED;
      const brought = this.sheets.broughtLevel(self.id, skill);
      return `${skill.name} ${level}${brought?.level === level ? ` (from ${brought.from.name})` : ""}`;
    });
    this.tell("code", plain([...rows, ...(skills.length ? ["", `Skills here: ${skills.join(", ")}`] : [])].join("\n")));
  }

  /** New characters can move points between stats, until they have learned something. */
  private shareOutStats(self: Named & Character, changes: Map<string, number>): void {
    if (this.place() !== VOID) throw new PlayerError("You can share out your stats in the void only.");
    if (Object.keys(this.sheets.sheet(self.id).skills).length) throw new PlayerError(`${self.name} has begun to learn, so the stats are settled.`);
    const stats = { ...this.sheets.statsOf(self.id) };
    for (const [name, value] of changes) {
      if (!isStat(name)) throw new PlayerError(`"${name}" is not a stat. Use ${STATS.join(", ")}.`);
      if (!Number.isInteger(value) || value < LEAST_STAT || value > MOST_STAT_AT_START) throw new PlayerError(`Each stat begins from ${LEAST_STAT} to ${MOST_STAT_AT_START}.`);
      stats[name] = value;
    }
    const total = Object.values(stats).reduce((sum, value) => sum + value, 0);
    const most = AVERAGE_STAT * STATS.length;
    if (total > most) throw new PlayerError(`That adds up to ${total}. Lower others until the total is ${most} or less.`);
    this.sheets.setStats(self.id, stats);
  }

  private showMap(): void {
    const self = this.mustTakePart();
    const known = this.draft.visited(self.id).flatMap((id) => this.content.locations.get(id) ?? []);
    if (!known.length) return this.tell("text", plain("You have not been anywhere here yet."));
    const lines = known.map((location) => {
      const exits = this.visibleExits(location).map(({ name, to }) => `${name} to ${to === VOID ? "the void" : known.some(({ id }) => id === to) ? this.content.locations.get(to)!.name : "somewhere new"}`);
      return `${location.id === this.place() ? "* " : "  "}${location.name}: ${exits.join(", ") || "no way out that you know"}`;
    });
    this.tell("code", plain(lines.join("\n")));
  }

  // Routines

  private routine(name: string | undefined, change: string | undefined, fields: Command["fields"]): void {
    const self = this.mustTakePart();
    if (name !== undefined && fields.length) {
      this.routines.save(self, name, fields);
      return this.tell("notice", plain(`Saved the routine ${name}. It answers on the next beat after something sets it off.`));
    }
    if (name !== undefined && change !== undefined) {
      if (change !== "on" && change !== "off" && change !== "remove") throw new PlayerError(`Use on, off or remove, such as: routine ${name} off`);
      this.routines.change(self, name, change);
      return this.tell("notice", plain(change === "remove" ? `Removed the routine ${name}.` : `The routine ${name} is ${change}.`));
    }
    const shown = this.routines.list(self).filter((routine) => name === undefined || routine.name === name);
    if (!shown.length) return this.tell("text", plain(`You have no ${name === undefined ? "routines yet" : `routine called "${name}"`}. Try: ${VERBS.routine.example}`));
    this.tell("code", plain(shown.map(({ name: known, script, isOn }) => `routine ${known} {${isOn ? "" : " // off"}\n${script.replace(/^/gm, "  ")}\n}`).join("\n")));
  }

  // Time

  private fixDice(typed: string): void {
    if (!this.isRoot()) throw new PlayerError("Only an administrator can fix the dice.");
    if (typed === "free") {
      this.draft.remove(DICE_KEY);
      return this.tell("text", plain("The dice roll freely."));
    }
    if (!/^([1-9]\d?|100)$/.test(typed)) throw new PlayerError("Use a number from 1 to 100, or free. Low rolls succeed.");
    this.draft.set(DICE_KEY, { kind: "dice", fixed: Number(typed) });
    this.tell("text", plain(`Every roll is now ${typed}.`));
  }

  private time(change: string | undefined): void {
    const now = worldTime(this.draft.clock(), this.now);
    if (change !== undefined) {
      if (!this.isRoot()) throw new PlayerError("Only an administrator can change the time.");
      if (change === "stop") this.setClock({ kind: "clock", offset: 0, stoppedAt: now });
      else if (change === "start") this.setClock({ kind: "clock", offset: now - Date.parse(this.now) });
      else if (/^([01]?\d|2[0-3])$/.test(change)) this.moveClock(nextStartOf(Number(change), now) - now);
      else throw new PlayerError("Use time stop, time start, or an hour from 0 to 23, such as: time 20");
    }
    const clock = this.draft.clock();
    const time = worldTime(clock, this.now);
    const minutes = String(Math.floor(((time % WORLD_HOUR) / WORLD_HOUR) * 60)).padStart(2, "0");
    this.tell("text", plain(`It is ${hourOf(time)}:${minutes}, in the ${partOfDay(time)}.${clock?.stoppedAt === undefined ? "" : " Time is stopped."}`.replace("in the night", "at night")));
  }

  private wait(typed: string): void {
    if (!this.isRoot()) throw new PlayerError("Only an administrator can move time on.");
    const length = readDuration(typed);
    if (!length) throw new PlayerError(`Say how long, such as: ${VERBS.wait.example}`);
    this.tell("text", plain("Time passes."));
    this.moveClock(length);
  }

  private moveClock(by: number): void {
    const { offset = 0, stoppedAt } = this.draft.clock() ?? {};
    this.setClock(stoppedAt === undefined ? { kind: "clock", offset: offset + by } : { kind: "clock", offset, stoppedAt: stoppedAt + by });
    this.passTime();
  }

  private setClock(clock: Clock): void {
    this.draft.set(CLOCK_KEY, clock);
  }

  private trace(wanted?: string): void {
    const region = this.builder().regionFor(wanted);
    const troubles = this.draft.troubles(region).map(([, { count, message }]) =>
      `${count >= FAILURE_LIMIT ? "Switched off" : `Failed ${count} of ${FAILURE_LIMIT} times`}: ${message}`);
    const lines = [...(this.traces.get(region) ?? []), ...troubles];
    if (lines.length) this.tell("code", plain(lines.join("\n")));
    else this.tell("notice", plain(`No triggers have run in ${region} since you opened the world.`));
  }

  // Characters

  private createCharacter(typed: string): void {
    if (this.place() !== VOID) throw new PlayerError("New characters begin in the void. Type void to go there.");
    const name = checkCharacterName(typed);
    const all = this.draft.characters();
    if (all.some(([, other]) => fold(other.name) === fold(name))) throw new PlayerError(`The name ${name} is taken.`);
    if ([...this.content.residents.values()].some((resident) => fold(resident.name) === fold(name))) throw new PlayerError(`The name ${name} is taken.`);
    if (this.myCharacters().length >= MAX_CHARACTERS) throw new PlayerError(`You can have up to ${MAX_CHARACTERS} characters.`);

    this.fadeAway();
    const code = this.draft.newCode();
    const id = `${VOID}:traveller@${code}`;
    this.saveCharacter(id, { kind: "character", user: this.user, self: code, name, region: VOID, at: VOID, awake: true });
    this.updateUser({ character: id });
    this.tell("notice", plain(`You are now ${name}.`));
    this.tellOthers(VOID, "action", `${name} takes shape.`);
  }

  private listCharacters(): void {
    const mine = this.myCharacters().map(([, { name }]) => ({ text: name, command: `play ${JSON.stringify(name)}` }));
    this.tellList("Your characters", mine, `You have no characters yet. Try: ${VERBS.create.example}`);
  }

  private play(wanted: string): void {
    const mine = this.myCharacters().map(([id, character]) => ({ id, name: character.name, character }));
    const chosen = findNamed(wanted, mine);
    if (chosen.character.self === this.character()?.self) throw new PlayerError(`You are already ${chosen.name}.`);
    const before = this.character();
    if (before) this.contests.concede(before);
    this.fadeAway();
    this.updateUser({ character: chosen.id });
    this.catchUp(regionOf(this.place()));
    this.tell("notice", plain(`You are now ${chosen.name}.`));
    this.tellOthers(this.place(), "action", `${chosen.name} appears.`);
    this.lookAround();
  }

  /** The version of each of the user's characters that will act when played. */
  private myCharacters(): [string, Character][] {
    return this.draft.characters().filter(([, { user, awake }]) => user === this.user && awake);
  }

  private updateUser(change: Partial<User>): void {
    const user = this.draft.user(this.user) ?? { kind: "user", ghostAt: VOID };
    this.draft.set(userKey(this.user), { ...user, ...change });
  }

  private saveCharacter(id: string, value: Character): void {
    const { kind, user, self, name, region, at, awake } = value;
    this.draft.set(characterKey(id), { kind, user, self, name, region, at, awake });
  }

  // Finding things

  private character(user = this.user): (Named & Character) | undefined {
    return this.where.player(user);
  }

  /** Does something that triggers can stop beforehand and react to afterwards. Ghosts set nothing off. */
  private perform(happening: Happening, act: () => void): { ran: number } {
    const actor = this.character();
    if (!actor) {
      act();
      return { ran: 0 };
    }
    const whole = { ...happening, actor, place: this.place() };
    const before = this.reactions.run("before", whole);
    if (before.stopped || this.place() !== whole.place) return before;
    act();
    return this.reactions.run("when", whole);
  }

  /** Everything that notices what happens in a place. */
  private reactorsAt(place: string): string[] {
    const things = [...this.where.residentsAt(place), ...this.itemsAt(place), ...this.carried()];
    return [...(this.content.locations.has(place) ? [place] : []), ...things.map(({ id }) => id)];
  }

  private residentsHere(): Resident[] {
    return this.where.residentsAt(this.place());
  }

  private thingsHere(): (Named & { description: string })[] {
    return [...this.itemsAt(this.place()), ...this.carried(), ...this.residentsHere()];
  }

  private mustTakePart(): Named & Character {
    const self = this.character();
    if (self) return self;
    throw new PlayerError('Ghosts can only watch. In the void, type create character "Your Name" to take part.');
  }

  private place(user = this.user): string {
    return this.where.placeOf(user);
  }

  private location(): Location | undefined {
    return this.content.locations.get(this.place());
  }

  private region(id: string): Region {
    const region = this.content.regions.get(id);
    if (!region) throw new Error(`The content has no region "${id}".`);
    return region;
  }

  /** Regions listed in the void: the public ones, and any that are the user's own. */
  private openRegions(): Region[] {
    return [...this.content.regions.values()].filter(({ id, visibility }) => id !== VOID && (visibility === "public" || this.owns(id)));
  }

  private mayEnter({ id, visibility }: Region): boolean {
    if (this.isRoot() || this.owns(id)) return true;
    const owner = this.draft.pack(id)?.owner;
    return visibility !== "private" && (owner === undefined || !this.where.hides(owner, this.user));
  }

  private owns(region: string, user = this.user): boolean {
    const record = this.draft.get(packKey(region));
    return record?.kind === "pack" && record.owner === user;
  }

  private visibleExits({ id, region, exits }: Location): Exit[] {
    const self = this.character();
    const revealed = [region, ...(self ? [self.id] : [])].flatMap((whose) => this.draft.memory(whose).revealed);
    return exits.filter(({ name, hidden }) => !hidden || revealed.includes(`${id}.${name}`));
  }

  private itemsAt(place: string): Item[] {
    return this.where.itemsAt(place);
  }

  private carried(): Item[] {
    const self = this.character();
    return self ? this.itemsAt(self.id) : [];
  }

  private usersAt(place: string): string[] {
    return this.where.usersAt(place);
  }

  private othersHere(): (Named & Character)[] {
    return this.playersAmong(this.usersAt(this.place()));
  }

  /** The other players in the world that this one may notice. */
  private playersAround(): (Named & Character)[] {
    return this.playersAmong([...this.present]);
  }

  private playersAmong(users: string[]): (Named & Character)[] {
    return users.filter((user) => user !== this.user && !this.where.hides(this.user, user)).flatMap((user) => this.character(user) ?? []);
  }

  private hiddenPeople(): Pick<Hidden, "muted" | "blocked"> {
    const { muted, blocked } = this.draft.safety(this.user);
    return { muted, blocked };
  }

  // Telling

  private listPresent(): void {
    const names = [...this.present].filter((user) => !this.where.hides(this.user, user)).flatMap((user) => this.character(user)?.name ?? []);
    this.tellList("In the world", names.map((text) => ({ text })), "Nobody but ghosts.");
  }

  private showHelp(): void {
    this.tell("title", plain("Commands"));
    for (const [verb, { example, help }] of Object.entries(VERBS)) {
      if (isForAdmin(verb as Verb) && !this.isRoot()) continue;
      this.tell("text", [{ text: example, command: example }, { text: ` – ${help}.` }]);
    }
    this.tell("text", plain('Plain English works too, such as: pick up the lantern and go north. The strict command it becomes is shown in brackets.'));
    this.tell("text", plain("Put names with spaces in quotes. Shortcuts: n, s, e, w, u, d, l and i."));
  }

  private tell(kind: MessageKind, parts: Part[]): void {
    this.messages.push({ to: this.user, kind, parts });
  }

  /** Tells everyone else in a place who may notice this player. `isWords` marks what they wrote themselves. */
  private tellOthers(place: string, kind: MessageKind, text: string, isWords = false): void {
    this.stage.tell(this.where.witnesses(place, [this.user], isWords).filter((user) => user !== this.user), kind, plain(text), this.user);
  }

  private tellList(label: string, items: Part[], whenEmpty = ""): void {
    if (!items.length) return this.tell("text", plain(whenEmpty));
    const separated = items.flatMap((item, index) => (index ? [{ text: ", " }, item] : [item]));
    this.tell("text", [{ text: `${label}: ` }, ...separated, { text: "." }]);
  }
}

function slugOf(id: string): string {
  return id.slice(id.indexOf(":") + 1).split("@")[0] ?? id;
}

function shortId(id: string): string {
  return id.slice(id.indexOf(":") + 1);
}

function lookLink({ name }: Named): Part {
  return { text: name, command: `look ${JSON.stringify(name)}` };
}

/** Fields and named values belong to the strict command line alone. */
function isCode(line: string): boolean {
  return /[{}=]/.test(line);
}
