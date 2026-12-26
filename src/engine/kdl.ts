// The only file that knows which KDL library we use.
import { getLocation, InvalidKdlError, parse } from "@bgotink/kdl";
import type { Node } from "@bgotink/kdl";

export type KdlValue = string | number | boolean | null;

export interface KdlNode {
  name: string;
  args: KdlValue[];
  props: Map<string, KdlValue>;
  children: KdlNode[];
  /** Line within the parsed text, counted from 1. */
  line: number;
  /** Where the node's text begins and ends within the parsed text. */
  start: number;
  end: number;
}

export interface KdlProblem {
  line: number;
  message: string;
}

export type KdlResult = { nodes: KdlNode[] } | { problems: KdlProblem[] };

export function readKdl(text: string): KdlResult {
  try {
    return { nodes: parse(text, { storeLocations: true }).nodes.map((node) => toPlainNode(node, text)) };
  } catch (error) {
    if (!(error instanceof InvalidKdlError)) throw error;
    const errors = error.errors?.length ? error.errors : [error];
    return { problems: errors.map(toProblem) };
  }
}

function toPlainNode(node: Node, text: string): KdlNode {
  const place = getLocation(node);
  const start = place?.start.offset ?? 0;
  return {
    name: node.getName(),
    args: node.getArguments() as KdlValue[],
    props: node.getProperties() as Map<string, KdlValue>,
    children: node.children?.nodes.map((child) => toPlainNode(child, text)) ?? [],
    line: place?.start.line ?? 1,
    start,
    // The library counts spaces after a node as part of it.
    end: start + text.slice(start, place?.end.offset).trimEnd().length,
  };
}

/** The library ends its messages with "at line:column" or "at end of input". */
function toProblem(error: InvalidKdlError): KdlProblem {
  const position = / at (\d+):\d+$/.exec(error.message);
  const line = position ? Number(position[1]) : (error.start?.line ?? 1);
  const message = error.message.replace(/ at (\d+:\d+|end of input)$/, "");
  if (message.includes("EOF inside string")) return { line, message: "Some text on or above this line is missing its closing quote." };
  if (message === "Invalid node children") return { line, message: "Something here is not readable. Start a new line, or add ; after each }, such as before else." };
  return { line, message };
}

/** Writes a node in the house style: two spaces of indent, one field to a line. */
export function writeKdl(node: KdlNode, indent = ""): string {
  const values = [...node.args.map((value) => writeValue(value, indent)), ...[...node.props].map(([name, value]) => `${writeText(name)}=${writeValue(value, indent)}`)];
  const head = `${indent}${[writeText(node.name), ...values].join(" ")}`;
  if (!node.children.length) return head;
  return `${head} {\n${node.children.map((child) => writeKdl(child, `${indent}  `)).join("\n")}\n${indent}}`;
}

function writeValue(value: KdlValue, indent: string): string {
  if (typeof value === "string") return value.includes("\n") ? writeLines(value, `${indent}  `) : writeText(value);
  if (typeof value === "number" && !Number.isFinite(value)) return Number.isNaN(value) ? "#nan" : value > 0 ? "#inf" : "#-inf";
  return typeof value === "number" ? String(value) : `#${value}`;
}

const PLAIN_WORD = /^(?!(?:true|false|null|inf|nan)$)[a-z][a-z0-9:@._-]*$/i;

function writeText(text: string): string {
  return PLAIN_WORD.test(text) ? text : `"${escape(text).replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`;
}

function writeLines(text: string, indent: string): string {
  // Lines of only spaces would be lost in the block form.
  if (/^[^\S\n]+$/m.test(text)) return writeText(text);
  const lines = escape(text).replaceAll('"""', '\\"\\"\\"').split("\n");
  return `"""\n${lines.map((line) => (line ? indent + line : "")).join("\n")}\n${indent}"""`;
}

/** Escapes backslashes, and characters KDL does not allow as they are. */
function escape(text: string): string {
  return text
    .replaceAll("\\", "\\\\")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200E\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/g, (character) => `\\u{${character.charCodeAt(0).toString(16)}}`);
}
