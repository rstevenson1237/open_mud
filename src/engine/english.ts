// Turns plain English into strict commands. It knows only what the player can
// see, and asks whenever a sentence could mean more than one thing.
import { PlayerError, VERBS } from "./command.ts";
import type { Command, Verb } from "./command.ts";
import { fold, matchNamed, says } from "./names.ts";
import type { Named } from "./names.ts";
import { GESTURES, PHRASES } from "./phrases.ts";

/** What the player can name at the moment. */
export interface Sight {
  place: string;
  isVoid: boolean;
  exits: { name: string; /** Only once the player has been there. */ leadsTo?: string }[];
  /** The regions that can be entered from the void. */
  regions: Named[];
  /** Things that can be picked up. */
  loose: Named[];
  fixed: Named[];
  carried: Named[];
  people: Named[];
  /** Everyone who is playing, wherever they are. */
  players: Named[];
  /** Those whom the player has muted or blocked. */
  hidden: Named[];
  skills: Named[];
  recipes: Named[];
  /** The player's own characters. */
  mine: Named[];
  /** What a scene offers, in order. */
  choices: string[];
  /** Everything in the region, for somebody who may build there. */
  content: Named[];
}

/** What "it" and "them" stand for. */
export interface Mentions {
  thing?: string;
  person?: string;
}

export interface Option {
  name: string;
  command: Command;
}

/** Either something to do, or something to ask first. */
export type Reading = Command | Question;

export interface Question {
  options: Option[];
}

export const isQuestion = (reading: Reading): reading is Question => "options" in reading;

/** These lose something or give it away, so plain English always checks first. */
const ALWAYS_ASK: readonly Verb[] = ["remove", "discard", "undo", "publish"];
/** These accept several things at once, such as "take the key and the lamp". */
const TAKES_LISTS: readonly Verb[] = ["take", "drop", "give", "look", "go"];
const TAKES_EVERYTHING: readonly Verb[] = ["take", "drop"];
/** In these, words such as "not" belong to what is said. */
const HOLDS_SPEECH: readonly Verb[] = ["say", "emote", "ask", "help", "report"];

const MAX_OPTIONS = 6;
const MAX_CLAUSES = 10;
const MAX_WORDS = 60;

// Words

interface Word {
  text: string;
  start: number;
  end: number;
}

function wordsIn(raw: string): Word[] {
  return [...raw.matchAll(/[,;]|[.!?]+(?=\s|$)|(?:[^\s,;.!?"“”]|[.!?](?!\s|$|[.!?]))+/g)].map((match) => ({
    text: fold(match[0]).replace(/[‘’]/g, "'").replace(/^[&+]$/, "and"), start: match.index, end: match.index + match[0].length,
  }));
}

const isStop = ({ text }: Word): boolean => /^[;.!?]/.test(text);
const isSeparator = (word: Word): boolean => isStop(word) || [",", "and", "then"].includes(word.text);

const BEFORE = /^(?:please|now|ok|okay|so|well|just|then|quickly|slowly|carefully|quietly|i'll|i'd like to|i'd|i would like to|i will|i want to|i need to|i am going to|i'm going to|i|let me|let's|lets|let us|try to|attempt to|can you|could you|would you|will you|kindly|go and|you) (?=.)/;
const AFTER = / (?:please|right now|now|again|for me|quickly|slowly|carefully|closely|quietly|immediately|thanks|thank you|instead)$/;
const ASKING = /^(?:(?:should|can|could|may|might|how do|how can|how could|how would|how should) i|maybe|perhaps) (?=.)/;
const UNSURE = new Set(["not", "don't", "dont", "never", "unless", "if", "except", "without", "instead", "until", "or", "but", "won't", "can't", "cannot", "doesn't"]);

/** Removes the politeness around a request. */
function trim(words: Word[]): Word[] {
  let kept = words;
  for (;;) {
    const text = join(kept);
    const before = BEFORE.exec(text)?.[0].trim().split(" ").length ?? 0;
    const after = AFTER.exec(text)?.[0].trim().split(" ").length ?? 0;
    if (!before && !after) return kept;
    kept = kept.slice(before, after ? -after : undefined);
  }
}

const join = (words: Word[]): string => words.map(({ text }) => text).join(" ");

// Phrases

type Part = { slot: string } | { choices: Part[][] } | { word: string };

interface Phrase {
  verb: Verb;
  parts: Part[];
}

const PHRASE_LIST: Phrase[] = Object.entries(PHRASES).flatMap(([verb, phrases]) =>
  phrases.map((phrase) => ({ verb: verb as Verb, parts: readPhrase(phrase) })));

/** Every word that begins a phrase, for noticing a slip of the keyboard. */
const FIRST_WORDS = new Set(PHRASE_LIST.flatMap(({ parts }) => firstWords(parts)));

function readPhrase(phrase: string): Part[] {
  const tokens = phrase.match(/[()|]|\{\w+\}|[^\s()|{}]+/g) ?? [];
  let at = 0;
  const readParts = (): Part[] => {
    const parts: Part[] = [];
    for (; at < tokens.length && tokens[at] !== "|" && tokens[at] !== ")"; at += 1) {
      const token = tokens[at]!;
      if (token === "(") {
        const choices: Part[][] = [];
        do {
          at += 1;
          choices.push(readParts());
        } while (tokens[at] === "|");
        parts.push({ choices });
      } else parts.push(token.startsWith("{") ? { slot: token.slice(1, -1) } : { word: token });
    }
    return parts;
  };
  return readParts();
}

function firstWords([first]: Part[]): string[] {
  if (!first || "slot" in first) return [];
  return "word" in first ? [first.word] : first.choices.flatMap(firstWords);
}

type Slots = Map<string, Word[]>;

interface Match {
  verb: Verb;
  slots: Slots;
  /** How many words the phrase itself accounts for. */
  literal: number;
}

/** Every way that a phrase can account for all of the words. */
function* fit(parts: Part[], words: Word[], slots: Slots = new Map(), literal = 0): Generator<{ slots: Slots; literal: number }> {
  const [part, ...rest] = parts;
  if (!part) {
    if (!words.length) yield { slots, literal };
  } else if ("word" in part) {
    if (words[0]?.text === part.word) yield* fit(rest, words.slice(1), slots, literal + 1);
  } else if ("choices" in part) {
    for (const choice of part.choices) yield* fit([...choice, ...rest], words, slots, literal);
  } else if (part.slot === "whole") {
    yield* fit(rest, words, slots, literal);
  } else {
    // With nothing after it, a slot takes all the words that are left.
    for (let length = rest.length ? 1 : Math.max(1, words.length); length <= words.length; length += 1) {
      yield* fit(rest, words.slice(length), new Map(slots).set(part.slot, words.slice(0, length)), literal);
    }
  }
}

function matchesOf(words: Word[]): Match[] {
  return PHRASE_LIST.flatMap(({ verb, parts }) => [...fit(parts, words)].map((found) => ({ verb, ...found })));
}

// Clauses

/**
 * Splits a sentence into requests. Words after "and" begin a new one only if
 * they start with something to do, so "take the key and the lamp" stays whole.
 */
export function clausesOf(line: string, sight: Sight): string[] {
  const words = wordsIn(line);
  if (words.length > MAX_WORDS) throw notUnderstood(line);
  const clauses: string[] = [];
  let start = 0;
  const close = (end: number): void => {
    const first = words[start];
    const last = words[end - 1];
    if (first && last && end > start) clauses.push(line.slice(first.start, last.end));
  };
  for (let at = 0; at < words.length; at += 1) {
    if (at === start && isSpeech(words.slice(at))) {
      close(words.length);
      start = words.length;
      break;
    }
    const word = words[at]!;
    if (!isSeparator(word)) continue;
    let next = at + 1;
    while (words[next] && isSeparator(words[next]!)) next += 1;
    const isNew = isStop(word) || next >= words.length || at === start || beginsRequest(words.slice(next), sight, words.slice(start, at));
    const isAddressing = word.text === "," && resolve(words.slice(start, at), sight.people).found.length > 0;
    if (isNew && !isAddressing) {
      close(at);
      start = next;
    }
    at = next - 1;
  }
  close(words.length);
  if (!clauses.length || clauses.length > MAX_CLAUSES) throw notUnderstood(line);
  // Nothing begins until every part makes some sense.
  for (const clause of clauses.slice(1)) checkSense(clause, sight);
  return clauses;
}

function checkSense(clause: string, sight: Sight): void {
  const words = wordsIn(clause);
  const matches = matchesOf(trim(words));
  if (!matches.some(({ verb }) => HOLDS_SPEECH.includes(verb) && verb !== "emote")) refuseUnsure(words);
  if (!beginsRequest(words, sight, []) && !mendFirstWord(words)) throw notUnderstood(clause);
}

function refuseUnsure(words: Word[]): void {
  if (!words.some(({ text }) => UNSURE.has(text))) return;
  throw new PlayerError('I follow plain requests only, not ones with words such as "not", "or", "if" and "except". Nothing was done.');
}

function isSpeech(words: Word[]): boolean {
  return ["say", "shout", "yell", "scream", "announce", "exclaim", "tell", "hello", "hi", "hey", "goodbye", "bye", "farewell", "thanks", "report"].includes(trim(words)[0]?.text ?? "");
}

function beginsRequest(words: Word[], sight: Sight, before: Word[]): boolean {
  const end = words.findIndex(isSeparator);
  const next = trim(end === -1 ? words : words.slice(0, end));
  if (UNSURE.has(next[0]?.text ?? "")) return true;
  return matchesOf(next).some(({ verb, slots, literal }) => literal > 0 || (verb === "emote" && gesture(slots.get("action") ?? []) !== undefined))
    || isSpeech(words) || (COMPASS.test(join(next)) && !gesture(before)) || findExits(join(next), sight).length > 0;
}

// Reading

/** How sure a reading is, from best to worst. */
const CLEAR = 0, SEVERAL = 1, GUESS = 2, MISSING = 3;

interface Resolved {
  sureness: number;
  readings: Reading[];
  /** What to say when nothing fits. */
  complaint?: string;
}

interface Found {
  found: Named[];
  sureness: number;
  complaint?: string;
}

/**
 * Reads one request. `isFollowOn` is true when an earlier part of the same
 * line has been carried out, so that "it" is beyond doubt.
 */
export function readClause(raw: string, sight: Sight, mentions: Mentions, isFollowOn: boolean): Reading[] {
  const words = wordsIn(raw).filter((word) => !isStop(word));
  const asking = ASKING.exec(join(words));
  const direct = best(raw, words, sight, mentions);
  if (asking && !(direct && direct.sureness === CLEAR)) {
    return mustAsk(readRequest(raw, words.slice(asking[0].trim().split(" ").length), sight, mentions, isFollowOn));
  }
  return readRequest(raw, words, sight, mentions, isFollowOn);
}

function readRequest(raw: string, words: Word[], sight: Sight, mentions: Mentions, isFollowOn: boolean): Reading[] {
  const chosen = best(raw, words, sight, mentions);
  if (!chosen || chosen.sureness === MISSING || !HOLDS_SPEECH.includes(chosen.verb)) refuseUnsure(words);
  if (!chosen || chosen.sureness === MISSING) {
    const mended = mendFirstWord(words);
    const retry = mended && best(raw, mended, sight, mentions);
    if (retry && retry.sureness < MISSING) return mustAsk(retry.readings);
    throw chosen?.complaint && chosen.literal ? new PlayerError(chosen.complaint) : notUnderstood(raw);
  }
  const isPointing = chosen.verb === "give" && !isFollowOn && PRONOUNS.has(join(chosen.slots.get("item") ?? []));
  return ALWAYS_ASK.includes(chosen.verb) || isPointing ? mustAsk(chosen.readings) : chosen.readings;
}

/** The surest reading. Between equals, the phrase that explains more words wins. */
function best(raw: string, words: Word[], sight: Sight, mentions: Mentions): (Match & Resolved) | undefined {
  const trimmed = trim(words);
  // Speech keeps the words that a request can do without.
  const matches = trimmed.length < words.length
    ? [...matchesOf(trimmed), ...matchesOf(words)].sort((a, b) => Number(HOLDS_SPEECH.includes(b.verb)) - Number(HOLDS_SPEECH.includes(a.verb)))
    : matchesOf(words);
  let chosen: (Match & Resolved) | undefined;
  for (const match of matches) {
    const resolved = toReadings(match, raw, sight, mentions);
    // "take" can mean an exit too, but a complaint about exits would puzzle.
    const isBetter = !chosen || resolved.sureness < chosen.sureness || (resolved.sureness === chosen.sureness
      && (match.literal > chosen.literal || (resolved.sureness === MISSING && chosen.verb === "go" && match.literal === chosen.literal)));
    if (isBetter) chosen = { ...match, ...resolved };
  }
  return chosen;
}

function mustAsk(readings: Reading[]): Reading[] {
  if (readings.some(isQuestion)) return readings;
  if (readings.length > 1) throw new PlayerError("Ask for one of those at a time.");
  return (readings as Command[]).map((command) => ({ options: [{ name: writeWords(command), command }] }));
}

const writeWords = ({ verb, args }: Command): string => [verb, ...args].join(" ");

function notUnderstood(line: string): PlayerError {
  const first = wordsIn(line)[0]?.text ?? "";
  const example = Object.hasOwn(VERBS, first) ? VERBS[first as Verb].example : "look around";
  return new PlayerError(`I did not understand that. Try: ${example}. Type help for everything you can do.`);
}

/** Works out the command for a phrase that fits. */
function toReadings({ verb, slots }: Match, raw: string, sight: Sight, mentions: Mentions): Resolved {
  if (verb === "say") {
    const words = slots.get("words");
    return clear({ verb, args: [words ? sliceOf(raw, words, true) : raw.trim()], fields: [] });
  }
  if (verb === "emote") {
    const words = slots.get("action") ?? [];
    const action = gesture(words);
    const rest = words.length > 1 ? ` ${sliceOf(raw, words.slice(1))}` : "";
    return action ? clear({ verb, args: [action + rest], fields: [] }) : missing();
  }
  if (slots.has("place") && !isHere(join(slots.get("place")!), sight)) return missing();
  if (verb === "go" && !slots.has("exit")) return leave(sight);
  if (verb === "create") {
    // Elsewhere the same command would build one of the world's own characters.
    const name = sliceOf(raw, slots.get("name") ?? []);
    return sight.isVoid ? clear({ verb, args: ["character", name], fields: [] }) : missing("New characters begin in the void. Type void to go there.");
  }

  const shape: { args: readonly string[]; text?: { name: string } } = VERBS[verb];
  const main = shape.args[0];
  const mainSlot = main === "thing" && slots.has("content") ? "content" : main;
  const textWords = shape.text && slots.get(shape.text.name);
  const text = textWords && shape.text ? find(verb, shape.text.name, raw, textWords, sight, mentions) : undefined;
  if (text?.sureness === MISSING) return missing(text.complaint);
  if (mainSlot === undefined || !slots.has(mainSlot)) return clear({ verb, args: [], fields: [] });

  const parts = partsOf(verb, mainSlot, raw, slots.get(mainSlot)!, sight, mentions);
  const lost = parts.find(({ sureness }) => sureness === MISSING);
  if (lost || !parts.length) return missing(lost?.complaint ?? "There is nothing here for that.");
  if (text && parts.some(({ found }) => found.some(({ id }) => id === text.found[0]?.id))) return missing(`I am not sure what to do with the ${text.found[0]?.name}.`);
  const readings = parts.map(({ found, sureness }) => combine(verb, found, sureness, text));
  return { sureness: Math.max(...parts.map(({ sureness }) => sureness), text?.sureness ?? CLEAR), readings };
}

const clear = (command: Command): Resolved => ({ sureness: CLEAR, readings: [command] });
const missing = (complaint?: string): Resolved => ({ sureness: MISSING, readings: [], ...(complaint !== undefined && { complaint }) });

/** One command for each pair of things that could be meant. */
function combine(verb: Verb, found: Named[], sureness: number, text: Found | undefined): Reading {
  const options = found.flatMap((thing) => (text?.found ?? [undefined]).map((other): Option => {
    const command: Command = { verb, args: [thing.id], fields: [], ...(other && { text: other.id }) };
    const names = [...(found.length > 1 || !text ? [thing.name] : []), ...(text && text.found.length > 1 ? [other!.name] : [])];
    return { name: names.join(" and ") || thing.name, command };
  }));
  const [first] = options;
  return options.length === 1 && sureness === CLEAR && (text?.sureness ?? CLEAR) === CLEAR ? first!.command : { options: options.slice(0, MAX_OPTIONS) };
}

/** What a list such as "the key, the lamp and the rope" names, or the one thing. */
function partsOf(verb: Verb, slot: string, raw: string, words: Word[], sight: Sight, mentions: Mentions): Found[] {
  if (TAKES_EVERYTHING.includes(verb) && /^(?:everything|all|all of it|it all|all of them|them all|(?:everything|all) (?:here|i have|i am carrying|i'm carrying)|all (?:of |)(?:my|the) (?:things|stuff|items))$/.test(join(words))) {
    const all = verb === "take" ? sight.loose : sight.carried;
    return all.map((thing) => ({ found: [refer(thing, all)], sureness: CLEAR }));
  }
  const whole = find(verb, slot, raw, words, sight, mentions);
  if (whole.sureness === CLEAR || !TAKES_LISTS.includes(verb) || !words.some(isSeparator)) return [whole];
  // A name can hold "and", so the longest name that is known is taken first.
  const parts: Found[] = [];
  for (let start = 0; start < words.length; start += 1) {
    if (isSeparator(words[start]!)) continue;
    const ends = [...words.keys(), words.length].filter((end) => end > start && (end === words.length || isSeparator(words[end]!))).reverse();
    const tries = ends.map((end) => ({ end, ...find(verb, slot, raw, words.slice(start, end), sight, mentions) }));
    const chosen = tries.find(({ sureness }) => sureness === CLEAR) ?? tries.at(-1)!;
    parts.push(chosen);
    start = chosen.end;
  }
  return parts;
}

// Slots

const PRONOUNS = new Set(["it", "that", "this", "them", "him", "her"]);
const DETERMINER = /^(?:(?:both|the|a|an|my|some|that|this|these|those|his|her|their|its|your|of|any) )+(?=.)/;
const WHEREABOUTS = / (?:here|there|over there|(?:from|on|off) the (?:ground|floor))$/;

function nameIn(text: string): string {
  return text.replace(WHEREABOUTS, "").replace(DETERMINER, "").replace(/^(?:lock|top|side|front|back|inside|bottom) (?:of|on) (?:the )?(?=.)/, "").replace(/(?<=.) one$/, "");
}

/** The same words with the player's own capitals. */
function asTyped(raw: string, name: string): string {
  const at = raw.toLowerCase().indexOf(name);
  return at === -1 ? name : raw.slice(at, at + name.length);
}

/** What the words in a slot stand for. The id of each result is what the command will say. */
function find(verb: Verb, slot: string, raw: string, words: Word[], sight: Sight, mentions: Mentions): Found {
  const text = join(words);
  switch (slot) {
    case "about": {
      const topic = sliceOf(raw, words);
      const [determiner = ""] = DETERMINER.exec(text) ?? [];
      return sure(topic.split(/\s+/).slice(determiner.trim() ? determiner.trim().split(" ").length : 0).join(" "));
    }
    case "exit": {
      const names = sight.isVoid ? [] : findExits(text, sight);
      if (names.length) return { found: names.map((name) => ({ id: name, name })), sureness: names.length > 1 ? SEVERAL : CLEAR };
      if (sight.isVoid) return resolve(words, sight.regions, (region) => region.id);
      return { found: [], sureness: MISSING, complaint: `There is no exit called "${asTyped(raw, nameIn(text))}" here.` };
    }
    case "number": {
      const number = numberIn(text, sight.choices);
      return number === undefined ? { found: [], sureness: MISSING } : sure(String(number));
    }
    case "length": {
      const [, count, unit] = /^(\d{1,4}) ?(s|m|h)(?:ec|econd|in|inute|our)?s?$/.exec(text) ?? [];
      return count ? sure(count + unit) : { found: [], sureness: MISSING };
    }
  }
  const pool = poolFor(verb, slot, sight);
  if (PRONOUNS.has(text)) return pointed(text, pool, mentions);
  const result = resolve(words, pool);
  if (result.sureness < MISSING) return result;
  return { ...result, complaint: complain(slot, asTyped(raw, nameIn(text)), verb, sight) };
}

function sure(id: string): Found {
  return { found: [{ id, name: id }], sureness: CLEAR };
}

function poolFor(verb: Verb, slot: string, sight: Sight): Named[] {
  const { loose, fixed, carried, people } = sight;
  switch (slot) {
    case "item":
      if (verb === "take") return [...loose, ...fixed];
      return verb === "use" ? [...carried, ...loose, ...fixed] : carried;
    case "thing":
    case "on": return [...loose, ...fixed, ...carried, ...people];
    case "character": return verb === "play" ? sight.mine : people;
    case "player": return verb === "unmute" || verb === "unblock" ? sight.hidden : sight.players;
    case "to": return people;
    case "with": return sight.skills;
    case "recipe": return sight.recipes;
    case "content": return sight.content;
    default: throw new Error(`Nothing says what {${slot}} means in a phrase for "${verb}".`);
  }
}

function pointed(word: string, pool: Named[], { thing, person }: Mentions): Found {
  const wanted = word === "him" || word === "her" ? [person] : word === "them" ? [person, thing] : [thing, person];
  const found = wanted.map((id) => pool.find((one) => one.id === id)).find((one) => one !== undefined);
  if (!found) return { found: [], sureness: MISSING, complaint: `I am not sure what you mean by "${word}".` };
  return { found: [refer(found, pool)], sureness: CLEAR };
}

function complain(slot: string, name: string, verb: Verb, sight: Sight): string {
  if (slot === "player") return `There is no player called "${name}" in the world now. If they have left, give their full name in quotes.`;
  if (slot === "recipe") return `You know no recipe called "${name}" here. Type recipes for a list.`;
  if (slot === "with") return `You know no skill called "${name}" here.`;
  if (slot === "item" && verb === "take" && matchNamed(name, sight.carried).length) return "You already have that.";
  if (slot === "item" && (verb === "drop" || verb === "give")) return `You are not carrying anything called "${name}".`;
  return `You see nothing called "${name}" here.`;
}

/** Finds what a name could mean, and what else it might be if nothing fits. */
function resolve(words: Word[], pool: Named[], say: (thing: Named) => string = (thing) => refer(thing, pool).id): Found {
  const name = nameIn(join(words));
  const toResult = (things: Named[], sureness: number): Found => ({ found: things.map((thing) => ({ id: say(thing), name: thing.name })), sureness });
  // One or two letters could be the start of anything.
  const matches = matchNamed(name, pool).filter((thing) => name.length > 2 || [thing.name, ...(thing.aliases ?? [])].some((known) => fold(known) === name));
  if (matches.length) {
    const isAlike = matches.every((thing) => thing.name === matches[0]!.name);
    return isAlike ? toResult(matches.slice(0, 1), CLEAR) : toResult(matches, SEVERAL);
  }
  const guesses = name ? pool.filter((thing) => isNearly(name, thing)) : [];
  return guesses.length ? toResult(guesses, GUESS) : { found: [], sureness: MISSING };
}

/** True for a slip of the keyboard, a name with a word too many, or what kind of thing it is. */
function isNearly(name: string, { name: full, aliases = [], tags = [] }: Named & { tags?: string[] }): boolean {
  const typed = name.split(" ");
  const known = [full, ...aliases, ...tags].flatMap((one) => fold(one).split(/[\s'-]+/)).filter((word) => word.length > 2 && word !== "the" && word !== "and");
  return typed.length <= 4 && known.some((word) => typed.some((other) => other === word || isSlip(other, word)));
}

/**
 * True if one letter is wrong, missing, extra or swapped with the next. The
 * first letter is seldom wrong, and short words are too easily mistaken.
 */
function isSlip(typed: string, word: string): boolean {
  if (typed === word || typed[0] !== word[0] || Math.min(typed.length, word.length) < 4 || Math.abs(typed.length - word.length) > 1) return false;
  let start = 0;
  while (start < typed.length && typed[start] === word[start]) start += 1;
  const [a, b] = [typed.slice(start), word.slice(start)];
  return a.slice(1) === b.slice(1) || a === b.slice(1) || a.slice(1) === b
    || (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2));
}

function mendFirstWord(words: Word[]): Word[] | undefined {
  const [first, ...rest] = trim(words);
  const meant = first && [...FIRST_WORDS].find((word) => isSlip(first.text, word));
  return meant ? [{ ...first, text: meant }, ...rest] : undefined;
}

/** The shortest way to name something that the strict command line will not mistake. */
export function refer(thing: Named, pool: Named[]): Named {
  const isClear = matchNamed(thing.name, pool).length === 1;
  return { id: isClear ? thing.name : thing.id.slice(thing.id.indexOf(":") + 1), name: thing.name };
}

// Places and numbers

const COMPASS = /^(?:north|south|east|west|up|down|in|out|fore|aft|port|starboard)$/;
const DIRECTIONS: Record<string, string> = {
  n: "north", s: "south", e: "east", w: "west", u: "up", d: "down", upstairs: "up", downstairs: "down", upwards: "up", downwards: "down", inside: "in", outside: "out",
  northwards: "north", southwards: "south", eastwards: "east", westwards: "west",
};

function findExits(text: string, { exits }: Sight): string[] {
  const name = nameIn(text).replace(/^(?:up|down|over|on|out|back|along) (?:the )?(?=(?:north|south|east|west)\b)/, "").replace(/(?<=.) (?:exit|door|gate|way|path|road|stairs|portal)$/, "");
  const [first = "", second] = name.split(" ");
  const stairs = ["up", "down"].find((way) => exits.some((exit) => exit.name === way));
  if (/^(?:the )?(?:stairs|ladder|steps|staircase)$/.test(text) && stairs) return [stairs];
  const direction = second === undefined || second === "to" ? (DIRECTIONS[first] ?? first) : name;
  const exact = exits.find((exit) => exit.name === direction || exit.name === name.replaceAll(" ", "-"));
  if (exact) return [exact.name];
  const known = exits.flatMap((exit) => (exit.leadsTo === undefined ? [] : [{ id: exit.name, name: exit.leadsTo }]));
  return name.length > 2 ? matchNamed(name.replace(/^to (?:the )?/, ""), known).map(({ id }) => id) : [];
}

function leave({ exits, isVoid }: Sight): Resolved {
  if (isVoid || !exits.length) return missing("There is no obvious way out. Type void to leave.");
  const options = exits.map(({ name }) => ({ name, command: { verb: "go" as const, args: [name], fields: [] } }));
  return options.length === 1 ? clear(options[0]!.command) : { sureness: SEVERAL, readings: [{ options }] };
}

function isHere(text: string, { place }: Sight): boolean {
  return /^(?:here|(?:this|the) (?:place|room|building|area))$/.test(text) || (nameIn(text).length > 2 && matchNamed(nameIn(text), [{ id: "", name: place }]).length > 0);
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];

function numberIn(text: string, choices: string[]): number | undefined {
  if (/^\d{1,2}$/.test(text)) return Number(text);
  if (!choices.length) return undefined;
  const [, word = ""] = /^(?:the )?(\w+)(?: one| option| choice)?$/.exec(text) ?? [];
  const ordinal = ORDINALS.indexOf(word) + 1;
  if (ordinal) return ordinal;
  const isSame = (choice: string): boolean => says(choice, text) && says(text, choice);
  return choices.findIndex(isSame) + 1 || undefined;
}

/** "wave" as others see it: "waves". */
function gesture([first]: Word[]): string | undefined {
  if (!first || !GESTURES.has(first.text)) return undefined;
  if (/[^aeiou]y$/.test(first.text)) return first.text.replace(/y$/, "ies");
  return first.text + (/(?:s|x|ch|sh)$/.test(first.text) ? "es" : "s");
}

/** The player's own words, with their capitals. */
function sliceOf(raw: string, words: Word[], toTheEnd = false): string {
  const first = words[0];
  if (!first) return "";
  return raw.slice(first.start, toTheEnd ? undefined : words.at(-1)!.end).trim();
}

// Answers

/** What a reply to a question chooses. Undefined means that it is not a reply at all. */
export function readAnswer({ options }: Question, line: string): Command | "no" | undefined {
  const text = join(wordsIn(line).filter((word) => !isStop(word)));
  if (/^(?:no|nope|no thanks|cancel|never mind|nevermind|neither|none|none of them|stop)$/.test(text)) return "no";
  const [only] = options;
  if (options.length === 1) return /^(?:y|yes|yeah|yep|yes please|ok|okay|sure|do it|i do)$/.test(text) ? only!.command : undefined;
  const number = numberIn(text, options.map(({ name }) => name));
  if (number !== undefined) return options[number - 1]?.command;
  const chosen = matchNamed(nameIn(text), options.map(({ name, command }, index) => ({ id: String(index), name, command })));
  return chosen.length === 1 ? chosen[0]!.command : undefined;
}
