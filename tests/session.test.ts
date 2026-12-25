import { afterEach, expect, test } from "vitest";
import WebSocket from "ws";
import type { FromHost } from "../src/engine/host.ts";
import { startTestServer } from "../src/server/test-server.ts";
import type { TestServer } from "../src/server/test-server.ts";
import { expectedPath, readSession, TestWorld, transcribe } from "./helpers.ts";

let server: TestServer | undefined;
afterEach(() => server?.close());

test("the engine alone gives the recorded output", async () => {
  const world = new TestWorld();
  const messages = [world.connect("you"), ...(await readSession("first-visit")).map((line) => world.do("you", line))].flat();
  await expect(`${messages.map(transcribe).join("\n")}\n`).toMatchFileSnapshot(expectedPath("first-visit"));
});

test("the server gives the recorded output", async () => {
  server = await startTestServer(0);
  const lines = await readSession("first-visit");
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}`);
  const heard: string[] = [];
  // The server describes the surroundings after every command, even a mistaken one.
  let answersLeft = lines.length + 1;
  await new Promise<void>((resolve, reject) => {
    socket.on("error", reject);
    socket.on("open", () => lines.forEach((line) => socket.send(JSON.stringify({ type: "command", line }))));
    socket.on("message", (data) => {
      const message = JSON.parse(String(data)) as FromHost;
      if (message.type === "output") heard.push(...message.messages.map(transcribe));
      if (message.type === "surroundings" && --answersLeft === 0) resolve();
    });
  });
  await expect(`${heard.join("\n")}\n`).toMatchFileSnapshot(expectedPath("first-visit"));
});

test("the server refuses anything but commands", async () => {
  server = await startTestServer(0);
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}`);
  socket.on("open", () => socket.send('{"type":"backup"}'));
  const code = await new Promise((resolve) => socket.on("close", resolve));
  expect(code).toBe(1008);
});
