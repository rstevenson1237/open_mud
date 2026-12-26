// Fifty people play on a real server, which is killed without warning now and
// then. At the end every token must be in exactly one place, both in the
// database and in what the players themselves see.
//   npm run soak           two minutes
//   npm run soak 60        an hour
import { fork } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "ws";
import type { FromHost } from "../../src/engine/host.ts";
import { NOWHERE } from "../../src/engine/state.ts";
import type { StateRecord } from "../../src/engine/state.ts";
import { Accounts } from "../../src/server/accounts.ts";
import { openDatabase } from "../../src/server/database.ts";
import { REGIONS, TOKENS } from "./fair.ts";

const MINUTES = Number(process.argv[2] ?? 2);
const PLAYERS = 50;
const KILLS = Math.max(2, Math.min(12, Math.round(MINUTES / 5)));
const PORT = 8799;
const ADDRESS = `http://localhost:${PORT}`;
const ANSWER_MS = 20_000;

const pick = <Choice>(choices: readonly Choice[]): Choice => choices[Math.floor(Math.random() * choices.length)]!;
const problems: string[] = [];
const waits: number[] = [];
let commands = 0;
let reconnections = 0;
let moves = 0;

class Bot {
  readonly name: string;
  private readonly cookie: string;
  private socket: WebSocket | undefined;
  private heard: string[] = [];
  private answered: (() => void) | undefined;
  /** What this player last saw around them. Others see it too, so many will be too late. */
  private near: string[] = [];
  private carried: string[] = [];
  private company: string[] = [];
  /** What the server said was picked up, if nothing has been typed since. */
  private justTook: string | undefined;

  constructor(name: string, cookie: string) {
    this.name = name;
    this.cookie = cookie;
  }

  async connect(): Promise<void> {
    for (;;) {
      const socket = new WebSocket(`ws://localhost:${PORT}/play`, { headers: { Cookie: this.cookie, Origin: ADDRESS } });
      this.socket = socket;
      socket.on("error", () => {});
      socket.on("message", (data) => {
        const message = JSON.parse(String(data)) as FromHost;
        if (message.type === "output") {
          for (const { kind, parts } of message.messages) {
            const text = parts.map((part) => part.text).join("");
            this.heard.push(text);
            if (/^Exits: /.test(text)) this.near = [];
            const things = [...text.matchAll(/Token \d+|Button/g)].map(([name]) => (name === "Button" ? "button nth=1" : `"${name}"`));
            if (/^You see: /.test(text)) this.near = things;
            if (/^You are carrying/.test(text)) this.carried = things;
            const [, people] = /^Also here: (.+)\.$/.exec(text) ?? [];
            if (people) this.company = people.split(", ").filter((name) => name.startsWith("Bot"));
            if (/went wrong|too fast/.test(text)) problems.push(`${this.name} read: ${text}`);
            if (kind === "error" && /failed/.test(text)) problems.push(`${this.name} read: ${text}`);
          }
        }
        if (message.type === "surroundings") this.answered?.();
      });
      const isIn = await Promise.race([this.nextAnswer().then(() => true), once(socket, "close").then(() => false, () => false)]);
      if (isIn) return;
      await sleep(200 + Math.random() * 500);
    }
  }

  drop(): void {
    this.socket?.terminate();
  }

  /** Says something and waits for a line that must follow, whatever else is going on. */
  async hear(line: string, expected: RegExp, patienceMs = ANSWER_MS): Promise<string | undefined> {
    await this.say(line);
    const until = Date.now() + patienceMs;
    while (Date.now() < until && this.socket?.readyState === WebSocket.OPEN) {
      const found = this.heard.find((text) => expected.test(text));
      if (found !== undefined) return found;
      await sleep(2);
    }
    return undefined;
  }

  /** Returns undefined if the connection broke before an answer came. In a crowd, the answer may be to somebody else. */
  async say(line: string): Promise<string[] | undefined> {
    const { socket } = this;
    if (socket?.readyState !== WebSocket.OPEN) return undefined;
    this.justTook = undefined;
    this.heard = [];
    const closed = new AbortController();
    const isAnswered = await Promise.race([
      (() => { const answer = this.nextAnswer(); socket.send(JSON.stringify({ type: "command", line })); return answer.then(() => true); })(),
      once(socket, "close", { signal: closed.signal }).then(() => false, () => false),
      sleep(ANSWER_MS, "late" as const, { signal: closed.signal }).catch(() => false),
    ]);
    closed.abort();
    if (isAnswered === "late") problems.push(`${this.name} waited over ${ANSWER_MS / 1000} seconds for: ${line}`);
    if (isAnswered !== true) return undefined;
    commands += 1;
    moves += this.heard.filter((text) => /^(You (take|drop|give) the (Token|Button)|Here, your )/.test(text)).length;
    if (line.startsWith("take")) this.justTook = this.heard.map((text) => /^You take the (Token \d+)\.$/.exec(text)?.[1]).find(Boolean);
    return this.heard;
  }

  async play(until: number): Promise<void> {
    while (Date.now() < until) {
      const took = this.justTook;
      if (this.socket?.readyState !== WebSocket.OPEN) {
        await this.connect();
        reconnections += 1;
        const kept = await this.hear("inventory", /^You are carrying/);
        if (took && kept && !kept.includes(took)) problems.push(`${this.name} was told of taking ${took}, and then lost it.`);
        continue;
      }
      if (Math.random() < 0.004) this.drop();
      else await this.say(this.whim());
      await sleep(500 + Math.random() * 2000);
    }
  }

  private whim(): string {
    const other = this.company.length ? pick(this.company) : "nobody";
    const near = this.near.length ? pick(this.near) : "button";
    const carried = this.carried.length ? pick(this.carried) : "button";
    const chance = Math.random();
    if (chance < 0.25) return `take ${near}`;
    if (chance < 0.32) return `drop ${carried}`;
    if (chance < 0.42) return `give ${carried.replace(" nth=1", "")} to="${other}"`;
    if (chance < 0.55) return pick(["look", "inventory"]);
    if (chance < 0.72) return pick(["go in", "go up", "go down", "go out"]);
    if (chance < 0.84) return "go portal";
    if (chance < 0.92) return pick(["void", ...REGIONS.map((region) => `go ${region}`)]);
    return pick([
      `go ${pick(["emberfall", "candle-station", "rainmarket", "vesper-house"])}`, `go ${pick(["north", "south", "east", "west"])}`,
      "say Hello, everyone", "search", `attack "${other}"`, "accept", "concede", "home", "who", "walk in and look around",
    ]);
  }

  private nextAnswer(): Promise<void> {
    return new Promise((resolve) => { this.answered = resolve; });
  }
}

async function startWorld(file: string): Promise<ChildProcess> {
  const child = fork(new URL("./world.ts", import.meta.url), [file, String(PORT)], { execArgv: ["--disable-warning=ExperimentalWarning"] });
  await Promise.race([once(child, "message"), once(child, "exit").then(() => { throw new Error("The server did not start."); })]);
  return child;
}

/** Reads the saved world itself. */
function checkRecords(file: string): void {
  const database = openDatabase(file);
  const rows = database.prepare("SELECT key, value FROM records").all() as { key: string; value: string }[];
  const { integrity_check: integrity } = database.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
  database.close();
  if (integrity !== "ok") problems.push(`The database is damaged: ${integrity}`);
  const records = new Map(rows.map(({ key, value }) => [key, JSON.parse(value) as StateRecord]));
  const placeOf = (id: string): string | undefined => {
    const record = records.get(`item/${id}`);
    return record?.kind === "item" ? record.at : undefined;
  };
  const standIns = [...records].flatMap(([key, record]) => (record.kind === "crossing" ? [[key.slice("crossing/".length), record.original] as const] : []));
  for (const [region, first] of [[REGIONS[0], 1], [REGIONS[1], TOKENS / 2 + 1]] as const) {
    for (let number = first; number < first + TOKENS / 2; number += 1) {
      const id = `${region}:token-${number}`;
      const behind = standIns.filter(([, original]) => original === id);
      const isAway = placeOf(id) === NOWHERE;
      if (behind.length !== (isAway ? 1 : 0)) problems.push(`${id} is ${isAway ? "away" : "in the world"}, with ${behind.length} items standing in for it.`);
      for (const [standIn] of behind) if (!records.has(`copy/${standIn}`) || [undefined, NOWHERE].includes(placeOf(standIn))) problems.push(`${standIn} stands in for ${id}, but is nowhere.`);
    }
  }
  const buttons = [...records.keys()].filter((key) => /^copy\/fair-(east|west):button@/.test(key)).length;
  if (buttons !== standIns.length) problems.push(`${buttons} buttons stand in for ${standIns.length} tokens.`);
}

/** Has every player look in their pockets, and one of them look in every room. */
async function countSeen(bots: Bot[]): Promise<number> {
  const count = (text = ""): number => text.match(/Token \d+|Button/g)?.length ?? 0;
  let seen = 0;
  for (const region of REGIONS) {
    for (const bot of bots) {
      await bot.hear("void", /The Void|already in the void/);
      await bot.hear(`go ${region}`, /^Exits: /);
      const carried = await bot.hear("inventory", /^You are carrying/);
      if (carried === undefined) problems.push(`${bot.name} had no answer while counting.`);
      seen += count(carried);
    }
    const [walker] = bots;
    await walker!.hear("void", /The Void/);
    for (const line of [`go ${region}`, "go in", "go up"]) {
      await walker!.hear(line, /^Exits: /);
      // The list of things comes with the exits, unless there are none.
      seen += count(await walker!.hear("look", /^You see: /, 1000));
    }
  }
  return seen;
}

/** Asks the time over and over, and measures how long each answer takes. */
async function measure(bot: Bot, until: number): Promise<void> {
  while (Date.now() < until) {
    const start = performance.now();
    if (await bot.hear("time", /^It is \d+:/)) waits.push(performance.now() - start);
    else await bot.connect();
    await sleep(500);
  }
}

const folder = await mkdtemp(join(tmpdir(), "open-mud-soak-"));
const file = join(folder, "world.db");
console.log(`${PLAYERS} players for ${MINUTES} minutes, with ${KILLS} sudden stops. The world is in ${folder}`);
const database = openDatabase(file);
const accounts = new Accounts(database);
const bots: Bot[] = [];
for (let index = 0; index < PLAYERS; index += 1) {
  const name = `Bot ${"abcdefghijklmnopqrstuvwxyz"[Math.floor(index / 2)]}${index % 2 ? "b" : "a"}`;
  bots.push(new Bot(name, `open-mud=${await accounts.register(name, "a tired tortoise dreams", accounts.invite(), name)}`));
}
const watchCookie = `open-mud=${await accounts.register("Watch", "a tired tortoise dreams", accounts.invite(), "Watch")}`;
database.close();

let world = await startWorld(file);
await Promise.all(bots.map((bot) => bot.connect()));
for (const bot of bots) {
  await bot.say(`create character "${bot.name}"`);
  await bot.say(`go ${pick(REGIONS)}`);
}
const start = Date.now();
const until = start + MINUTES * 60_000;
const watch = new Bot("Watch", watchCookie);
await watch.connect();
const playing = Promise.all([...bots.map((bot) => bot.play(until)), measure(watch, until)]);
for (let kill = 1; kill <= KILLS; kill += 1) {
  await sleep(Math.max(0, start + (kill * (until - start)) / (KILLS + 1) - Date.now()));
  world.kill("SIGKILL");
  await once(world, "exit");
  checkRecords(file);
  world = await startWorld(file);
  console.log(`${Math.round((Date.now() - start) / 60_000)} min: killed and restarted. ${commands} commands so far, ${problems.length} problems.`);
}
await playing;

await Promise.all(bots.map((bot) => { bot.drop(); return bot.connect(); }));
const seen = await countSeen(bots);
if (seen !== TOKENS) problems.push(`Players can see ${seen} tokens, not ${TOKENS}.`);
world.kill("SIGTERM");
await once(world, "exit");
checkRecords(file);
await rm(folder, { recursive: true });

waits.sort((a, b) => a - b);
const at = (share: number): string => `${(waits[Math.floor(waits.length * share)] ?? 0).toFixed(1)} ms`;
console.log(`${commands} commands and ${reconnections} reconnections. Of ${waits.length} timed, half were answered within ${at(0.5)}, 99% within ${at(0.99)}, and all within ${at(0.9999)}.`);
console.log(problems.length ? `${problems.length} problems:\n${problems.slice(0, 40).join("\n")}` : `No problems. All ${TOKENS} tokens are in one place each, after ${moves} moves.`);
process.exit(problems.length ? 1 : 0);
