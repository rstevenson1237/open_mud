import { readFile } from "node:fs/promises";
import { Engine } from "../src/engine/engine.ts";
import type { EngineOptions, Message, Outcome } from "../src/engine/engine.ts";
import type { Records } from "../src/engine/state.ts";
import { readShipped } from "../src/server/packs.ts";

export const shipped = await readShipped();

const START = Date.parse("2026-01-01T00:00:00.000Z");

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
  private elapsed = 0;

  constructor(options: EngineOptions = { shipped }, records: Records = new Map()) {
    this.records = records;
    this.engine = new Engine(options, records);
  }

  connect(user: string): Message[] {
    return this.settle(this.engine.connect(user, this.now));
  }

  do(user: string, ...lines: string[]): Message[] {
    return lines.map((line) => this.settle(this.engine.run(user, line, this.now))).at(-1) ?? [];
  }

  /** Lets real time go by, as a host would. */
  pass(seconds: number): Message[] {
    this.elapsed += seconds * 1000;
    return this.settle(this.engine.passTime(this.now));
  }

  /** What one user reads after the last of these commands. */
  read(user: string, ...lines: string[]): string {
    return this.do(user, ...lines).filter(({ to }) => to === user).map(transcribe).join("\n");
  }

  import(user: string, name: string, text: string): string {
    return this.settle(this.engine.importFile(user, name, text, this.now)).map(transcribe).join("\n");
  }

  /** The file that `export` hands over. */
  export(user: string, region: string): string {
    const { action } = this.engine.run(user, `export ${region}`, this.now);
    if (action?.type !== "download") throw new Error("Nothing was exported.");
    return action.text;
  }

  get now(): string {
    return new Date(START + this.elapsed).toISOString();
  }

  private settle(outcome: Outcome): Message[] {
    this.engine.commit(outcome);
    return outcome.messages;
  }
}
