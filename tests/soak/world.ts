// The soak test's server. It runs apart from the players, so it can be killed.
import { shipped } from "../helpers.ts";
import { startServer } from "../../src/server/server.ts";
import { FAIR_PACKS } from "./fair.ts";

const [file = "", port = ""] = process.argv.slice(2);
const page = { type: "text/html", content: Buffer.from(""), isLasting: false };
const server = await startServer({ file, port: Number(port), site: new Map([["/", page]]), world: { shipped: { ...shipped, packs: [...shipped.packs, ...FAIR_PACKS] } } });
process.once("SIGTERM", () => void server.close());
process.send?.("ready");
