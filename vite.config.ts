import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** Only the site's own files may run or load. localhost is for the test server. */
const CONTENT_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src data:",
  "connect-src 'self' ws://localhost:*",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Added to the built site only, because the development server needs inline code. */
const contentPolicy: Plugin = {
  name: "content-policy",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_POLICY }, injectTo: "head-prepend" },
  ],
};

export default defineConfig({
  // Relative addresses let the site live in a folder, as it does on GitHub Pages.
  base: "./",
  // The usual browser build of this package needs a page, and packs are read in a worker.
  resolve: { alias: { "decode-named-character-reference": here("node_modules/decode-named-character-reference/index.js") } },
  build: { target: "es2023", assetsInlineLimit: 0 },
  worker: { format: "es" },
  plugins: [contentPolicy],
  test: { include: ["tests/*.test.ts"] },
});
