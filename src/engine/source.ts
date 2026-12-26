// Edits a pack's Markdown file. Only the lines that must change do change, so
// an author's notes, comments and spacing survive.
import { PlayerError } from "./command.ts";
import { readKdl, writeKdl } from "./kdl.ts";
import type { KdlNode, KdlProblem } from "./kdl.ts";
import { findKdlBlocks } from "./markdown.ts";

/** Fields whose values are lists, which a change can add to or remove from. */
const LISTS = new Set(["alias", "tags"]);
/** Fields that may repeat, told apart by their first value. */
const REPEATED = new Set(["exit", "choice", "discovery"]);
/** Fields that may repeat, told apart by everything before their { }. */
const TRIGGERS = new Set(["when", "before", "needs"]);

interface Definition {
  node: KdlNode;
  /** Offset of its block in the file, when the block can be edited in place. */
  blockStart: number | undefined;
  firstLine: number;
}

/** Problems that make the file unreadable, with lines counted in the file. */
export function unreadableParts(file: string): KdlProblem[] {
  return findKdlBlocks(file).flatMap(({ text, firstLine }) => {
    const result = readKdl(text);
    return "problems" in result ? result.problems.map(({ line, message }) => ({ line: line + firstLine - 1, message })) : [];
  });
}

export function definedIds(file: string): string[] {
  return readDefinitions(file).slice(1).map(({ node }) => idOf(node));
}

/** The text of one definition, exactly as its author wrote it. */
export function definitionText(file: string, id: string): string {
  const { start, end } = locate(file, id);
  return file.slice(start, end);
}

export function addDefinition(file: string, node: KdlNode): string {
  const id = idOf(node);
  if (definedIds(file).includes(id)) throw new PlayerError(`"${id}" already exists here. Use change ${id} instead.`);
  const eol = lineEnding(file);
  const gap = file.endsWith("\n") ? eol : eol + eol;
  const edited = `${file}${gap}\`\`\`kdl${eol}${withEnding(writeKdl(node), eol)}${eol}\`\`\`${eol}`;
  return verified(edited, [...readNodes(file), node]);
}

export function removeDefinition(file: string, id: string): string {
  const { start, end } = locate(file, id);
  return verified(cut(file, start, end), readNodes(file).filter((node, index) => index === 0 || idOf(node) !== id));
}

/** Swaps in text that an author wrote, unchanged. */
export function replaceDefinition(file: string, id: string, text: string): string {
  const { node, start, end } = locate(file, id);
  const result = readKdl(text);
  const written = "nodes" in result ? result.nodes : [];
  const [replacement] = written;
  if (written.length !== 1 || !replacement || replacement.name !== node.name || idOf(replacement) !== id) {
    throw new PlayerError(`Keep this as one ${node.name} with the id ${id}. Ids never change.`);
  }
  return verified(file.slice(0, start) + text.trim() + file.slice(end), swap(file, id, replacement));
}

/** Applies the fields of a change, one after another. */
export function changeDefinition(file: string, id: string, fields: KdlNode[]): string {
  return fields.reduce((text, field) => changeField(text, id, field), file);
}

function changeField(file: string, id: string, field: KdlNode): string {
  const { node, start, end, blockStart } = locate(file, id);
  const isRepeated = REPEATED.has(field.name) || TRIGGERS.has(field.name);
  const isRemoval = field.args.at(-1) === null;
  const [wanted] = isRemoval ? field.args.slice(0, -1) : field.args;
  const current = node.children.find((child) => child.name === field.name && (!isRepeated || child.args[0] === wanted)
    && (!TRIGGERS.has(field.name) || sameProperties(child, field)));

  if (isRemoval) {
    const label = isRepeated ? `${field.name} ${String(field.args[0])}` : field.name;
    if (!current) throw new PlayerError(`${id} has no ${label} to remove.`);
    const children = node.children.filter((child) => child !== current);
    return verified(cut(file, blockStart + current.start, blockStart + current.end), swap(file, id, { ...node, children }));
  }

  const replacement = LISTS.has(field.name) ? changeList(field, current) : field;
  if (current) {
    const from = blockStart + current.start;
    const text = withEnding(writeKdl(replacement, indentBefore(file, from)).trimStart(), lineEnding(file));
    const children = node.children.map((child) => (child === current ? replacement : child));
    return verified(file.slice(0, from) + text + file.slice(blockStart + current.end), swap(file, id, { ...node, children }));
  }
  const text = insertField(file, start, end, replacement);
  return verified(text, swap(file, id, { ...node, children: [...node.children, replacement] }));
}

function sameProperties(a: KdlNode, b: KdlNode): boolean {
  return a.props.size === b.props.size && [...a.props].every(([name, value]) => b.props.get(name) === value);
}

function changeList(field: KdlNode, current: KdlNode | undefined): KdlNode {
  if (!field.children.length) return field;
  let args = [...(current?.args ?? [])];
  for (const step of field.children) {
    if (step.name === "add") args.push(...step.args.filter((word) => !args.includes(word)));
    else if (step.name === "remove") args = args.filter((word) => !step.args.includes(word));
    else throw new PlayerError(`${field.name} { } takes add and remove, such as: ${field.name} { add old; remove new }`);
  }
  return { ...field, args, children: [] };
}

function insertField(file: string, start: number, end: number, field: KdlNode): string {
  const eol = lineEnding(file);
  const outer = indentBefore(file, start);
  const write = (indent: string): string => withEnding(writeKdl(field, indent), eol);
  if (file[end - 1] !== "}") {
    return `${file.slice(0, end)} {${eol}${write(`${outer}  `)}${eol}${outer}}${file.slice(end)}`;
  }
  const brace = end - 1;
  const lineStart = file.lastIndexOf("\n", brace) + 1;
  if (lineStart > start && !file.slice(lineStart, brace).trim()) {
    return `${file.slice(0, lineStart)}${write(`${outer}  `)}${eol}${file.slice(lineStart)}`;
  }
  const inside = file.slice(0, brace).trimEnd();
  const join = inside.endsWith("{") || inside.endsWith(";") ? " " : "; ";
  return `${inside}${join}${write("").trimStart()} ${file.slice(brace)}`;
}

/** Removes a node, and its line too if nothing else is on it. */
function cut(file: string, start: number, end: number): string {
  let from = start;
  let to = end;
  const separator = /^[^\S\n]*;/.exec(file.slice(to));
  if (separator) to += separator[0].length;
  const lineStart = file.lastIndexOf("\n", from - 1) + 1;
  const lineEnd = file.indexOf("\n", to);
  if (!file.slice(lineStart, from).trim() && lineEnd >= 0 && !file.slice(to, lineEnd).trim()) {
    from = lineStart;
    to = lineEnd + 1;
  }
  return file.slice(0, from) + file.slice(to);
}

function locate(file: string, id: string): { node: KdlNode; start: number; end: number; blockStart: number } {
  // The first definition is the pack itself, which has the same id as its region.
  const found = readDefinitions(file).slice(1).find(({ node }) => idOf(node) === id);
  if (!found) throw new PlayerError(`There is nothing with the id "${id}" in this region.`);
  const { node, blockStart } = found;
  if (blockStart === undefined) {
    throw new PlayerError(`${id} is in an indented block, such as one in a list. Type edit file to change it by hand.`);
  }
  return { node, blockStart, start: blockStart + node.start, end: blockStart + node.end };
}

function readDefinitions(file: string): Definition[] {
  return findKdlBlocks(file).flatMap(({ text, start, firstLine }) => {
    const result = readKdl(text);
    if ("problems" in result) {
      throw new PlayerError("This region's file has mistakes that must be fixed first. Type check to list them, then edit file.");
    }
    return result.nodes.map((node) => ({ node, blockStart: start, firstLine }));
  });
}

/** Every top-level node, with lines counted in the file. The first is the pack. */
export function readNodes(file: string): KdlNode[] {
  return readDefinitions(file).map(({ node, firstLine }) => ({ ...node, line: node.line + firstLine - 1 }));
}

function swap(file: string, id: string, replacement: KdlNode): KdlNode[] {
  return readNodes(file).map((node, index) => (index > 0 && idOf(node) === id ? replacement : node));
}

/** Reads the edited file again, so a slip can never damage somebody's work. */
function verified(edited: string, expected: KdlNode[]): string {
  const isRight = !unreadableParts(edited).length && JSON.stringify(readNodes(edited).map(meaning)) === JSON.stringify(expected.map(meaning));
  if (!isRight) throw new PlayerError("That could not be changed safely, so nothing was. Type edit to change it by hand.");
  return edited;
}

function meaning({ name, args, props, children }: KdlNode): unknown {
  const sorted = [...props].sort(([a], [b]) => (a < b ? -1 : 1));
  return [name, args, sorted, children.map(meaning)];
}

function idOf(node: KdlNode): string {
  return String(node.args[0] ?? "");
}

function indentBefore(file: string, offset: number): string {
  return /^[^\S\n]*/.exec(file.slice(file.lastIndexOf("\n", offset - 1) + 1, offset))?.[0] ?? "";
}

const lineEnding = (file: string): string => (file.includes("\r\n") ? "\r\n" : "\n");
const withEnding = (text: string, eol: string): string => text.replaceAll("\n", eol);
