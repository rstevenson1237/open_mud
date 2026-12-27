// The multi-user server: the site, logins, and one shared world.
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { backup } from "node:sqlite";
import type { EngineOptions } from "../engine/engine.ts";
import { Host } from "../engine/host.ts";
import { AccountError, Accounts, ADMIN, SESSION_MS } from "./accounts.ts";
import type { Account } from "./accounts.ts";
import { markInUse, openDatabase, worldStorage, WorldTakenError } from "./database.ts";
import { BusyError } from "./passwords.ts";
import { Players } from "./players.ts";
import type { SiteFile } from "./site.ts";

const CHECK_MS = 30_000;
/** How long an answer that is on its way may still take when the server stops. */
const GOODBYE_MS = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 10_000;
const BACKUPS_KEPT = 7;

export interface ServerOptions {
  /** The file that holds everything, or :memory: for tests. */
  file: string;
  port: number;
  /** The network address to listen on. Only this computer can reach 127.0.0.1. */
  host?: string;
  /** Where players find the site, such as https://mud.example.org. */
  address?: string;
  /** Trust the address that a proxy in front of the server gives for each visitor. */
  isBehindProxy?: boolean;
  /** A folder for daily backups. */
  backups?: string;
  /** How many commands somebody can send in one burst. Tests can raise it. */
  linesAtOnce?: number;
  site: Map<string, SiteFile>;
  world: Pick<EngineOptions, "shipped" | "random">;
  log?: (text: string) => void;
}

export interface Server {
  address: string;
  accounts: Accounts;
  /** Resolves when the server has stopped, for any reason. */
  stopped: Promise<void>;
  close(): Promise<void>;
}

class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function startServer(options: ServerOptions): Promise<Server> {
  const { file, port, host: network = "127.0.0.1", site, world, log = console.error } = options;
  if (options.address) checkAddress(options.address);
  const release = file === ":memory:" ? undefined : markInUse(file);
  const database = openDatabase(file);
  const accounts = new Accounts(database);
  let stop = (): Promise<void> => Promise.resolve();
  const reportFailure = (error: unknown): void => {
    log(error instanceof Error ? (error.stack ?? error.message) : String(error));
    if (error instanceof WorldTakenError) void stop();
  };
  const host = await Host.open({ ...world, root: ADMIN }, worldStorage(database), reportFailure);
  const players = new Players({ host, accountOf: (token) => accounts.withToken(token), reportFailure, ...(options.linesAtOnce && { linesAtOnce: options.linesAtOnce }) });

  const http = createServer((request, response) => {
    answer(request, response).catch((error: unknown) => {
      const isTheirs = error instanceof RequestError || error instanceof AccountError || error instanceof BusyError;
      if (!isTheirs) reportFailure(error);
      const status = error instanceof RequestError ? error.status : error instanceof AccountError ? 400 : error instanceof BusyError ? 503 : 500;
      sendJson(response, status, { error: isTheirs ? error.message : "Something went wrong on the server." });
    });
  });
  http.requestTimeout = 30_000;
  await new Promise<void>((resolve, reject) => http.once("error", reject).listen(port, network, resolve));

  const address = new URL(options.address ?? `http://localhost:${(http.address() as AddressInfo).port}`).origin;
  const isSecure = address.startsWith("https:");
  const cookieName = isSecure ? "__Host-open-mud" : "open-mud";

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    if (isSecure) response.setHeader("Strict-Transport-Security", "max-age=31536000");
    const path = (request.url ?? "/").split("?")[0] ?? "/";
    if (path.startsWith("/api/")) return answerApi(path.slice(5), request, response);
    const found = site.get(path);
    if (!found) throw new RequestError(404, "There is nothing here.");
    if (request.method !== "GET" && request.method !== "HEAD") throw new RequestError(405, "This can only be read.");
    response.writeHead(200, {
      "Content-Type": found.type,
      "Content-Length": found.content.length,
      "Cache-Control": found.isLasting ? "public, max-age=31536000, immutable" : "no-cache",
    });
    response.end(request.method === "HEAD" ? undefined : found.content);
  }

  async function answerApi(action: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const token = tokenIn(request);
    const account = token === undefined ? undefined : accounts.withToken(token);
    if (action === "session" && request.method === "GET") return sendJson(response, 200, describe(account));

    // Browsers say where a request comes from, so other sites cannot send one.
    if (request.method !== "POST") throw new RequestError(405, "Use POST.");
    if (!isFromSite(request)) throw new RequestError(403, `Open the game at ${address} instead.`);
    const { name = "", password = "", code = "", next = "" } = await readBody(request);
    const place = placeOf(request);
    switch (action) {
      case "register": return logIn(response, await accounts.register(name.trim(), password, code, place));
      case "login": return logIn(response, await accounts.logIn(name.trim(), password, place));
      case "logout":
        if (token !== undefined) accounts.logOut(token);
        setCookie(response, "", 0);
        players.endExpired();
        return sendJson(response, 200, null);
      case "password":
        logIn(response, await accounts.changePassword(mustBe(account).id, password, next));
        // Connections with the old password end, and this browser starts again.
        return players.endExpired();
      case "invite":
        if (!mustBe(account).isAdmin) throw new RequestError(403, "Only the administrator can invite people.");
        return sendJson(response, 200, { code: accounts.invite() });
      default: throw new RequestError(404, "There is nothing here.");
    }
  }

  function logIn(response: ServerResponse, token: string): void {
    setCookie(response, token, SESSION_MS / 1000);
    sendJson(response, 200, describe(accounts.withToken(token)));
  }

  function setCookie(response: ServerResponse, token: string, seconds: number): void {
    response.setHeader("Set-Cookie", `${cookieName}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${isSecure ? "; Secure" : ""}`);
  }

  function tokenIn({ headers }: IncomingMessage): string | undefined {
    const found = headers.cookie?.split(/;\s*/).find((cookie) => cookie.startsWith(`${cookieName}=`));
    return found?.slice(cookieName.length + 1) || undefined;
  }

  function isFromSite({ headers }: IncomingMessage): boolean {
    return headers.origin === address;
  }

  /** The visitor's network address. A proxy adds the one it saw to the end. */
  function placeOf({ headers, socket }: IncomingMessage): string {
    const forwarded = options.isBehindProxy ? String(headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() : undefined;
    return forwarded || (socket.remoteAddress ?? "unknown");
  }

  http.on("upgrade", (request: IncomingMessage, stream, head) => {
    stream.on("error", () => stream.destroy());
    const token = tokenIn(request);
    const account = token === undefined ? undefined : accounts.withToken(token);
    const refusal = request.url !== "/play" ? "404 Not Found"
      : !isFromSite(request) ? "403 Forbidden"
      : !account || token === undefined ? "401 Unauthorized"
      : players.isFull ? "503 Service Unavailable" : undefined;
    if (refusal || !account || token === undefined) return stream.end(`HTTP/1.1 ${refusal}\r\nConnection: close\r\n\r\n`);
    players.welcome(account, token, request, stream, head);
  });

  const checking = setInterval(() => {
    players.endExpired();
    players.endSilent();
    accounts.tidy();
  }, CHECK_MS);
  const { backups } = options;
  const saveBackup = (): void => { if (backups) backUp(backups).catch(reportFailure); };
  const backingUp = setInterval(saveBackup, DAY_MS);

  async function backUp(folder: string): Promise<void> {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const today = join(folder, `world-${new Date().toISOString().slice(0, 10)}.db`);
    // A restart after something went wrong must not replace the last good copy.
    if (existsSync(today)) return;
    await rm(`${today}.part`, { force: true });
    await backup(database, `${today}.part`);
    await rename(`${today}.part`, today);
    const kept = (await readdir(folder)).filter((name) => /^world-\d{4}-\d\d-\d\d\.db$/.test(name)).sort();
    for (const name of kept.slice(0, -BACKUPS_KEPT)) await rm(join(folder, name));
  }
  if (backups) await backUp(backups);

  let announceStopped = (): void => {};
  const stopped = new Promise<void>((resolve) => { announceStopped = resolve; });
  let stopping: Promise<void> | undefined;
  stop = () => stopping ??= (async () => {
    clearInterval(checking);
    clearInterval(backingUp);
    players.close();
    // Browsers keep connections open in case they need them again.
    setTimeout(() => http.closeAllConnections(), GOODBYE_MS).unref();
    await new Promise<void>((resolve) => { http.close(() => resolve()); });
    // Whatever was asked for by now is still saved.
    await host.close();
    database.close();
    release?.();
    announceStopped();
  })();
  return { address, accounts, stopped, close: stop };
}

function mustBe(account: Account | undefined): Account {
  if (!account) throw new RequestError(401, "Log in first.");
  return account;
}

function describe(account: Account | undefined): { name: string; isAdmin: boolean } | null {
  return account ? { name: account.name, isAdmin: account.isAdmin } : null;
}

/** Passwords must not cross a network where others can read them. */
function checkAddress(address: string): void {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  const isLocal = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && isLocal))) {
    throw new Error("The address must start with https://, unless it is this computer. Otherwise others on the network could read people's passwords.");
  }
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  if (response.headersSent) return void response.end();
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

async function readBody(request: IncomingMessage): Promise<Record<string, string>> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new RequestError(413, "That is too long.");
    chunks.push(chunk);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    return Object.fromEntries(Object.entries(Object(value)).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    throw new RequestError(400, "That could not be read.");
  }
}
