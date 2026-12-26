// Conditions that authors write, such as: actor.memory.trust and time.hour >= 20
// The engine reads them itself. They are never run as JavaScript.
import { SLUG } from "./fields.ts";
import { isPool, isStat } from "./rules.ts";

export type Value = string | number | boolean | null;
export type Scope = "self" | "actor" | "region";
type Comparison = "==" | "!=" | "<" | "<=" | ">" | ">=";

export type Expression =
  | { type: "value"; value: Value }
  | { type: "name"; path: string }
  | { type: "has"; scope: "self" | "actor"; id: string }
  | { type: "here"; id: string }
  | { type: "not"; of: Expression }
  | { type: "and" | "or" | Comparison; left: Expression; right: Expression };

/** What an expression can find out about the world. */
export interface Facts {
  read(path: string): Value;
  has(scope: "self" | "actor", id: string): boolean;
  isHere(id: string): boolean;
}

/** A mistake in how an expression is written. */
export class ExpressionError extends Error {}

const MAX_LENGTH = 500;
const TOKEN = /\s*(?:(?<number>-?\d+(?:\.\d+)?)|'(?<text>[^']*)'|(?<word>[a-z][a-z0-9-]*(?:[.:][a-z][a-z0-9-]*)*)|(?<sign>==|!=|<=|>=|[<>()]))/y;
const COMPARISONS: readonly string[] = ["==", "!=", "<", "<=", ">", ">="];
const PLAIN_NAMES = ["actor.name", "self.name", "region.name", "time.hour", "time.part", "words"];

interface Token {
  type: "number" | "text" | "word" | "sign";
  text: string;
}

export function readExpression(source: string): Expression {
  if (source.length > MAX_LENGTH) throw new ExpressionError(`Keep a condition under ${MAX_LENGTH} characters.`);
  const reader = new Reader(split(source));
  return reader.readAll();
}

/** Reads actor.memory.trust as whose memory it is and the name in it. */
export function readMemoryPath(path: string): { scope: Scope; name: string } | undefined {
  const [scope, memory, name, extra] = path.split(".");
  const isScope = scope === "self" || scope === "actor" || scope === "region";
  return isScope && memory === "memory" && name && SLUG.test(name) && extra === undefined ? { scope, name } : undefined;
}

/** Reads actor.skill.swords, actor.stat.physical.power or actor.health. */
export function readSheetPath(path: string): { scope: "self" | "actor"; type: "skill" | "stat" | "pool"; name: string } | undefined {
  const [, scope, rest = ""] = /^(self|actor)\.(.+)$/.exec(path) ?? [];
  if (scope !== "self" && scope !== "actor") return undefined;
  const [type, ...names] = rest.split(".");
  const name = names.join(".");
  if (type === "skill" && names.length === 1) return { scope, type, name };
  if (type === "stat" && isStat(name)) return { scope, type, name };
  return isPool(rest) ? { scope, type: "pool", name: rest } : undefined;
}

function split(source: string): Token[] {
  const tokens: Token[] = [];
  let position = 0;
  while (source.slice(position).trim()) {
    TOKEN.lastIndex = position;
    const match = TOKEN.exec(source);
    if (!match) throw new ExpressionError(`I could not read "${source.slice(position).trim()}". Put text in 'single quotes'.`);
    const [type, text] = Object.entries(match.groups ?? {}).find(([, found]) => found !== undefined)!;
    tokens.push({ type: type as Token["type"], text: text! });
    position = TOKEN.lastIndex;
  }
  return tokens;
}

class Reader {
  private readonly tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  readAll(): Expression {
    const found = this.readOr();
    if (this.tokens[0]) throw new ExpressionError(`"${this.tokens[0].text}" is not expected there.`);
    return found;
  }

  private readOr(): Expression {
    let left = this.readAnd();
    while (this.accept("or")) left = { type: "or", left, right: this.readAnd() };
    return left;
  }

  private readAnd(): Expression {
    let left = this.readNot();
    while (this.accept("and")) left = { type: "and", left, right: this.readNot() };
    return left;
  }

  private readNot(): Expression {
    return this.accept("not") ? { type: "not", of: this.readNot() } : this.readComparison();
  }

  private readComparison(): Expression {
    const left = this.readTerm();
    const next = this.tokens[0];
    if (next?.type !== "sign" || !COMPARISONS.includes(next.text)) return left;
    this.tokens.shift();
    return { type: next.text as Comparison, left, right: this.readTerm() };
  }

  private readTerm(): Expression {
    const token = this.tokens.shift();
    if (!token) throw new ExpressionError("The condition ends too soon.");
    const { type, text } = token;
    if (type === "number") return { type: "value", value: Number(text) };
    if (type === "text") return { type: "value", value: text };
    if (type === "word") return this.readWord(text);
    if (text !== "(") throw new ExpressionError(`"${text}" is not expected there.`);
    const inside = this.readOr();
    this.expect(")");
    return inside;
  }

  private readWord(word: string): Expression {
    if (word === "true" || word === "false") return { type: "value", value: word === "true" };
    if (word === "here") return { type: "here", id: this.readId() };
    if (word === "actor.has" || word === "self.has") return { type: "has", scope: word === "actor.has" ? "actor" : "self", id: this.readId() };
    if (PLAIN_NAMES.includes(word) || readMemoryPath(word) || readSheetPath(word)) return { type: "name", path: word };
    throw new ExpressionError(`"${word}" is not something a condition can ask about. Use ${PLAIN_NAMES.join(", ")}, actor.memory.something, actor.skill.something, actor.stat.physical.power, actor.health, actor.focus, actor.composure, actor.has(item) or here(character).`);
  }

  private readId(): string {
    this.expect("(");
    const token = this.tokens.shift();
    if (token?.type !== "word") throw new ExpressionError("Put an id in the brackets, such as actor.has(brass-key).");
    this.expect(")");
    return token.text;
  }

  private accept(word: string): boolean {
    if (this.tokens[0]?.type !== "word" || this.tokens[0].text !== word) return false;
    this.tokens.shift();
    return true;
  }

  private expect(sign: string): void {
    if (this.tokens.shift()?.text !== sign) throw new ExpressionError(`A "${sign}" is missing.`);
  }
}

export function evaluate(expression: Expression, facts: Facts): Value {
  switch (expression.type) {
    case "value": return expression.value;
    case "name": return facts.read(expression.path);
    case "has": return facts.has(expression.scope, expression.id);
    case "here": return facts.isHere(expression.id);
    case "not": return !evaluate(expression.of, facts);
    case "and": return evaluate(expression.left, facts) && evaluate(expression.right, facts);
    case "or": return evaluate(expression.left, facts) || evaluate(expression.right, facts);
    default: return compare(expression.type, evaluate(expression.left, facts), evaluate(expression.right, facts));
  }
}

/** Anything unset counts as 0 beside a number. */
function compare(sign: Comparison, left: Value, right: Value): boolean {
  if (sign === "==") return left === right;
  if (sign === "!=") return left !== right;
  const [a, b] = [left ?? 0, right ?? 0];
  if (typeof a !== "number" || typeof b !== "number") return false;
  if (sign === "<") return a < b;
  if (sign === "<=") return a <= b;
  return sign === ">" ? a > b : a >= b;
}

/** Every id that an expression mentions, with the kind of thing it must be. */
export function idsIn(expression: Expression): { id: string; kind: "item" | "character" | "skill" }[] {
  switch (expression.type) {
    case "has": return [{ id: expression.id, kind: "item" }];
    case "here": return [{ id: expression.id, kind: "character" }];
    case "not": return idsIn(expression.of);
    case "name": {
      const sheet = readSheetPath(expression.path);
      return sheet?.type === "skill" ? [{ id: sheet.name, kind: "skill" }] : [];
    }
    case "value": return [];
    default: return [...idsIn(expression.left), ...idsIn(expression.right)];
  }
}

/** What each name in an expression stood for, to explain an answer. */
export function explain(expression: Expression, facts: Facts): string {
  const found = new Set<string>();
  const visit = (part: Expression): void => {
    if (part.type === "name") found.add(`${part.path} is ${show(facts.read(part.path))}`);
    else if (part.type === "has") found.add(`${part.scope}.has(${part.id}) is ${facts.has(part.scope, part.id)}`);
    else if (part.type === "here") found.add(`here(${part.id}) is ${facts.isHere(part.id)}`);
    else if (part.type === "not") visit(part.of);
    else if (part.type !== "value") [part.left, part.right].forEach(visit);
  };
  visit(expression);
  return [...found].join(", ");
}

const show = (value: Value): string => (value === null ? "not set" : typeof value === "string" ? `'${value}'` : String(value));

const BLANK = /\{([a-z][^{}\n]*)\}/g;

/** The expressions that a text names in braces, such as {actor.name}. */
export function blanksIn(text: string): string[] {
  return [...text.matchAll(BLANK)].map(([, inside]) => inside!);
}

/** `write` can change how each value is put in. */
export function fillBlanks(text: string, facts: Facts, write = (value: string): string => value): string {
  return text.replace(BLANK, (_, inside: string) => write(String(evaluate(readExpression(inside), facts) ?? "")));
}
