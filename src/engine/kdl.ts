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
}

export interface KdlProblem {
  line: number;
  message: string;
}

export type KdlResult = { nodes: KdlNode[] } | { problems: KdlProblem[] };

export function readKdl(text: string): KdlResult {
  try {
    return { nodes: parse(text, { storeLocations: true }).nodes.map(toPlainNode) };
  } catch (error) {
    if (!(error instanceof InvalidKdlError)) throw error;
    const errors = error.errors?.length ? error.errors : [error];
    return { problems: errors.map(toProblem) };
  }
}

function toPlainNode(node: Node): KdlNode {
  return {
    name: node.getName(),
    args: node.getArguments() as KdlValue[],
    props: node.getProperties() as Map<string, KdlValue>,
    children: node.children?.nodes.map(toPlainNode) ?? [],
    line: getLocation(node)?.start.line ?? 1,
  };
}

/** The library ends its messages with "at line:column" or "at end of input". */
function toProblem(error: InvalidKdlError): KdlProblem {
  const position = / at (\d+):\d+$/.exec(error.message);
  const line = position ? Number(position[1]) : (error.start?.line ?? 1);
  const message = error.message.replace(/ at (\d+:\d+|end of input)$/, "");
  return { line, message: message.includes("EOF inside string") ? "Some text on or above this line is missing its closing quote." : message };
}
