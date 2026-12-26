// Runs the multi-user server: npm start
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { readShipped } from "./packs.ts";
import { startServer } from "./server.ts";
import type { Server } from "./server.ts";
import { readSite } from "./site.ts";

const { OPEN_MUD_FOLDER = "world", OPEN_MUD_ADDRESS, OPEN_MUD_PROXY, HOST = "127.0.0.1", PORT = "8787" } = process.env;

async function start(): Promise<Server> {
  await mkdir(OPEN_MUD_FOLDER, { recursive: true, mode: 0o700 });
  return startServer({
    file: join(OPEN_MUD_FOLDER, "world.db"),
    port: Number(PORT),
    host: HOST,
    ...(OPEN_MUD_ADDRESS && { address: OPEN_MUD_ADDRESS }),
    isBehindProxy: OPEN_MUD_PROXY === "yes",
    backups: join(OPEN_MUD_FOLDER, "backups"),
    site: await readSite(new URL("../../dist/", import.meta.url)),
    world: { shipped: await readShipped() },
  });
}

try {
  const server = await start();
  console.log(`Open Mud is running at ${server.address}\nThe world is saved in ${join(OPEN_MUD_FOLDER, "world.db")}. Press Ctrl and C to stop.`);
  if (!server.accounts.hasAdmin()) {
    console.log(`\nNobody runs this world yet. To become its administrator, open the address above,\nchoose "Create an account", and use this code: ${server.accounts.invite(true)}`);
  }
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void server.close());
  await server.stopped;
  console.log("Stopped. Everything is saved.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
