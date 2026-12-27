// The strict command line. Every command is one KDL line, except speech,
// which is taken exactly as typed.
import { readKdl, writeKdl } from "./kdl.ts";
import type { KdlNode, KdlValue } from "./kdl.ts";

export const MAX_COMMAND_LENGTH = 20_000;
export const MAX_SPEECH_LENGTH = 2000;

interface VerbShape {
  /** Names of the values that follow the verb, in order. */
  args: string[];
  /** How many of those values may be left out. */
  optional?: number;
  /** Takes the rest of the line without reading it as KDL. */
  speech?: true;
  /** The one whole number it accepts by name: nth= picks among matches, to= names a version. */
  number?: "nth" | "to";
  /** The one piece of text it accepts by name. */
  text?: { name: "to" | "on" | "about" | "with" | "note"; optional?: true };
  /** Accepts numbers by any name, as the nine stats do. */
  values?: true;
  /** Accepts fields in a { } block. */
  block?: true;
  /** Only the administrator can use it, or see it listed. */
  isForAdmin?: true;
  example: string;
  help: string;
}

export const VERBS = {
  look: { args: ["thing"], optional: 1, number: "nth", example: "look lantern", help: "Look around, or at one thing" },
  go: { args: ["exit"], example: "go north", help: "Leave by an exit, or enter a region from the void" },
  take: { args: ["item"], number: "nth", example: 'take "rusty lantern"', help: "Pick something up" },
  drop: { args: ["item"], number: "nth", example: "drop lantern", help: "Put something down" },
  give: { args: ["item"], text: { name: "to" }, example: "give lantern to=marta", help: "Hand something over" },
  use: { args: ["item"], text: { name: "on", optional: true }, example: "use key on=chest", help: "Use something, on its own or on something else" },
  inventory: { args: [], example: "inventory", help: "List what you carry" },
  say: { args: ["words"], speech: true, example: "say Hello there", help: 'Speak. " is a shortcut' },
  emote: { args: ["action"], speech: true, example: "emote waves", help: "Describe what you do. : is a shortcut" },
  attack: { args: ["character"], optional: 1, text: { name: "with", optional: true }, example: "attack bram with=swords", help: "Start a fight, or choose your next move in one" },
  argue: { args: ["character"], optional: 1, text: { name: "with", optional: true }, example: "argue bram", help: "Start an argument, or make your next point" },
  outwit: { args: ["character"], optional: 1, text: { name: "with", optional: true }, example: "outwit moth", help: "Start a contest of wits, or make your next move" },
  defend: { args: [], example: "defend", help: "Be harder to beat on the next beat, instead of attacking" },
  concede: { args: [], example: "concede", help: "End a contest on your own terms" },
  accept: { args: [], example: "accept", help: "Agree to another player's contest" },
  search: { args: [], example: "search", help: "Look for hidden things here" },
  recipes: { args: [], example: "recipes", help: "List what you can craft here, and what you need" },
  craft: { args: ["recipe"], block: true, example: "craft lantern", help: "Make something from what you carry" },
  stats: { args: [], values: true, example: "stats", help: "Show your stats and skills. In the void, a new character can use stats physical.power=60 social.power=20" },
  map: { args: [], example: "map", help: "List the places you have been, and where their exits lead" },
  routine: { args: ["name", "change"], optional: 2, block: true, example: 'routine greet { when enter; do "say Hello, {actor.name}!" }', help: "Save an automatic response. routine alone lists them, and routine greet off, on or remove changes one" },
  talk: { args: ["character"], example: "talk marta", help: "Start a conversation" },
  ask: { args: ["character"], text: { name: "about" }, example: 'ask marta about="the lamps"', help: "Ask about one thing" },
  choose: { args: ["number"], example: "choose 1", help: "Pick what to say or do in a scene" },
  time: { args: ["change"], optional: 1, example: "time", help: "Tell the time. Administrators can use time 20, time stop and time start" },
  dice: { args: ["roll"], example: "dice 30", help: "Fix every roll, for administrators testing. dice free undoes it" },
  wait: { args: ["length"], example: 'wait "10m"', help: "Move time on, for administrators" },
  who: { args: [], example: "who", help: "List who is in the world" },
  mute: { args: ["player"], optional: 1, example: 'mute "Wren"', help: "Stop reading what a player says. mute alone lists who you have muted and blocked" },
  unmute: { args: ["player"], example: 'unmute "Wren"', help: "Read what they say again" },
  block: { args: ["player"], example: 'block "Wren"', help: "Keep a player away: neither of you sees or hears the other" },
  unblock: { args: ["player"], example: 'unblock "Wren"', help: "Meet them again" },
  report: { args: ["player"], optional: 1, text: { name: "about", optional: true }, example: 'report "Wren" about="what happened"', help: "Tell the administrator about a player. For something else, leave out the name" },
  appeal: { args: ["words"], speech: true, example: "appeal I was not there", help: "Ask the administrator to change a decision about you" },
  reports: { args: ["number"], optional: 1, isForAdmin: true, example: "reports", help: "List the reports that are waiting, or show one" },
  resolve: { args: ["number"], text: { name: "note", optional: true }, isForAdmin: true, example: 'resolve 1 note="Thank you, I have spoken to them."', help: "Close a report, with a note to whoever made it" },
  warn: { args: ["player"], text: { name: "about" }, isForAdmin: true, example: 'warn "Wren" about="Please stop shouting."', help: "Send a player a warning" },
  silence: { args: ["player", "length"], optional: 1, text: { name: "about" }, isForAdmin: true, example: 'silence "Wren" "2h" about="Insults"', help: "Stop a player from speaking" },
  suspend: { args: ["player", "length"], optional: 1, text: { name: "about" }, isForAdmin: true, example: 'suspend "Wren" "3d" about="Threats"', help: "Stop a player from playing at all" },
  reinstate: { args: ["player"], isForAdmin: true, example: 'reinstate "Wren"', help: "End a silence or suspension" },
  log: { args: [], isForAdmin: true, example: "log", help: "List what the administrator has done about players" },
  void: { args: [], example: "void", help: "Return to the void from anywhere" },
  home: { args: [], example: "home", help: "Go to your home" },
  characters: { args: [], example: "characters", help: "List your characters" },
  play: { args: ["character"], example: 'play "Robin"', help: "Switch to another of your characters" },
  create: { args: ["kind", "name"], block: true, example: 'create character "Robin"', help: "Make your character in the void. Elsewhere, make an item, location, character, scene, style or region" },
  dig: { args: ["exit", "id"], block: true, example: "dig north old-mill", help: "Make a new location, with exits both ways" },
  change: { args: ["thing"], block: true, example: 'change old-mill { name "The Mill" }', help: "Change fields. #null removes one" },
  remove: { args: ["thing"], example: "remove old-mill", help: "Remove something from the draft" },
  show: { args: ["thing"], optional: 1, example: "show lantern", help: "Show how something is written" },
  edit: { args: ["thing"], optional: 1, example: "edit lantern", help: "Open something in the editor. edit file opens the whole region" },
  check: { args: ["region"], optional: 1, example: "check", help: "List mistakes in this region" },
  trace: { args: ["region"], optional: 1, example: "trace", help: "Show which triggers ran here, which did not, and why" },
  changes: { args: ["region"], optional: 1, example: "changes", help: "Compare the draft with what is live" },
  publish: { args: ["region"], optional: 1, example: "publish", help: "Make the draft live" },
  discard: { args: ["region"], optional: 1, example: "discard", help: "Throw the draft away" },
  history: { args: ["region"], optional: 1, example: "history", help: "List published versions" },
  undo: { args: ["region"], optional: 1, number: "to", example: "undo", help: "Go back one version, or to one you name with to=" },
  import: { args: [], example: "import", help: "Read a file into a draft" },
  export: { args: ["region"], optional: 1, example: "export", help: "Save this region as a file" },
  help: { args: [], example: "help", help: "Show this list" },
} as const satisfies Record<string, VerbShape>;

export type Verb = keyof typeof VERBS;

export interface Command {
  verb: Verb;
  args: string[];
  number?: number;
  text?: string;
  values?: Map<string, number>;
  fields: KdlNode[];
}

export const isForAdmin = (verb: Verb): boolean => Boolean((VERBS[verb] as VerbShape).isForAdmin);

const SHORTCUTS: Record<string, string> = {
  n: "go north", s: "go south", e: "go east", w: "go west", u: "go up", d: "go down",
  l: "look", i: "inventory", north: "go north", south: "go south", east: "go east", west: "go west",
  up: "go up", down: "go down",
};

/** Something the player can put right. Its message is shown to them. */
export class PlayerError extends Error {}

/** A name that fits nothing here. Plain English may still make sense of it. */
export class NotFoundError extends PlayerError {}

export function parseCommand(line: string): Command {
  if (line.length > MAX_COMMAND_LENGTH) {
    throw new PlayerError(`That line is too long. Keep it under ${MAX_COMMAND_LENGTH} characters.`);
  }
  const typed = line.trim();
  return parseSpeech(typed) ?? parseStrict(typed);
}

function parseSpeech(line: string): Command | undefined {
  if (/^["“”]/.test(line)) return speech("say", line.slice(1));
  if (line.startsWith(":")) return speech("emote", line.slice(1));
  const [, word = "", rest = ""] = /^(\S+)\s*(.*)$/s.exec(line) ?? [];
  const verb = word.toLowerCase();
  return verb === "say" || verb === "emote" || verb === "appeal" ? speech(verb, rest) : undefined;
}

function speech(verb: "say" | "emote" | "appeal", words: string): Command {
  if (!words.trim()) throw new PlayerError(`Add some words. Try: ${VERBS[verb].example}`);
  if (words.length > MAX_SPEECH_LENGTH) throw new PlayerError(`That is too long to say at once. Keep it under ${MAX_SPEECH_LENGTH} characters.`);
  return { verb, args: [words.trim()], fields: [] };
}

function parseStrict(line: string): Command {
  const straight = line.replace(/[“”]/g, '"');
  const shortcut = Object.hasOwn(SHORTCUTS, straight.toLowerCase()) ? SHORTCUTS[straight.toLowerCase()] : undefined;
  const result = readKdl(shortcut ?? straight);
  if ("problems" in result) {
    throw new PlayerError(`I could not read that. ${result.problems[0]?.message ?? ""}`);
  }
  const [node, another] = result.nodes;
  if (!node) throw new PlayerError("Type a command, or help for a list.");
  if (another) throw new PlayerError("Type one command at a time.");

  const verb = node.name.toLowerCase();
  if (!isVerb(verb)) throw new PlayerError(`I do not know the command "${node.name}". Type help for a list.`);
  const shape: VerbShape = VERBS[verb];
  if (node.children.length && !shape.block) throw new PlayerError(`${verb} does not take a { } block. Try: ${shape.example}`);

  const args = node.args.map(String);
  if (args.length > shape.args.length) {
    throw new PlayerError(shape.args.length
      ? `That has too many words. Put names with spaces in quotes, such as: ${verb} ${JSON.stringify(args.slice(shape.args.length - 1).join(" "))}`
      : `${verb} takes nothing after it.`);
  }
  if (args.length < shape.args.length - (shape.optional ?? 0)) {
    throw new PlayerError(`${verb} needs ${shape.args.map((name) => `a ${name}`.replace(/^a ([aeiou])/, "an $1")).join(" and ")}. Try: ${shape.example}`);
  }
  const command: Command = { verb, args, fields: node.children };
  for (const [name, value] of node.props) {
    if (name === shape.text?.name) {
      command.text = String(value);
      continue;
    }
    if (shape.values && typeof value === "number") {
      command.values = (command.values ?? new Map<string, number>()).set(name, value);
      continue;
    }
    if (name !== shape.number) throw new PlayerError(`${verb} does not use ${name}=. Try: ${shape.example}`);
    command.number = readNumber(name, value, name === "to" ? 0 : 1);
  }
  if (shape.text && !shape.text.optional && !command.text) throw new PlayerError(`${verb} needs ${shape.text.name}=. Try: ${shape.example}`);
  return command;
}

/** The line that a player could have typed for this command. */
export function writeCommand({ verb, args, text }: Command): string {
  const shape: VerbShape = VERBS[verb];
  if (shape.speech) return `${verb} ${args[0] ?? ""}`;
  const props = new Map<string, KdlValue>(shape.text && text !== undefined ? [[shape.text.name, text]] : []);
  const values = args.map((value) => (/^\d{1,9}$/.test(value) ? Number(value) : value));
  return writeKdl({ name: verb, args: values, props, children: [], line: 1, start: 0, end: 0 });
}

function isVerb(word: string): word is Verb {
  return Object.hasOwn(VERBS, word);
}

function readNumber(name: string, value: KdlValue, least: number): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= least) return value;
  throw new PlayerError(`${name}= needs a whole number, such as ${name}=2.`);
}
