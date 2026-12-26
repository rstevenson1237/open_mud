import type { FromHost, ToHost } from "../engine/host.ts";
import type { ToWorker } from "./worker.ts";

export interface Connection {
  /** Returns false if the message could not be sent. */
  send(message: ToHost): boolean;
  /** Carries on here after another tab or device took over. */
  takeOver(): void;
}

/** What a connection tells the page: the world's own messages, and its state. */
export type Received = FromHost | { type: "connection"; isLost: boolean };

/** The solo world, which runs in this browser. */
export function openSolo(receive: (message: Received) => void): Connection {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const post = (message: ToWorker): void => worker.postMessage(message);
  worker.onmessage = ({ data }: MessageEvent<FromHost>) => receive(data);
  worker.onerror = ({ message }) => receive({ type: "stopped", reason: "failed", detail: message });
  post({ type: "open", takeOver: false });
  return {
    send: (message) => {
      post(message);
      return true;
    },
    takeOver: () => post({ type: "open", takeOver: true }),
  };
}

const FIRST_RETRY_MS = 1000;
const LONGEST_RETRY_MS = 30_000;

/** The shared world on the server that this page came from. Tries again by itself when the connection drops. */
export function openShared(receive: (message: Received) => void): Connection {
  const address = new URL("/play", location.href);
  address.protocol = address.protocol.replace("http", "ws");
  let socket: WebSocket;
  let retryMs = FIRST_RETRY_MS;
  let isLost = false;

  const open = (): void => {
    const current = new WebSocket(address);
    let isOver = false;
    socket = current;
    current.onmessage = ({ data }: MessageEvent<string>) => {
      const message = JSON.parse(data) as FromHost;
      if (isLost) receive({ type: "connection", isLost: false });
      isLost = false;
      retryMs = FIRST_RETRY_MS;
      isOver = message.type === "stopped";
      receive(message);
    };
    current.onclose = () => {
      if (isOver) return;
      if (!isLost) receive({ type: "connection", isLost: true });
      isLost = true;
      // Spread out, so that everyone does not return at the same moment.
      setTimeout(retry, retryMs * (0.5 + Math.random()));
      retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
    };
  };

  /** A refused connection says nothing about why, so ask whether the session is over. */
  const retry = async (): Promise<void> => {
    const session = await fetch("/api/session").then((response) => response.json() as Promise<unknown>).catch(() => undefined);
    if (session === null) receive({ type: "stopped", reason: "logged out" });
    else open();
  };

  open();
  return {
    send: (message) => {
      if (socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    takeOver: open,
  };
}
