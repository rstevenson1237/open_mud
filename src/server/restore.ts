// Puts a backup in the place of the world: npm run restore
import { existsSync } from "node:fs";
import { copyFile, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Engine } from "../engine/engine.ts";
import type { Shipped } from "../engine/shelf.ts";
import { makeBackup, readBackup } from "../engine/state.ts";
import type { Records } from "../engine/state.ts";
import { lockAgainstServers, openDatabase, worldStorage } from "./database.ts";

/** What a database file and its helpers are called. */
const ENDINGS = ["", "-wal", "-shm"];

/** The names of the backups, oldest first. */
export async function listBackups(folder: string): Promise<string[]> {
  return existsSync(folder) ? (await readdir(folder)).filter((name) => name.endsWith(".db")).sort() : [];
}

/**
 * Checks the backup before it touches the world, and keeps the world that it
 * replaces. Returns where that went.
 */
export async function restore(file: string, backup: string, shipped: Shipped, now = new Date()): Promise<string | undefined> {
  if (!existsSync(backup)) throw new Error(`There is no backup at ${backup}.`);
  const unlock = lockAgainstServers(file);
  const ready = `${file}.restoring`;
  try {
    await copyFile(backup, ready);
    await prepare(ready, shipped);
    const replaced = existsSync(file) ? join(dirname(backup), `replaced-${now.toISOString().replace(/[:.]/g, "-")}.db`) : undefined;
    // Together, the old files still hold everything, even if they are damaged.
    if (replaced) for (const ending of ENDINGS) if (existsSync(file + ending)) await rename(file + ending, replaced + ending);
    await rename(ready, file);
    return replaced;
  } finally {
    for (const ending of ENDINGS) await rm(ready + ending, { force: true });
    unlock();
  }
}

/** Throws unless the copy is whole and the game can open it. Then everyone in it has to log in again. */
async function prepare(copy: string, shipped: Shipped): Promise<void> {
  const damaged = new Error(`${basename(copy, ".restoring")} was not changed, because the backup is damaged. Try an older one.`);
  let database;
  try {
    database = openDatabase(copy);
  } catch {
    throw damaged;
  }
  try {
    const { integrity_check: verdict } = database.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
    if (verdict !== "ok") throw new Error(verdict);
    const records: Records = await worldStorage(database).load();
    new Engine({ shipped }, readBackup(JSON.stringify(makeBackup(records, ""))));
    // Codes that have been used since must not work again.
    database.exec("DELETE FROM sessions; DELETE FROM invitations;");
  } catch {
    throw damaged;
  } finally {
    database.close();
  }
}
