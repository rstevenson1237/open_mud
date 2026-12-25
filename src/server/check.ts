// Checks every pack: npm run check
import { loadContent } from "../engine/content.ts";
import { readPackFiles } from "./packs.ts";

const { content, problems } = loadContent(await readPackFiles());
for (const { severity, file, line, message } of problems) console.error(`packs/${file}:${line} ${severity}: ${message}`);
if (problems.length) process.exitCode = 1;
else console.log(`${content.regions.size} regions, ${content.locations.size} locations and ${content.items.size} items. No problems.`);
