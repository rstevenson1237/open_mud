import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import type { EditorSave } from "../engine/builder.ts";
import type { EngineOptions } from "../engine/engine.ts";
import { Host } from "../engine/host.ts";
import type { FromHost, Storage, ToHost } from "../engine/host.ts";
import { readShipped } from "./packs.ts";

const MAX_MESSAGE_BYTES = 1024 * 1024;

export interface TestServer {
  port: number;
  close(): Promise<void>;
}

/** `root` names the guest who is the administrator, such as guest-1. Without it, nobody is. */
export async function startTestServer(port: number, { root }: Pick<EngineOptions, "root"> = {}): Promise<TestServer> {
  const shipped = await readShipped();
  const host = await Host.open(root === undefined ? { shipped } : { shipped, root }, memoryStorage(), console.error);
  const server = new WebSocketServer({ host: "127.0.0.1", port, maxPayload: MAX_MESSAGE_BYTES });
  await new Promise<void>((resolve, reject) => server.once("listening", resolve).once("error", reject));

  let guests = 0;
  server.on("connection", (socket) => serveGuest(host, socket, `guest-${++guests}`));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise((resolve) => {
      host.close();
      for (const socket of server.clients) socket.terminate();
      server.close(() => resolve());
    }),
  };
}

function serveGuest(host: Host, socket: WebSocket, user: string): void {
  const report = (error: unknown): void => {
    console.error(error);
    socket.close(1011);
  };
  socket.on("error", report);
  socket.on("message", (data) => {
    const work = carryOut(host, user, readMessage(String(data)));
    if (work) work.catch(report);
    else socket.close(1008);
  });
  socket.on("close", () => host.disconnect(user).catch(report));
  host.connect(user, (message: FromHost) => socket.send(JSON.stringify(message))).catch(report);
}

/** Guests may play and build. Backups cover everyone, so they stay on the server. */
function carryOut(host: Host, user: string, message: ToHost | undefined): Promise<void> | undefined {
  switch (message?.type) {
    case "command": return host.command(user, message.line);
    case "import": return host.importFile(user, message.name, message.text);
    case "save edit": return host.saveEdit(user, message.edit);
    default: return undefined;
  }
}

/** Checks a message from outside before anything relies on its shape. */
function readMessage(data: string): ToHost | undefined {
  const isText = (...values: unknown[]): boolean => values.every((value) => typeof value === "string");
  try {
    const { type, line, name, text, edit } = Object(JSON.parse(data)) as Record<string, unknown>;
    if (type === "command" && isText(line)) return { type, line: line as string };
    if (type === "import" && isText(name, text)) return { type, name: name as string, text: text as string };
    if (type === "save edit") {
      const { region, id, before, text: edited } = Object(edit) as Record<string, unknown>;
      if (!isText(region, before, edited) || !(id === undefined || isText(id))) return undefined;
      const clean: EditorSave = { region: region as string, before: before as string, text: edited as string };
      return { type, edit: id === undefined ? clean : { ...clean, id: id as string } };
    }
  } catch {
    // Not JSON, so not a message.
  }
  return undefined;
}

function memoryStorage(): Storage {
  return { load: async () => new Map(), save: async () => {}, replaceAll: async () => {} };
}
