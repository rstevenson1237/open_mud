import { readdir, readFile } from "node:fs/promises";
import type { Shipped } from "../engine/shelf.ts";

const PACKS = new URL("../../packs/", import.meta.url);

export async function readShipped(): Promise<Shipped> {
  const names = (await readdir(PACKS)).filter((name) => name.endsWith(".md")).sort();
  const read = (name: string): Promise<string> => readFile(new URL(name, PACKS), "utf8");
  return {
    packs: await Promise.all(names.map(async (name) => ({ name, text: await read(name) }))),
    homeTemplate: await read("templates/home.md"),
  };
}
