import { afterEach, describe, expect, test } from "vitest";
import type { Server } from "../src/server/server.ts";
import { expectedPath, readSession, shipped, TestWorld, transcribe } from "./helpers.ts";
import { openTestServer, Player } from "./server-helpers.ts";

let server: Server | undefined;
afterEach(() => server?.close());

// All begin by stopping the world's clock, which takes an administrator.
describe.each(["first-visit", "living", "contests", "english", "portal", "mysteries"])("the %s session", (name) => {
  test("gives its recorded output in the engine alone", async () => {
    const world = new TestWorld({ shipped, root: "you" });
    const messages = [world.connect("you"), ...(await readSession(name)).map((line) => world.do("you", line))].flat();
    await expect(`${messages.map(transcribe).join("\n")}\n`).toMatchFileSnapshot(expectedPath(name));
  });

  test("gives its recorded output on the server", async () => {
    server = await openTestServer({ linesAtOnce: 1000 });
    const player = await Player.join(server, "Administrator", { isAdmin: true });
    // The server describes the surroundings after every command, even a mistaken one.
    for (const line of await readSession(name)) await player.do(line);
    await expect(`${player.heard.join("\n")}\n`).toMatchFileSnapshot(expectedPath(name));
  });
});
