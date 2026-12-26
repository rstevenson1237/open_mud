// Checks every pack: npm run check
import { loadContent } from "../engine/content.ts";
import { readShipped } from "./packs.ts";

const { packs, homeTemplate } = await readShipped();
const { content, problems } = loadContent([...packs, { name: "home-template.md", text: homeTemplate }]);
for (const { severity, file, line, message } of problems) console.error(`packs/${file}:${line} ${severity}: ${message}`);
if (problems.length) process.exitCode = 1;
else console.log(`${content.regions.size} regions, ${content.locations.size} locations, ${content.items.size} items, ${content.residents.size} characters, ${content.skills.size} skills and ${content.recipes.size} recipes. No problems.`);
