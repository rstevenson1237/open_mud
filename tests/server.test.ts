import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase, worldStorage, WorldTakenError } from "../src/server/database.ts";
import { Allowance } from "../src/server/limits.ts";
import type { Server } from "../src/server/server.ts";
import { ask, openTestServer, PASSWORD, Player, register } from "./server-helpers.ts";

const open: Server[] = [];
let folder: string;
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), "open-mud-")); });
afterEach(async () => {
  await Promise.all(open.splice(0).map((server) => server.close()));
  await rm(folder, { recursive: true });
});

async function start(options: Parameters<typeof openTestServer>[0] = {}): Promise<Server> {
  const server = await openTestServer(options);
  open.push(server);
  return server;
}

describe("the shared world", () => {
  test("lets people meet, talk and trade", async () => {
    const server = await start();
    const ann = await Player.join(server, "Ann account");
    const ben = await Player.join(server, "Ben account");
    await ann.do('create character "Ann"', "go emberfall", "n", "n", "take lantern");
    await ben.do('create character "Ben"', "go emberfall", "n", "n");
    await ann.do("say Hello");
    await ann.do("give lantern to=ben");
    expect(await ben.do("inventory")).toContain("Rusty Lantern");
    expect(ben.heard.join("\n")).toContain("Ann says, “Hello”");
    expect(ben.heard.join("\n")).not.toContain("account");
  }, 20_000);

  test("is all there after a restart, homes included", async () => {
    const file = join(folder, "world.db");
    const first = await openTestServer({ file });
    const cookie = await register(first, "Ann");
    const ann = await Player.enter(first, cookie);
    await ann.do('create character "Ann"', "go emberfall", "n", "n", "take lantern", "home", 'change yard { name "Ann\'s Yard" }');
    const place = (await ann.do("look")).split("\n")[0];
    await first.close();
    expect(await ann.closed).toBe(1012);

    const again = await Player.enter(await start({ file }), cookie);
    expect(await again.do("look")).toContain(place);
    expect(await again.do("void", "go emberfall", "inventory")).toContain("Rusty Lantern");
  }, 20_000);

  test("belongs to one server at a time", async () => {
    const file = join(folder, "world.db");
    const first = await openTestServer({ file, log: () => {} });
    const ann = await Player.join(first, "Ann");
    const second = await start({ file });
    ann.send({ type: "command", line: 'create character "Ann"' });
    await first.stopped;
    expect(second.accounts.list()).toHaveLength(1);
  }, 20_000);

  test("refuses to save for an earlier owner, and loses nothing", async () => {
    const database = openDatabase(join(folder, "world.db"));
    const earlier = worldStorage(database);
    await earlier.save([{ key: "clock", value: { kind: "clock", offset: 5 } }]);
    const later = worldStorage(database);
    await expect(earlier.save([{ key: "clock", value: null }])).rejects.toThrow(WorldTakenError);
    expect([...await later.load()]).toEqual([["clock", { kind: "clock", offset: 5 }]]);
    database.close();
  });

  test("is backed up when the server starts, and old backups go", async () => {
    const backups = join(folder, "backups");
    await start({ file: join(folder, "world.db"), backups });
    const [name] = await readdir(backups);
    expect(name).toMatch(/^world-\d{4}-\d\d-\d\d\.db$/);
    const copy = openDatabase(join(backups, name!));
    expect(copy.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    copy.close();
  });

  test("keeps the first backup of a day, so a restart after a mistake cannot replace it", async () => {
    const [file, backups] = [join(folder, "world.db"), join(folder, "backups")];
    const first = await openTestServer({ file, backups });
    await register(first, "Ann");
    await first.close();
    await (await openTestServer({ file, backups })).close();
    const copy = openDatabase(join(backups, (await readdir(backups))[0]!));
    expect(new Accounts(copy).list()).toEqual([]);
    copy.close();
  });
});

/** Opening up needs these to have been tried from start to finish, not only in parts. */
describe("a rehearsal", () => {
  const command = promisify(execFile);
  const restoring = (...args: string[]): Promise<string> =>
    command(process.execPath, ["src/server/restore-main.ts", ...args], { env: { ...process.env, OPEN_MUD_FOLDER: folder } })
      .then(({ stdout }) => stdout, (error: { stderr: string }) => error.stderr);
  const enter = async (server: Server, name: string): Promise<Player> => Player.enter(server, (await ask(server, "login", { name, password: PASSWORD })).cookie);

  test("of going back to a backup", async () => {
    const [file, backups] = [join(folder, "world.db"), join(folder, "backups")];
    const before = await openTestServer({ file });
    const ann = await Player.join(before, "Ann", { isAdmin: true });
    const ben = await Player.join(before, "Ben");
    await ann.do('create character "Robin"', "go emberfall", "n", "n", "take lantern");
    await ben.do('create character "Wren"', 'report Robin about="Took my lantern"');
    await before.close();

    // The next start makes the backup. Then things go wrong.
    const after = await openTestServer({ file, backups });
    const [name = ""] = await readdir(backups);
    await (await enter(after, "Ann")).do("s", "drop lantern", "resolve 1");
    await register(after, "Cat");
    expect(await restoring(name)).toContain("Stop it first");
    await after.close();

    await writeFile(join(backups, "world-2000-01-01.db"), (await readFile(join(backups, name))).fill(7, 5000, 30_000));
    expect(await restoring("world-2000-01-01.db")).toContain("the backup is damaged");
    expect(await restoring("nothing.db")).toContain("There is no backup");
    const unharmed = await openTestServer({ file });
    expect(unharmed.accounts.list().map((account) => account.name)).toEqual(["Ann", "Ben", "Cat"]);
    await unharmed.close();

    expect(await restoring()).toContain(name);
    expect(await restoring(name)).toContain(`The world is back to ${name}`);
    const restored = await openTestServer({ file });
    expect(restored.accounts.list()).toMatchObject([{ name: "Ann", characters: ["Robin"] }, { name: "Ben", characters: ["Wren"] }]);
    const again = await enter(restored, "Ann");
    expect(await again.do("inventory")).toContain("Rusty Lantern");
    expect(await again.do("reports")).toContain("about Robin, from Wren");
    await restored.close();

    // The world it replaced is kept, so this can be taken back too.
    const replaced = (await readdir(backups)).find((known) => known.startsWith("replaced-") && known.endsWith(".db"));
    expect(await restoring(replaced!)).toContain("The world is back to");
    const returned = await start({ file });
    expect(returned.accounts.list()).toHaveLength(3);
    expect(await (await enter(returned, "Ann")).do("inventory")).not.toContain("Rusty Lantern");
  }, 60_000);

  test("of a report, a suspension and an appeal", async () => {
    const file = join(folder, "world.db");
    const first = await openTestServer({ file });
    const ann = await Player.join(first, "Ann", { isAdmin: true });
    const [ben, cat] = [await Player.join(first, "Ben"), await Player.join(first, "Cat")];
    await ann.do('create character "Robin"');
    await ben.do('create character "Wren"', "say Something cruel");
    await cat.do('create character "Fox"');
    await ben.do("say Something worse");
    // Nobody's browser is told which account is behind a character.
    expect(JSON.stringify(cat.messages)).not.toContain("user-");

    await cat.do('report Wren about="Insults"');
    expect(await ann.do("reports 1")).toContain("Something worse");
    await ann.do('suspend Wren "3d" about="Insults"', "resolve 1");
    expect(cat.heard.join("\n")).toContain("looked at your report 1");
    expect(await ben.do("say Hello")).toContain("You cannot play until");
    const wrenCookie = (await ask(first, "login", { name: "Ben", password: PASSWORD })).cookie;
    await first.close();

    // It lasts through a restart, and through logging in again.
    const second = await start({ file });
    const back = await Player.enter(second, wrenCookie);
    expect(back.heard.join("\n")).toContain("You cannot play until");
    expect(await back.do("appeal It will not happen again")).toContain("has been sent");
    const admin = await enter(second, "Ann");
    expect(admin.heard.join("\n")).toContain("One report is waiting");
    expect(await admin.do("reports 2")).toContain("It will not happen again");
    await admin.do("reinstate Wren", 'resolve 2 note="Welcome back."');
    expect(back.heard.join("\n")).toContain("Welcome back.");
    expect(await back.do("say Thank you")).toContain("You say");
  }, 60_000);
});

describe("a connection", () => {
  test("needs a login, and a page from the server itself", async () => {
    const server = await start();
    const cookie = await register(server, "Ann");
    await expect(Player.enter(server, "")).rejects.toThrow("401");
    await expect(Player.enter(server, "open-mud=wrong")).rejects.toThrow("401");
    await expect(Player.enter(server, cookie, "https://elsewhere.example")).rejects.toThrow("403");
  });

  test("replaces the same person's earlier one, without a gap", async () => {
    const server = await start();
    const cookie = await register(server, "Ann");
    const first = await Player.enter(server, cookie);
    await first.do('create character "Ann"');
    const second = await Player.enter(server, cookie);
    await first.closed;
    expect(first.messages.at(-1)).toEqual({ type: "stopped", reason: "taken over" });
    expect(await second.do("who")).toContain("Ann");
  });

  test("ends when its login does", async () => {
    const server = await start();
    const cookie = await register(server, "Ann");
    const player = await Player.enter(server, cookie);
    await ask(server, "logout", {}, { Cookie: cookie });
    await player.closed;
    expect(player.messages.at(-1)).toEqual({ type: "stopped", reason: "logged out" });
    await expect(Player.enter(server, cookie)).rejects.toThrow("401");
  });

  test.each(["{", "[]", '{"type":"backup"}', '{"type":"restore","text":""}', '{"type":"command","line":5}', '{"type":"save edit","edit":null}'])("ends when it sends %s", async (data) => {
    const player = await Player.join(await start(), "Ann");
    player.socket.send(data);
    expect(await player.closed).toBe(1008);
  });

  test("is slowed down when it sends too much, then ended", async () => {
    const player = await Player.join(await start(), "Ann");
    for (let count = 0; count < 200; count += 1) player.send({ type: "command", line: "look" });
    expect(await player.closed).toBe(1008);
    expect(player.heard.join("\n")).toContain("That was too fast");
  });

  test("cannot make a player an administrator", async () => {
    const player = await Player.join(await start(), "Ann");
    expect(await player.do("time 20")).toContain("Only an administrator");
    expect(await player.do("dice 5")).toContain("Only an administrator");
  });
});

describe("requests", () => {
  test("from other sites are refused", async () => {
    const server = await start();
    const values = { name: "Ann", password: PASSWORD, code: server.accounts.invite() };
    expect((await ask(server, "register", values, { Origin: "https://elsewhere.example" })).status).toBe(403);
    expect(server.accounts.list()).toEqual([]);
  });

  test("that are too long or not JSON are refused", async () => {
    const server = await start();
    expect((await ask(server, "login", { name: "x".repeat(20_000) })).status).toBe(413);
    const response = await fetch(`${server.address}/api/login`, { method: "POST", headers: { Origin: server.address }, body: "{" });
    expect(response.status).toBe(400);
  });

  test("only reach the site's own files", async () => {
    const server = await start();
    expect((await fetch(`${server.address}/`)).headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    for (const path of ["/world.db", "/..%2fpackage.json", "/%2e%2e/package.json", "/src/server/main.ts"]) expect((await fetch(server.address + path)).status).toBe(404);
  });

  test("set a cookie that scripts and other sites cannot use", async () => {
    const values = (server: Server): Record<string, string> => ({ name: "Ann", password: PASSWORD, code: server.accounts.invite() });
    const setCookie = async (server: Server, address: string): Promise<string | null> => (await fetch(`${address}/api/register`, {
      method: "POST", headers: { Origin: server.address }, body: JSON.stringify(values(server)),
    })).headers.get("set-cookie");
    const local = await start();
    expect(await setCookie(local, local.address)).toMatch(/^open-mud=[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Strict$/);
    const secure = await start({ address: "https://mud.example.org", port: 18787 });
    expect(await setCookie(secure, "http://127.0.0.1:18787")).toMatch(/^__Host-open-mud=.*; HttpOnly; SameSite=Strict; Secure$/);
  });

  test("for an invitation need the administrator", async () => {
    const server = await start();
    expect((await ask(server, "invite")).status).toBe(401);
    expect((await ask(server, "invite", {}, { Cookie: await register(server, "Ann") })).status).toBe(403);
    const { body } = await ask(server, "invite", {}, { Cookie: await register(server, "Root", true) });
    expect((await ask(server, "register", { name: "Ben", password: PASSWORD, code: body.code.toUpperCase() })).body).toEqual({ name: "Ben", isAdmin: false });
  });

  test("keep passwords off open networks", async () => {
    await expect(start({ address: "http://mud.example.org" })).rejects.toThrow("https://");
  });
});

describe("accounts", () => {
  let now = 1_000_000;
  let accounts: Accounts;
  beforeEach(() => {
    now = 1_000_000;
    accounts = new Accounts(openDatabase(":memory:"), () => now);
  });
  const signUp = (name: string, password = PASSWORD, code = accounts.invite()): Promise<string> => accounts.register(name, password, code, "here");

  test("need an invitation that is unused and in date", async () => {
    await expect(signUp("Ann", PASSWORD, "nonsense")).rejects.toThrow("invitation code");
    const code = accounts.invite();
    await signUp("Ann", PASSWORD, code);
    await expect(signUp("Ben", PASSWORD, code)).rejects.toThrow("invitation code");
    const old = accounts.invite();
    now += 8 * 24 * 60 * 60 * 1000;
    await expect(signUp("Ben", PASSWORD, old)).rejects.toThrow("invitation code");
  });

  test("cannot share an invitation by asking twice at once", async () => {
    const code = accounts.invite();
    const results = await Promise.allSettled([signUp("Ann", PASSWORD, code), signUp("Ben", PASSWORD, code)]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(accounts.list()).toHaveLength(1);
  });

  test("have one administrator, whatever codes are left over", async () => {
    const [first, second] = [accounts.invite(true), accounts.invite(true)];
    expect(accounts.withToken(await signUp("Ann", PASSWORD, first))?.isAdmin).toBe(true);
    await expect(signUp("Ben", PASSWORD, second)).rejects.toThrow("invitation code");
  });

  test.each([
    ["short", "at least 15"], ["aaaaaaaaaaaaaaaaaaaa", "easy to guess"], ["Password12345678", "easy to guess"],
    ["ann ann ann ann ann", "easy to guess"], ["x".repeat(201), "under 200"],
  ])("refuse the password %s", async (password, reason) => {
    await expect(signUp("Ann", password)).rejects.toThrow(reason);
  });

  test.each(["", "ab", "<b>Ann</b>", "x".repeat(31), "Ann\nBen"])("refuse the name %j", async (name) => {
    await expect(signUp(name)).rejects.toThrow("3 to 30");
  });

  test("treat names that differ only in capitals as one", async () => {
    await signUp("Ann");
    await expect(signUp("ANN")).rejects.toThrow("taken");
    expect(accounts.withToken(await accounts.logIn("aNN", PASSWORD, "here"))?.name).toBe("Ann");
  });

  test("give the same answer for a wrong name and a wrong password", async () => {
    await signUp("Ann");
    const [wrongName, wrongPassword] = await Promise.all(["Ben", "Ann"].map((name) => accounts.logIn(name, "not the password", "here").catch((error: Error) => error.message)));
    expect(wrongName).toBe(wrongPassword);
  });

  test("stop guesses, but not their owner elsewhere, and only for a while", async () => {
    await signUp("Ann");
    const guess = (): Promise<string> => accounts.logIn("Ann", "not the password", "far away").catch((error: Error) => error.message);
    const answers = await Promise.all(Array.from({ length: 10 }, guess));
    expect(answers.filter((answer) => answer.includes("too many"))).toHaveLength(4);
    await expect(accounts.logIn("Ann", PASSWORD, "far away")).rejects.toThrow("too many");
    await accounts.logIn("Ann", PASSWORD, "home");
    now += 3 * 60 * 1000;
    await accounts.logIn("Ann", PASSWORD, "far away");
  });

  test("log out everywhere when the password changes, and after thirty days", async () => {
    const token = await signUp("Ann");
    const { id } = accounts.withToken(token)!;
    await expect(accounts.changePassword(id, "wrong", "another quite long one")).rejects.toThrow("not right");
    const next = await accounts.changePassword(id, PASSWORD, "another quite long one");
    expect(accounts.withToken(token)).toBeUndefined();
    expect(accounts.withToken(next)?.name).toBe("Ann");
    now += 31 * 24 * 60 * 60 * 1000;
    expect(accounts.withToken(next)).toBeUndefined();
  });

  test("can be reset, closed and opened by whoever runs the server", async () => {
    const token = await signUp("Ann");
    accounts.setClosed("ann", true);
    expect(accounts.withToken(token)).toBeUndefined();
    await expect(accounts.logIn("Ann", PASSWORD, "here")).rejects.toThrow("closed");
    accounts.setClosed("ann", false);
    await accounts.logIn("Ann", await accounts.resetPassword("Ann"), "here");
    await expect(accounts.logIn("Ann", PASSWORD, "here")).rejects.toThrow("do not match");
    expect(() => accounts.setClosed("Zed", true)).toThrow("no account");
  });

  test("never keep a password, code or token as it is", async () => {
    const database = openDatabase(":memory:");
    const kept = new Accounts(database);
    const [unused, token] = [kept.invite(), await kept.register("Ann", PASSWORD, kept.invite(), "here")];
    const everything = JSON.stringify(["accounts", "sessions", "invitations"].map((table) => database.prepare(`SELECT * FROM ${table}`).all()));
    for (const secret of [PASSWORD, token, unused, unused.replaceAll("-", "")]) expect(everything).not.toContain(secret);
  });
});

test("an allowance comes back with time", () => {
  let now = 0;
  const allowance = new Allowance(2, 100, () => now);
  expect([1, 2, 3].map(() => allowance.spend("a"))).toEqual([true, true, false]);
  expect(allowance.spend("b")).toBe(true);
  now = 100;
  expect([1, 2].map(() => allowance.spend("a"))).toEqual([true, false]);
});
