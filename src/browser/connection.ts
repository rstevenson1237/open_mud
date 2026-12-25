import type { FromHost, ToHost } from "../engine/host.ts";
import type { ToWorker } from "./worker.ts";

export interface Connection {
  /** True for the solo world, which the player owns and can back up. */
  isSolo: boolean;
  send(message: ToHost): void;
  takeOver(): void;
}

/**
 * Uses the solo world, unless the address has ?server= and a port number.
 * Only this computer can be named, so a link cannot send players elsewhere.
 */
export function connect(address: URL, receive: (message: FromHost) => void): Connection {
  const port = Number(address.searchParams.get("server"));
  return Number.isInteger(port) && port > 0 && port < 65536 ? connectToServer(port, receive) : startWorker(receive);
}

function startWorker(receive: (message: FromHost) => void): Connection {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const post = (message: ToWorker): void => worker.postMessage(message);
  worker.onmessage = ({ data }: MessageEvent<FromHost>) => receive(data);
  worker.onerror = ({ message }) => receive({ type: "stopped", reason: "failed", detail: message });
  post({ type: "open", takeOver: false });
  return { isSolo: true, send: post, takeOver: () => post({ type: "open", takeOver: true }) };
}

function connectToServer(port: number, receive: (message: FromHost) => void): Connection {
  const socket = new WebSocket(`ws://localhost:${port}`);
  socket.onmessage = ({ data }: MessageEvent<string>) => receive(JSON.parse(data) as FromHost);
  socket.onclose = () => receive({ type: "stopped", reason: "failed", detail: "The server closed the connection." });
  return { isSolo: false, send: (message) => socket.send(JSON.stringify(message)), takeOver: () => {} };
}
