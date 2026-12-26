import { NotFoundError, PlayerError } from "./command.ts";

export interface Named {
  id: string;
  name: string;
  aliases?: string[];
}

/**
 * Everything that a name could mean. An exact id wins, then a full name or
 * alias, then the start of any word in a name.
 */
export function matchNamed<Thing extends Named>(wanted: string, things: Thing[]): Thing[] {
  const word = fold(wanted);
  const tests: ((thing: Thing) => boolean)[] = [
    ({ id }) => id === word || id.slice(id.indexOf(":") + 1) === word,
    ({ name, aliases = [] }) => [name, ...aliases].some((known) => fold(known) === word),
    ({ name, aliases = [] }) => word !== "" && [name, ...aliases].some((known) => ` ${fold(known)}`.includes(` ${word}`)),
  ];
  return tests.map((test) => things.filter(test)).find((found) => found.length > 0) ?? [];
}

/** Finds the one thing that a player means. */
export function findNamed<Thing extends Named>(wanted: string, things: Thing[], nth?: number, whenMissing = `You see nothing called "${wanted}" here.`): Thing {
  const matches = matchNamed(wanted, things);
  if (nth !== undefined) {
    const chosen = matches[nth - 1];
    if (chosen) return chosen;
    if (matches.length) throw new PlayerError(`There are only ${matches.length} of those here.`);
  }
  const [first, second] = matches;
  if (!first) throw new NotFoundError(whenMissing);
  if (second) {
    const list = matches.map(({ name }, index) => `${name} (nth=${index + 1})`).join(", ");
    throw new PlayerError(`Which one do you mean? ${list}`);
  }
  return first;
}

export function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase().trim();
}

/** One name may use letters from one of these, so look-alike names cannot pass. */
const ALPHABETS = [
  /^\p{Script=Latin}+$/u, /^\p{Script=Greek}+$/u, /^\p{Script=Cyrillic}+$/u, /^\p{Script=Arabic}+$/u,
  /^\p{Script=Hebrew}+$/u, /^\p{Script=Devanagari}+$/u, /^\p{Script=Hangul}+$/u, /^\p{Script=Thai}+$/u,
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u,
];

export function checkCharacterName(typed: string): string {
  const name = typed.normalize("NFKC").trim().replace(/\s+/g, " ");
  const letters = name.replace(/[ '’-]/g, "");
  if ([...name].length < 2 || [...name].length > 24) throw new PlayerError("Choose a name of 2 to 24 letters.");
  if (!ALPHABETS.some((alphabet) => alphabet.test(letters)) || /^[ '’-]|[ '’-]$/.test(name)) {
    throw new PlayerError("Use letters from one alphabet, with spaces, hyphens or apostrophes between them.");
  }
  return name;
}

/** Joins lines, and removes control characters and marks that reverse or hide text. */
export function cleanSpeech(text: string): string {
  return text.replace(/\s+/g, " ").replace(/[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, "").trim();
}

/** True if the words hold the phrase as whole words, in any case. */
export function says(words: string, phrase: string): boolean {
  const tidy = (text: string): string => ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  return tidy(words).includes(tidy(phrase));
}
