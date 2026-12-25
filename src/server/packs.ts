import { readdir, readFile } from "node:fs/promises";
import type { PackFile } from "../engine/content.ts";

const PACKS = new URL("../../packs/", import.meta.url);

export async function readPackFiles(): Promise<PackFile[]> {
  const names = (await readdir(PACKS)).filter((name) => name.endsWith(".md")).sort();
  return Promise.all(names.map(async (name) => ({ name, text: await readFile(new URL(name, PACKS), "utf8") })));
}
