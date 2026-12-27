// The command behind npm run restore.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readShipped } from "./packs.ts";
import { listBackups, restore } from "./restore.ts";

const folder = process.env.OPEN_MUD_FOLDER ?? "world";
const file = join(folder, "world.db");
const backups = join(folder, "backups");
const [wanted] = process.argv.slice(2);

try {
  if (wanted === undefined) {
    const names = await listBackups(backups);
    console.log(names.length ? `Choose one, such as: npm run restore ${names.at(-1)}\n\n${names.join("\n")}` : `There are no backups in ${backups} yet.`);
  } else {
    const inFolder = join(backups, wanted);
    const replaced = await restore(file, existsSync(inFolder) ? inFolder : wanted, await readShipped());
    console.log(`The world is back to ${wanted}. ${replaced ? `The one it replaced is in ${replaced}.\n` : ""}Everyone has to log in again. Reports, penalties and closed accounts from after the backup are gone, so make them again if they still matter.\nType npm start to open the world.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
