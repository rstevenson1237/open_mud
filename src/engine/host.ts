// Runs one world for any number of users. The browser and the server share
// this file, and give it their own storage and their own way to send messages.
import { Engine } from "./engine.ts";
import type { EngineOptions, Message, Outcome, Surroundings } from "./engine.ts";
import type { ClientAction, EditorSave } from "./builder.ts";
import type { Style } from "./content.ts";
import { makeBackup, readBackup } from "./state.ts";
import type { Change, Records } from "./state.ts";

export interface Storage {
  load(): Promise<Records>;
  /** Saves every change or none of them. */
  save(changes: Change[]): Promise<void>;
  replaceAll(records: Records): Promise<void>;
}

export type FromHost =
  | { type: "styles"; styles: Style[] }
  | { type: "output"; messages: Omit<Message, "to">[] }
  | { type: "action"; action: ClientAction }
  | { type: "surroundings"; surroundings: Surroundings }
  | { type: "backup"; text: string }
  | { type: "restored" }
  | { type: "stopped"; reason: "taken over" | "busy" | "failed"; detail?: string };

export type ToHost =
  | { type: "command"; line: string }
  | { type: "import"; name: string; text: string }
  | { type: "save edit"; edit: EditorSave }
  | { type: "backup" }
  | { type: "restore"; text: string };

export type Send = (message: FromHost) => void;

export class Host {
  private readonly options: EngineOptions;
  private readonly storage: Storage;
  private readonly senders = new Map<string, Send>();
  private engine: Engine;
  private records: Records;
  /** Work runs one piece at a time, in the order it arrived. */
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(options: EngineOptions, storage: Storage, records: Records) {
    this.options = options;
    this.storage = storage;
    this.records = records;
    this.engine = new Engine(options, records);
  }

  static async open(options: EngineOptions, storage: Storage): Promise<Host> {
    return new Host(options, storage, await storage.load());
  }

  connect(user: string, send: Send): Promise<void> {
    return this.enqueue(async () => {
      this.senders.set(user, send);
      send(this.styles());
      await this.settle(user, this.engine.connect(user, now()));
    });
  }

  disconnect(user: string): Promise<void> {
    return this.enqueue(async () => {
      this.senders.delete(user);
      await this.settle(user, this.engine.disconnect(user, now()));
    });
  }

  command(user: string, line: string): Promise<void> {
    return this.enqueue(() => this.settle(user, this.engine.run(user, line, now())));
  }

  importFile(user: string, name: string, text: string): Promise<void> {
    return this.enqueue(() => this.settle(user, this.engine.importFile(user, name, text, now())));
  }

  saveEdit(user: string, edit: EditorSave): Promise<void> {
    return this.enqueue(() => this.settle(user, this.engine.saveEdit(user, edit, now())));
  }

  backup(): Promise<string> {
    return this.enqueue(async () => JSON.stringify(makeBackup(this.records, now())));
  }

  /** Replaces the whole world. A damaged file changes nothing. */
  restore(text: string): Promise<void> {
    return this.enqueue(async () => {
      const records = readBackup(text);
      await this.storage.replaceAll(records);
      this.records = records;
      this.engine = new Engine(this.options, records);
      for (const [user, send] of this.senders) {
        send(this.styles());
        await this.settle(user, this.engine.connect(user, now()));
      }
    });
  }

  /** Saves first. If saving fails, the command never happened and nobody hears of it. */
  private async settle(user: string, outcome: Outcome): Promise<void> {
    if (outcome.changes.length) await this.storage.save(outcome.changes);
    this.engine.commit(outcome);
    if (outcome.content) for (const send of this.senders.values()) send(this.styles());
    const byUser = Map.groupBy(outcome.messages, ({ to }) => to);
    for (const [to, messages] of byUser) {
      this.senders.get(to)?.({ type: "output", messages: messages.map(({ to: _, ...message }) => message) });
    }
    if (outcome.action) this.senders.get(user)?.({ type: "action", action: outcome.action });
    for (const affected of new Set([user, ...byUser.keys()])) {
      this.senders.get(affected)?.({ type: "surroundings", surroundings: this.engine.surroundings(affected) });
    }
  }

  private styles(): FromHost {
    return { type: "styles", styles: [...this.engine.content.styles.values()] };
  }

  private enqueue<Result>(work: () => Promise<Result>): Promise<Result> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

const now = (): string => new Date().toISOString();
