import type { Surroundings } from "../engine/engine.ts";

/** Completes the last thing typed, as far as the choices agree. */
export function complete(line: string, { verbs, names }: Pick<Surroundings, "verbs" | "names">): string | undefined {
  const [, verb, gap, rest] = /^(\S+)(\s+)(.*)$/.exec(line) ?? [];
  if (verb === undefined) return extend("", line, verbs, (word) => word);
  return extend(`${verb}${gap}`, (rest ?? "").replace(/^"|"$/g, ""), names, quote);
}

function extend(before: string, typed: string, choices: string[], finish: (choice: string) => string): string | undefined {
  if (!typed) return undefined;
  const matches = choices.filter((choice) => choice.toLowerCase().startsWith(typed.toLowerCase()));
  const [first, second] = matches;
  if (first === undefined) return undefined;
  if (second === undefined) return `${before}${finish(first)} `;
  const shared = matches.reduce(sharedStart);
  return shared.length > typed.length ? `${before}${shared.includes(" ") ? '"' : ""}${shared}` : undefined;
}

function sharedStart(a: string, b: string): string {
  let length = 0;
  while (length < a.length && a[length]?.toLowerCase() === b[length]?.toLowerCase()) length += 1;
  return a.slice(0, length);
}

function quote(name: string): string {
  return /^[a-z][a-z0-9-]*$/i.test(name) ? name : JSON.stringify(name);
}
