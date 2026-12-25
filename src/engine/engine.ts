// The game. It takes a command and returns changes and messages. It never
// touches the screen, the network or the disk, so every host can run it.
import { parseCommand, PlayerError, VERBS } from "./command.ts";
import type { Command, Verb } from "./command.ts";
import { VOID } from "./content.ts";
import type { Art, Content, Exit, Item, Location, Region } from "./content.ts";
import { plain, readMarkup } from "./markup.ts";
import type { Part } from "./markup.ts";
import { checkCharacterName, cleanSpeech, findNamed, fold } from "./names.ts";
import type { Named } from "./names.ts";
import { applyChanges, characterKey, Draft, itemKey, userKey } from "./state.ts";
import type { Change, Character, Records } from "./state.ts";

const MAX_CHARACTERS = 10;

export type MessageKind = "title" | "text" | "art" | "speech" | "action" | "notice" | "error";

export interface Message {
  to: string;
  kind: MessageKind;
  parts: Part[];
  /** What a screen reader says in place of art. */
  alt?: string;
}

export interface Outcome {
  changes: Change[];
  messages: Message[];
}

/** What the prompt can offer to complete. */
export interface Surroundings {
  place: string;
  character: string | null;
  verbs: string[];
  names: string[];
}

export class Engine {
  readonly content: Content;
  private readonly records: Records;
  private readonly present = new Set<string>();

  constructor(content: Content, records: Records) {
    this.content = content;
    this.records = records;
  }

  /** Works out what a command does. Nothing changes until `commit`. */
  run(user: string, line: string): Outcome {
    return this.attempt(user, (turn) => turn.obey(parseCommand(line)));
  }

  connect(user: string): Outcome {
    this.present.add(user);
    return this.attempt(user, (turn) => turn.arrive());
  }

  disconnect(user: string): Outcome {
    const outcome = this.attempt(user, (turn) => turn.fadeAway());
    this.present.delete(user);
    return outcome;
  }

  commit(outcome: Outcome): void {
    applyChanges(this.records, outcome.changes);
  }

  surroundings(user: string): Surroundings {
    return new Turn(this.content, new Draft(this.records), this.present, user).surroundings();
  }

  private attempt(user: string, act: (turn: Turn) => void): Outcome {
    const draft = new Draft(this.records);
    const turn = new Turn(this.content, draft, this.present, user);
    try {
      act(turn);
      return { changes: draft.changes, messages: turn.messages };
    } catch (error) {
      if (!(error instanceof PlayerError)) throw error;
      return { changes: [], messages: [{ to: user, kind: "error", parts: plain(error.message) }] };
    }
  }
}

/** One user's command, from start to finish. */
class Turn {
  readonly messages: Message[] = [];
  private readonly content: Content;
  private readonly draft: Draft;
  private readonly present: ReadonlySet<string>;
  private readonly user: string;

  private readonly actions: Record<Verb, (command: Command) => void> = {
    look: ({ args, nth }) => (args[0] === undefined ? this.lookAround() : this.lookAt(args[0], nth)),
    go: ({ args }) => this.go(args[0] ?? ""),
    take: ({ args, nth }) => this.take(args[0] ?? "", nth),
    drop: ({ args, nth }) => this.drop(args[0] ?? "", nth),
    inventory: () => this.listCarried(),
    say: ({ args }) => this.speak("speech", args[0] ?? ""),
    emote: ({ args }) => this.speak("action", args[0] ?? ""),
    who: () => this.listPresent(),
    void: () => this.returnToVoid(),
    create: ({ args }) => this.createCharacter(args[0] ?? "", args[1] ?? ""),
    characters: () => this.listCharacters(),
    play: ({ args }) => this.play(args[0] ?? ""),
    help: () => this.showHelp(),
  };

  constructor(content: Content, draft: Draft, present: ReadonlySet<string>, user: string) {
    this.content = content;
    this.draft = draft;
    this.present = present;
    this.user = user;
  }

  obey(command: Command): void {
    this.actions[command.verb](command);
  }

  arrive(): void {
    const isNew = !this.draft.user(this.user);
    if (isNew) this.draft.set(userKey(this.user), { kind: "user", ghostAt: VOID });
    this.lookAround();
    if (isNew) {
      this.tell("notice", [
        { text: "You are a ghost: you can look and travel, but not touch or speak. To take part, type " },
        { text: 'create character "Your Name"', command: 'create character "' },
        { text: ". For everything else, type " },
        { text: "help", command: "help" },
        { text: "." },
      ]);
    }
    const self = this.character();
    if (self) this.tellOthers(this.place(), "action", `${self.name} appears.`);
  }

  fadeAway(): void {
    const self = this.character();
    if (self) this.tellOthers(this.place(), "action", `${self.name} fades from view.`);
  }

  surroundings(): Surroundings {
    const location = this.location();
    const verbs = Object.keys(VERBS);
    const exits = location ? this.visibleExits(location).map(({ name }) => name) : this.publicRegions().map(({ id }) => id);
    const things = [...this.itemsAt(this.place()), ...this.carried()].map(({ name }) => name);
    return {
      place: location?.name ?? this.region(VOID).name,
      character: this.character()?.name ?? null,
      verbs,
      names: [...new Set([...exits, ...things, ...this.othersHere().map(({ name }) => name)])],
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
      const regions = this.publicRegions().map(({ id, name }) => ({ text: name, command: `go ${id}` }));
      this.tellList("Open regions", regions, "No regions are open.");
    }
    const loose = this.itemsAt(place).filter(({ fixed }) => !fixed);
    if (loose.length) this.tellList("You see", loose.map(lookLink));
    const others = this.othersHere();
    if (others.length) this.tellList("Also here", others.map(({ name }) => ({ text: name })));
    const watching = this.usersAt(place).filter((user) => user !== this.user && !this.character(user)).length;
    if (watching) this.tell("text", plain(watching === 1 ? "One ghost is watching." : `${watching} ghosts are watching.`));
  }

  private lookAt(wanted: string, nth?: number): void {
    const people = this.othersHere().map(({ id, name }) => ({ id, name, item: undefined }));
    const items = [...this.itemsAt(this.place()), ...this.carried()]
      .map((item) => ({ id: item.id, name: item.name, aliases: item.aliases, item }));
    const found = findNamed<Named & { item: Item | undefined }>(wanted, [...items, ...people], nth);
    this.tell("title", plain(found.name));
    this.tell("text", found.item ? readMarkup(found.item.description, found.item.region) : plain("Another traveller."));
  }

  private showArt(art: Art | undefined): void {
    if (art) this.messages.push({ to: this.user, kind: "art", parts: plain(art.text), alt: art.alt });
  }

  // Moving

  private go(wanted: string): void {
    const location = this.location();
    if (!location) return this.enterRegion(wanted);
    const exit = location.exits.find(({ name }) => name === fold(wanted));
    if (!exit) throw new PlayerError(`There is no exit called "${wanted}" here.`);
    this.travel(exit.to, `leaves by the ${exit.name} exit`);
  }

  private enterRegion(wanted: string): void {
    const region = findNamed(wanted, this.publicRegions());
    this.travel(region.entrance ?? VOID, `sets out for ${region.name}`);
  }

  private returnToVoid(): void {
    if (this.place() === VOID) throw new PlayerError("You are already in the void.");
    this.travel(VOID, "slips away into the void");
  }

  private travel(to: string, departure: string): void {
    const self = this.character();
    if (self) this.tellOthers(this.place(), "action", `${self.name} ${departure}.`);
    if (self) this.moveCharacter(self, to);
    else this.draft.set(userKey(this.user), { kind: "user", ghostAt: to });
    if (self) this.tellOthers(to, "action", `${self.name} arrives.`);
    this.lookAround();
  }

  /** Crossing into another region rests this version and wakes the one that belongs there. */
  private moveCharacter(self: Named & Character, to: string): void {
    const region = regionOf(to);
    if (region === self.region) return this.saveCharacter(self.id, { ...self, at: to });

    this.saveCharacter(self.id, { ...self, awake: false });
    const existing = this.draft.characters().find(([, other]) => other.self === self.self && other.region === region);
    const id = existing?.[0] ?? `${region}:${slugOf(self.id)}@${this.draft.newCode()}`;
    this.saveCharacter(id, { ...self, region, at: to, awake: true });
    this.draft.set(userKey(this.user), { kind: "user", character: id, ghostAt: VOID });
  }

  // Items

  private take(wanted: string, nth?: number): void {
    const self = this.mustTakePart();
    const item = findNamed(wanted, this.itemsAt(this.place()), nth);
    if (item.fixed) throw new PlayerError(`The ${item.name} will not move.`);
    this.draft.set(itemKey(item.id), { kind: "item", at: self.id });
    this.tell("action", plain(`You take the ${item.name}.`));
    this.tellOthers(this.place(), "action", `${self.name} takes the ${item.name}.`);
  }

  private drop(wanted: string, nth?: number): void {
    const self = this.mustTakePart();
    const item = findNamed(wanted, this.carried(), nth);
    if (this.place() === VOID) throw new PlayerError("There is nowhere to put things down in the void.");
    this.draft.set(itemKey(item.id), { kind: "item", at: this.place() });
    this.tell("action", plain(`You drop the ${item.name}.`));
    this.tellOthers(this.place(), "action", `${self.name} drops the ${item.name}.`);
  }

  private listCarried(): void {
    this.tellList("You are carrying", this.carried().map(lookLink), "You are carrying nothing.");
  }

  // Speaking

  private speak(kind: "speech" | "action", typed: string): void {
    const self = this.mustTakePart();
    const words = cleanSpeech(typed);
    if (!words) throw new PlayerError("Add some words.");
    if (kind === "speech") {
      this.tell(kind, plain(`You say, “${words}”`));
      this.tellOthers(this.place(), kind, `${self.name} says, “${words}”`);
    } else {
      this.tell(kind, plain(`${self.name} ${words}`));
      this.tellOthers(this.place(), kind, `${self.name} ${words}`);
    }
  }

  // Characters

  private createCharacter(kind: string, typed: string): void {
    if (kind !== "character") throw new PlayerError(`For now you can only create a character. Try: ${VERBS.create.example}`);
    if (this.place() !== VOID) throw new PlayerError("New characters begin in the void. Type void to go there.");
    const name = checkCharacterName(typed);
    const all = this.draft.characters();
    if (all.some(([, other]) => fold(other.name) === fold(name))) throw new PlayerError(`The name ${name} is taken.`);
    if (this.myCharacters().length >= MAX_CHARACTERS) throw new PlayerError(`You can have up to ${MAX_CHARACTERS} characters.`);

    this.fadeAway();
    const code = this.draft.newCode();
    const id = `${VOID}:traveller@${code}`;
    this.saveCharacter(id, { kind: "character", user: this.user, self: code, name, region: VOID, at: VOID, awake: true });
    this.draft.set(userKey(this.user), { kind: "user", character: id, ghostAt: VOID });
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
    this.fadeAway();
    this.draft.set(userKey(this.user), { kind: "user", character: chosen.id, ghostAt: VOID });
    this.tell("notice", plain(`You are now ${chosen.name}.`));
    this.tellOthers(this.place(), "action", `${chosen.name} appears.`);
    this.lookAround();
  }

  /** The version of each of the user's characters that will act when played. */
  private myCharacters(): [string, Character][] {
    return this.draft.characters().filter(([, { user, awake }]) => user === this.user && awake);
  }

  private saveCharacter(id: string, value: Character): void {
    const { kind, user, self, name, region, at, awake } = value;
    this.draft.set(characterKey(id), { kind, user, self, name, region, at, awake });
  }

  // Finding things

  private character(user = this.user): (Named & Character) | undefined {
    const id = this.draft.user(user)?.character;
    const character = id === undefined ? undefined : this.draft.character(id);
    return id !== undefined && character ? { id, ...character } : undefined;
  }

  private mustTakePart(): Named & Character {
    const self = this.character();
    if (self) return self;
    throw new PlayerError('Ghosts can only watch. In the void, type create character "Your Name" to take part.');
  }

  /** Where a user is. Falls back to the entrance when content has removed the place. */
  private place(user = this.user): string {
    const at = this.character(user)?.at ?? this.draft.user(user)?.ghostAt ?? VOID;
    if (this.content.locations.has(at)) return at;
    return this.content.regions.get(regionOf(at))?.entrance ?? VOID;
  }

  private location(): Location | undefined {
    return this.content.locations.get(this.place());
  }

  private region(id: string): Region {
    const region = this.content.regions.get(id);
    if (!region) throw new Error(`The content has no region "${id}".`);
    return region;
  }

  private publicRegions(): Region[] {
    return [...this.content.regions.values()].filter(({ id, visibility }) => id !== VOID && visibility === "public");
  }

  private visibleExits({ exits }: Location): Exit[] {
    return exits.filter(({ hidden }) => !hidden);
  }

  private itemsAt(place: string): Item[] {
    return [...this.content.items.values()].filter((item) => this.whereIs(item) === place);
  }

  private carried(): Item[] {
    const self = this.character();
    return self ? this.itemsAt(self.id) : [];
  }

  /** An item goes back to its first place if whatever held it no longer exists. */
  private whereIs(item: Item): string {
    const moved = this.draft.get(itemKey(item.id));
    if (moved?.kind !== "item" || item.fixed) return item.startsIn;
    return this.content.locations.has(moved.at) || this.draft.character(moved.at) ? moved.at : item.startsIn;
  }

  private usersAt(place: string): string[] {
    return [...this.present].filter((user) => this.place(user) === place);
  }

  private othersHere(): (Named & Character)[] {
    return this.usersAt(this.place())
      .filter((user) => user !== this.user)
      .flatMap((user) => this.character(user) ?? []);
  }

  // Telling

  private listPresent(): void {
    const names = [...this.present].flatMap((user) => this.character(user)?.name ?? []);
    this.tellList("In the world", names.map((text) => ({ text })), "Nobody but ghosts.");
  }

  private showHelp(): void {
    this.tell("title", plain("Commands"));
    for (const { example, help } of Object.values(VERBS)) {
      this.tell("text", [{ text: example, command: example }, { text: ` – ${help}.` }]);
    }
    this.tell("text", plain("Put names with spaces in quotes. Shortcuts: n, s, e, w, u, d, l and i."));
  }

  private tell(kind: MessageKind, parts: Part[]): void {
    this.messages.push({ to: this.user, kind, parts });
  }

  private tellOthers(place: string, kind: MessageKind, text: string): void {
    for (const user of this.usersAt(place)) {
      if (user !== this.user) this.messages.push({ to: user, kind, parts: plain(text) });
    }
  }

  private tellList(label: string, items: Part[], whenEmpty = ""): void {
    if (!items.length) return this.tell("text", plain(whenEmpty));
    const separated = items.flatMap((item, index) => (index ? [{ text: ", " }, item] : [item]));
    this.tell("text", [{ text: `${label}: ` }, ...separated, { text: "." }]);
  }
}

function regionOf(place: string): string {
  return place.split(":")[0] ?? VOID;
}

function slugOf(id: string): string {
  return id.slice(id.indexOf(":") + 1).split("@")[0] ?? id;
}

function lookLink({ name }: Item): Part {
  return { text: name, command: `look ${JSON.stringify(name)}` };
}
