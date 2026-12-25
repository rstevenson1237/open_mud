import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";

export interface KdlBlock {
  text: string;
  /** Line in the Markdown file where the block's text begins, counted from 1. */
  firstLine: number;
}

/** Finds the fenced `kdl` blocks. Blocks marked `kdl example` are documentation. */
export function findKdlBlocks(markdown: string): KdlBlock[] {
  const blocks: KdlBlock[] = [];
  const visit = (node: Nodes): void => {
    if (node.type === "code" && node.lang === "kdl" && !isExample(node.meta)) {
      blocks.push({ text: node.value, firstLine: (node.position?.start.line ?? 0) + 1 });
    }
    if ("children" in node) node.children.forEach(visit);
  };
  visit(fromMarkdown(markdown));
  return blocks;
}

function isExample(meta: string | null | undefined): boolean {
  return meta?.split(/\s+/).includes("example") ?? false;
}
