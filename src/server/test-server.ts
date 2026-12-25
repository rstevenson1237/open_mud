import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import { loadContent } from "../engine/content.ts";
import { Host } from "../engine/host.ts";
import type { FromHost, Storage } from "../engine/host.ts";
import { readPackFiles } from "./packs.ts";

const MAX_MESSAGE_BYTES = 16 * 1024;

export interface TestServer {
  port: number;
  close(): Promise<void>;
}

export async function startTestServer(port: number): Promise<TestServer> {
  const { content } = loadContent(await readPackFiles());
  const host = await Host.open(content, memoryStorage());
  const server = new WebSocketServer({ host: "127.0.0.1", port, maxPayload: MAX_MESSAGE_BYTES });
  await new Promise<void>((resolve, reject) => server.once("listening", resolve).once("error", reject));

  let guests = 0;
  server.on("connection", (socket) => serveGuest(host, socket, `guest-${++guests}`));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise((resolve) => {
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
    const line = readCommand(String(data));
    if (line === undefined) socket.close(1008);
    else host.command(user, line).catch(report);
  });
  socket.on("close", () => host.disconnect(user).catch(report));
  host.connect(user, (message: FromHost) => socket.send(JSON.stringify(message))).catch(report);
}

/** Guests may only send commands. Backups cover everyone, so they stay on the server. */
function readCommand(data: string): string | undefined {
  try {
    const message = JSON.parse(data) as { type?: unknown; line?: unknown } | null;
    return message?.type === "command" && typeof message.line === "string" ? message.line : undefined;
  } catch {
    return undefined;
  }
}

function memoryStorage(): Storage {
  return { load: async () => new Map(), save: async () => {}, replaceAll: async () => {} };
}
