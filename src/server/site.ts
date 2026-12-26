import { readdir, readFile } from "node:fs/promises";
import { extname } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export interface SiteFile {
  type: string;
  content: Buffer;
  /** Its name changes whenever it does. */
  isLasting: boolean;
}

/** Reads the built site once, so no address can reach any other file. */
export async function readSite(folder: URL): Promise<Map<string, SiteFile>> {
  const names = (await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.slice(folder.pathname.length).replace(/^\/+/, ""));
  const files = await Promise.all(names.map(async (name): Promise<[string, SiteFile]> => {
    const content = await readFile(new URL(name, folder));
    return [`/${name}`, { type: TYPES[extname(name)] ?? "application/octet-stream", content, isLasting: name.startsWith("assets/") }];
  }));
  const site = new Map(files);
  const page = site.get("/index.html");
  if (!page) throw new Error('The site has not been built yet. Run "npm run build" first.');
  // The same page serves the solo world, so it must be told that this is a server.
  const content = Buffer.from(page.content.toString("utf8").replace("<html ", '<html data-host="server" '));
  site.set("/", { ...page, content });
  site.delete("/index.html");
  return site;
}
