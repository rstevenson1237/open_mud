// The strict command line. Every command is one KDL line, except speech,
// which is taken exactly as typed.
import { readKdl } from "./kdl.ts";
import type { KdlValue } from "./kdl.ts";

export const MAX_COMMAND_LENGTH = 2000;

interface VerbShape {
  /** Names of the values that follow the verb, in order. */
  args: string[];
  /** How many of those values may be left out. */
  optional?: number;
  /** Takes the rest of the line without reading it as KDL. */
  speech?: true;
  /** Accepts nth= to choose between things with the same name. */
  nth?: true;
  example: string;
  help: string;
}

export const VERBS = {
  look: { args: ["thing"], optional: 1, nth: true, example: "look lantern", help: "Look around, or at one thing" },
  go: { args: ["exit"], example: "go north", help: "Leave by an exit, or enter a region from the void" },
  take: { args: ["item"], nth: true, example: 'take "rusty lantern"', help: "Pick something up" },
  drop: { args: ["item"], nth: true, example: "drop lantern", help: "Put something down" },
  inventory: { args: [], example: "inventory", help: "List what you carry" },
  say: { args: ["words"], speech: true, example: "say Hello there", help: 'Speak. " is a shortcut' },
  emote: { args: ["action"], speech: true, example: "emote waves", help: "Describe what you do. : is a shortcut" },
  who: { args: [], example: "who", help: "List who is in the world" },
  void: { args: [], example: "void", help: "Return to the void from anywhere" },
  create: { args: ["kind", "name"], example: 'create character "Robin"', help: "Make a character" },
  characters: { args: [], example: "characters", help: "List your characters" },
  play: { args: ["character"], example: 'play "Robin"', help: "Switch to another of your characters" },
  help: { args: [], example: "help", help: "Show this list" },
} as const satisfies Record<string, VerbShape>;

export type Verb = keyof typeof VERBS;

export interface Command {
  verb: Verb;
  args: string[];
  nth?: number;
}

const SHORTCUTS: Record<string, string> = {
  n: "go north", s: "go south", e: "go east", w: "go west", u: "go up", d: "go down",
  l: "look", i: "inventory", north: "go north", south: "go south", east: "go east", west: "go west",
  up: "go up", down: "go down",
};

/** Something the player can put right. Its message is shown to them. */
export class PlayerError extends Error {}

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
  return verb === "say" || verb === "emote" ? speech(verb, rest) : undefined;
}

function speech(verb: "say" | "emote", words: string): Command {
  if (!words.trim()) throw new PlayerError(`Add some words. Try: ${VERBS[verb].example}`);
  return { verb, args: [words.trim()] };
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
  if (node.children.length) throw new PlayerError(`${verb} does not take a { } block. Try: ${shape.example}`);

  const args = node.args.map(String);
  if (args.length > shape.args.length) {
    throw new PlayerError(shape.args.length
      ? `That has too many words. Put names with spaces in quotes, such as: ${verb} ${JSON.stringify(args.slice(shape.args.length - 1).join(" "))}`
      : `${verb} takes nothing after it.`);
  }
  if (args.length < shape.args.length - (shape.optional ?? 0)) {
    throw new PlayerError(`${verb} needs ${shape.args.map((name) => `a ${name}`.replace(/^a ([aeiou])/, "an $1")).join(" and ")}. Try: ${shape.example}`);
  }
  const command: Command = { verb, args };
  for (const [name, value] of node.props) {
    if (name !== "nth" || !shape.nth) throw new PlayerError(`${verb} does not use ${name}=. Try: ${shape.example}`);
    command.nth = readNth(value);
  }
  return command;
}

function isVerb(word: string): word is Verb {
  return Object.hasOwn(VERBS, word);
}

function readNth(value: KdlValue): number {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  throw new PlayerError("nth= needs a whole number, such as nth=2.");
}
