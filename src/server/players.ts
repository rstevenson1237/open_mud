// The live connections. Each account has one at a time, as in the solo game.
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import type { FromHost, Host } from "../engine/host.ts";
import type { Account } from "./accounts.ts";
import { WorldTakenError } from "./database.ts";
import { Allowance } from "./limits.ts";
import { carryOut, readMessage } from "./messages.ts";

const MAX_MESSAGE_BYTES = 1024 * 1024;
const MAX_CONNECTIONS = 500;
/** A connection this far behind is not being read. */
const MAX_UNREAD_BYTES = 4 * 1024 * 1024;
/** Someone who ignores this many warnings is not a person typing. */
const MOST_WARNINGS = 100;

/** Nobody types faster than this for long. */
const LINES_AT_ONCE = 30;
const LINE_MS = 250;

interface Connection {
  account: string;
  token: string;
  socket: WebSocket;
  isAlive: boolean;
  warnings: number;
}

export interface PlayersOptions {
  host: Host;
  /** The account that a session's token stands for, while it lasts. */
  accountOf(token: string): Account | undefined;
  /** How many commands somebody can send in one burst. */
  linesAtOnce?: number;
  /** Hears of anything that the players cannot put right. */
  reportFailure(error: unknown): void;
}

export class Players {
  private readonly options: PlayersOptions;
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  private readonly connections = new Map<string, Connection>();
  private readonly lines: Allowance;
  private readonly files = new Allowance(10, 5000);

  constructor(options: PlayersOptions) {
    this.options = options;
    this.lines = new Allowance(options.linesAtOnce ?? LINES_AT_ONCE, LINE_MS);
  }

  get isFull(): boolean {
    return this.server.clients.size >= MAX_CONNECTIONS;
  }

  welcome(account: Account, token: string, request: IncomingMessage, stream: Duplex, head: Buffer): void {
    this.server.handleUpgrade(request, stream, head, (socket) => this.serve({ account: account.id, token, socket, isAlive: true, warnings: 0 }));
  }

  /** Ends connections whose session is over. */
  endExpired(): void {
    for (const connection of this.connections.values()) {
      if (!this.options.accountOf(connection.token)) this.end(connection, "logged out");
    }
  }

  /** Ends connections that have not answered since the last time, and asks the rest. */
  endSilent(): void {
    for (const connection of this.connections.values()) {
      if (!connection.isAlive) connection.socket.terminate();
      connection.isAlive = false;
      if (connection.socket.readyState === connection.socket.OPEN) connection.socket.ping();
    }
    this.lines.tidy();
    this.files.tidy();
  }

  /** Everyone's browser tries again by itself, so a restart is only a pause. */
  close(): void {
    for (const socket of this.server.clients) socket.close(1012);
    this.server.close();
    setTimeout(() => { for (const socket of this.server.clients) socket.terminate(); }, 1000).unref();
  }

  private serve(connection: Connection): void {
    const { host } = this.options;
    const { account, socket } = connection;
    const earlier = this.connections.get(account);
    this.connections.set(account, connection);
    if (earlier) this.end(earlier, "taken over");

    socket.on("error", () => socket.terminate());
    socket.on("pong", () => { connection.isAlive = true; });
    socket.on("message", (data) => {
      connection.isAlive = true;
      if (this.connections.get(account) === connection) this.receive(connection, String(data));
    });
    socket.on("close", () => {
      if (this.connections.get(account) !== connection) return;
      this.connections.delete(account);
      host.disconnect(account).catch(this.options.reportFailure);
    });
    host.connect(account, (message) => this.send(connection, message)).catch((error: unknown) => {
      this.options.reportFailure(error);
      socket.close(1011);
    });
  }

  private receive(connection: Connection, data: string): void {
    const { account, socket } = connection;
    const message = readMessage(data);
    if (!message) return socket.close(1008);
    const allowance = message.type === "command" ? this.lines : this.files;
    if (!allowance.spend(account)) {
      connection.warnings += 1;
      if (connection.warnings > MOST_WARNINGS) return socket.close(1008);
      return this.complain(connection, "That was too fast, so it did not happen. Wait a moment, then try again.");
    }
    carryOut(this.options.host, account, message).catch((error: unknown) => {
      this.options.reportFailure(error);
      if (!(error instanceof WorldTakenError)) this.complain(connection, "Something went wrong on the server, so that did not happen.");
    });
  }

  private complain(connection: Connection, text: string): void {
    this.send(connection, { type: "output", messages: [{ kind: "error", parts: [{ text }] }] });
  }

  private send({ socket }: Connection, message: FromHost): void {
    if (socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > MAX_UNREAD_BYTES) return socket.terminate();
    socket.send(JSON.stringify(message));
  }

  private end(connection: Connection, reason: "taken over" | "logged out"): void {
    this.send(connection, { type: "stopped", reason });
    connection.socket.close(1000);
  }
}
