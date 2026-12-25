// Runs one world for any number of users. The browser and the server share
// this file, and give it their own storage and their own way to send messages.
import { Engine } from "./engine.ts";
import type { Message, Outcome, Surroundings } from "./engine.ts";
import type { Content, Style } from "./content.ts";
import { makeBackup, readBackup } from "./state.ts";
import type { Change, Records } from "./state.ts";

export interface Storage {
  load(): Promise<Records>;
  /** Saves every change or none of them. */
  save(changes: Change[]): Promise<void>;
  replaceAll(records: Records): Promise<void>;
}

export type FromHost =
  | { type: "welcome"; styles: Style[] }
  | { type: "output"; messages: Omit<Message, "to">[] }
  | { type: "surroundings"; surroundings: Surroundings }
  | { type: "backup"; text: string }
  | { type: "restored" }
  | { type: "stopped"; reason: "taken over" | "busy" | "failed"; detail?: string };

export type ToHost =
  | { type: "command"; line: string }
  | { type: "backup" }
  | { type: "restore"; text: string };

export type Send = (message: FromHost) => void;

export class Host {
  private readonly content: Content;
  private readonly storage: Storage;
  private readonly senders = new Map<string, Send>();
  private engine: Engine;
  private records: Records;
  /** Work runs one piece at a time, in the order it arrived. */
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(content: Content, storage: Storage, records: Records) {
    this.content = content;
    this.storage = storage;
    this.records = records;
    this.engine = new Engine(content, records);
  }

  static async open(content: Content, storage: Storage): Promise<Host> {
    return new Host(content, storage, await storage.load());
  }

  connect(user: string, send: Send): Promise<void> {
    return this.enqueue(async () => {
      this.senders.set(user, send);
      send({ type: "welcome", styles: [...this.content.styles.values()] });
      await this.settle(user, this.engine.connect(user));
    });
  }

  disconnect(user: string): Promise<void> {
    return this.enqueue(async () => {
      this.senders.delete(user);
      await this.settle(user, this.engine.disconnect(user));
    });
  }

  command(user: string, line: string): Promise<void> {
    return this.enqueue(() => this.settle(user, this.engine.run(user, line)));
  }

  backup(savedAt: string): Promise<string> {
    return this.enqueue(async () => JSON.stringify(makeBackup(this.records, savedAt)));
  }

  /** Replaces the whole world. A damaged file changes nothing. */
  restore(text: string): Promise<void> {
    return this.enqueue(async () => {
      const records = readBackup(text);
      await this.storage.replaceAll(records);
      this.records = records;
      this.engine = new Engine(this.content, records);
      for (const user of this.senders.keys()) await this.settle(user, this.engine.connect(user));
    });
  }

  /** Saves first. If saving fails, the command never happened and nobody hears of it. */
  private async settle(user: string, outcome: Outcome): Promise<void> {
    if (outcome.changes.length) await this.storage.save(outcome.changes);
    this.engine.commit(outcome);
    const byUser = Map.groupBy(outcome.messages, ({ to }) => to);
    for (const [to, messages] of byUser) {
      this.senders.get(to)?.({ type: "output", messages: messages.map(({ to: _, ...message }) => message) });
    }
    for (const affected of new Set([user, ...byUser.keys()])) {
      this.senders.get(affected)?.({ type: "surroundings", surroundings: this.engine.surroundings(affected) });
    }
  }

  private enqueue<Result>(work: () => Promise<Result>): Promise<Result> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
