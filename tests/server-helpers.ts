import WebSocket from "ws";
import type { FromHost, ToHost } from "../src/engine/host.ts";
import { startServer } from "../src/server/server.ts";
import type { Server, ServerOptions } from "../src/server/server.ts";
import { shipped, transcribe } from "./helpers.ts";

const PAGE = { type: "text/html", content: Buffer.from("<!doctype html>"), isLasting: false };
export const PASSWORD = "seven grey herons waiting";

export function openTestServer(options: Partial<ServerOptions> = {}): Promise<Server> {
  return startServer({ file: ":memory:", port: 0, site: new Map([["/", PAGE]]), world: { shipped }, ...options });
}

/** Asks the server for something, as a browser on its own page would. */
export async function ask(server: Server, action: string, values: Record<string, unknown> = {}, headers: Record<string, string> = {}): Promise<{ status: number; body: any; cookie: string }> {
  const response = await fetch(`${server.address}/api/${action}`, {
    method: "POST", headers: { Origin: server.address, "Content-Type": "application/json", ...headers }, body: JSON.stringify(values),
  });
  return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

export async function register(server: Server, name: string, isAdmin = false): Promise<string> {
  const { status, body, cookie } = await ask(server, "register", { name, password: PASSWORD, code: server.accounts.invite(isAdmin) });
  if (status !== 200) throw new Error(body.error);
  return cookie;
}

/** Somebody playing over the network. */
export class Player {
  readonly heard: string[] = [];
  readonly messages: FromHost[] = [];
  readonly socket: WebSocket;
  readonly closed: Promise<number>;
  private waiting: (() => void) | undefined;

  private constructor(address: string, cookie: string, origin: string) {
    this.socket = new WebSocket(`${address.replace("http", "ws")}/play`, { headers: { Cookie: cookie, Origin: origin } });
    this.closed = new Promise((resolve) => this.socket.on("close", resolve));
    this.socket.on("message", (data) => {
      const message = JSON.parse(String(data)) as FromHost;
      this.messages.push(message);
      if (message.type === "output") this.heard.push(...message.messages.map(transcribe));
      if (message.type === "surroundings") this.waiting?.();
    });
  }

  static async join(server: Server, name: string, { isAdmin = false } = {}): Promise<Player> {
    return Player.enter(server, await register(server, name, isAdmin));
  }

  static async enter(server: Server, cookie: string, origin = server.address): Promise<Player> {
    const player = new Player(server.address, cookie, origin);
    const answered = player.nextAnswer();
    await Promise.race([answered, new Promise((_, reject) => player.socket.once("error", reject))]);
    return player;
  }

  /** Does something and waits for the answer. Only for worlds where nothing else is happening. */
  async do(...lines: string[]): Promise<string> {
    let start = this.heard.length;
    for (const line of lines) {
      start = this.heard.length;
      const answered = this.nextAnswer();
      this.send({ type: "command", line });
      await answered;
    }
    return this.heard.slice(start).join("\n");
  }

  send(message: ToHost): void {
    this.socket.send(JSON.stringify(message));
  }

  private nextAnswer(): Promise<void> {
    return new Promise((resolve) => { this.waiting = resolve; });
  }
}
