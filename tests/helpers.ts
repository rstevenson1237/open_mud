import { readFile } from "node:fs/promises";
import { loadContent } from "../src/engine/content.ts";
import type { Content } from "../src/engine/content.ts";
import { Engine } from "../src/engine/engine.ts";
import type { Message, Outcome } from "../src/engine/engine.ts";
import type { Records } from "../src/engine/state.ts";
import { readPackFiles } from "../src/server/packs.ts";

export const { content: shippedContent } = loadContent(await readPackFiles());

const SESSION = new URL("./sessions/", import.meta.url);

/** The commands of a recorded session, one to a line. */
export async function readSession(name: string): Promise<string[]> {
  return (await readFile(new URL(`${name}.commands.txt`, SESSION), "utf8")).trimEnd().split("\n");
}

export const expectedPath = (name: string): string => new URL(`${name}.expected.txt`, SESSION).pathname;

/** One message on one line, in the form that every host's output is compared in. */
export function transcribe({ kind, parts, alt }: Omit<Message, "to">): string {
  return `${kind}: ${alt ?? parts.map(({ text }) => text).join("")}`.replace(/\s+/g, " ").trim();
}

/** A world for tests, with one method per thing a user does. */
export class TestWorld {
  readonly records: Records;
  readonly engine: Engine;

  constructor(content: Content = shippedContent, records: Records = new Map()) {
    this.records = records;
    this.engine = new Engine(content, records);
  }

  connect(user: string): Message[] {
    return this.settle(this.engine.connect(user));
  }

  do(user: string, ...lines: string[]): Message[] {
    return lines.map((line) => this.settle(this.engine.run(user, line))).at(-1) ?? [];
  }

  /** What one user reads after the last of these commands. */
  read(user: string, ...lines: string[]): string {
    return this.do(user, ...lines).filter(({ to }) => to === user).map(transcribe).join("\n");
  }

  private settle(outcome: Outcome): Message[] {
    this.engine.commit(outcome);
    return outcome.messages;
  }
}
