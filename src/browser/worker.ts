// The solo host. It runs the world away from the page, so the page stays quick.
import { loadContent } from "../engine/content.ts";
import type { PackFile } from "../engine/content.ts";
import { Host } from "../engine/host.ts";
import type { FromHost, ToHost } from "../engine/host.ts";
import { openStorage, TakenOverError } from "./storage.ts";

export type ToWorker = ToHost | { type: "open"; takeOver: boolean };

const WORLD = "open-mud";
const YOU = "you";
/** A reloaded page can wait this long for its old self to let go of the world. */
const PATIENCE_MS = 2000;

const packs = import.meta.glob<string>("../../packs/*.md", { query: "?raw", import: "default", eager: true });
const packFiles: PackFile[] = Object.entries(packs).map(([path, text]) => ({ name: path.split("/").at(-1) ?? path, text }));

let host: Host | undefined;

const send = (message: FromHost): void => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<ToWorker>): void => {
  handle(data).catch(reportFailure);
};

async function handle(message: ToWorker): Promise<void> {
  if (message.type === "open") return openWorld(message.takeOver);
  if (!host) return;
  switch (message.type) {
    case "command":
      return host.command(YOU, message.line);
    case "backup":
      return send({ type: "backup", text: await host.backup(new Date().toISOString()) });
    case "restore":
      await host.restore(message.text);
      return send({ type: "restored" });
  }
}

/** Holds a lock for as long as this tab runs the world. */
async function openWorld(takeOver: boolean): Promise<void> {
  const options: LockOptions = takeOver ? { steal: true } : { signal: AbortSignal.timeout(PATIENCE_MS) };
  let isOwner = false;
  try {
    await navigator.locks.request(WORLD, options, async () => {
      isOwner = true;
      const { content } = loadContent(packFiles);
      host = await Host.open(content, await openStorage(WORLD));
      await host.connect(YOU, send);
      await new Promise(() => {});
    });
  } catch (error) {
    const lostLock = error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError");
    if (!lostLock) throw error;
    stop(isOwner ? "taken over" : "busy");
  }
}

function stop(reason: "taken over" | "busy"): void {
  host = undefined;
  send({ type: "stopped", reason });
}

function reportFailure(error: unknown): void {
  if (error instanceof TakenOverError) return stop("taken over");
  const detail = error instanceof Error ? error.message : String(error);
  if (!host) return send({ type: "stopped", reason: "failed", detail });
  const text = error instanceof DOMException
    ? `That could not be saved, so it did not happen. Your browser said: ${detail}`
    : detail;
  send({ type: "output", messages: [{ kind: "error", parts: [{ text }] }] });
}
