// The server's one file: the shared world, and the accounts that use it.
import { DatabaseSync } from "node:sqlite";
import type { Storage } from "../engine/host.ts";
import type { Change, Records, StateRecord } from "../engine/state.ts";

/** The tables' own shape. What the world's records mean can change without it. */
const LAYOUT = 1;
const BUSY_MS = 5000;

const TABLES = `
  CREATE TABLE records (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID;
  CREATE TABLE owner (turn INTEGER NOT NULL) STRICT;
  INSERT INTO owner VALUES (0);
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    folded_name TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    is_closed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_by_account ON sessions (account);
  CREATE TABLE invitations (
    code_hash TEXT PRIMARY KEY,
    is_for_admin INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
`;

/** Another server has opened the same world, so this one must stop. */
export class WorldTakenError extends Error {
  constructor() {
    super("Another server has opened this world, so this one has stopped.");
  }
}

export function openDatabase(path: string): DatabaseSync {
  const database = new DatabaseSync(path);
  // A saved command survives a power cut, not only a crash.
  database.exec(`PRAGMA busy_timeout = ${BUSY_MS}; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;`);
  inTransaction(database, () => {
    const { user_version: layout } = database.prepare("PRAGMA user_version").get() as { user_version: number };
    if (layout > LAYOUT) throw new Error("This world was made by a newer version of the server.");
    if (layout === 0) database.exec(`${TABLES} PRAGMA user_version = ${LAYOUT};`);
  });
  return database;
}

/** Says that a server is using this world. The system lets go of the mark however the server ends. */
export function markInUse(path: string): () => void {
  const lock = openLock(path);
  lock.exec("BEGIN");
  lock.prepare("SELECT * FROM lock").all();
  return () => lock.close();
}

/** Keeps servers away while the world's file is replaced. Throws if one is using it. */
export function lockAgainstServers(path: string): () => void {
  const lock = openLock(path);
  try {
    lock.exec("PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE");
  } catch {
    lock.close();
    throw new Error("The server is using this world. Stop it first, then try again.");
  }
  return () => lock.close();
}

/** Many servers can read this small file at once, and nobody can write to it meanwhile. */
function openLock(path: string): DatabaseSync {
  const lock = new DatabaseSync(`${path}.lock`);
  lock.exec(`PRAGMA busy_timeout = ${BUSY_MS}; CREATE TABLE IF NOT EXISTS lock (unused INTEGER) STRICT;`);
  return lock;
}

export function inTransaction<Result>(database: DatabaseSync, work: () => Result): Result {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

/** Makes this server the world's owner. Any earlier one can no longer save. */
export function worldStorage(database: DatabaseSync): Storage {
  const { turn } = database.prepare("UPDATE owner SET turn = turn + 1 RETURNING turn").get() as { turn: number };
  const owner = database.prepare("SELECT turn FROM owner");
  const put = database.prepare("INSERT INTO records VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value");
  const remove = database.prepare("DELETE FROM records WHERE key = ?");

  const writeAsOwner = (work: () => void): void => inTransaction(database, () => {
    if ((owner.get() as { turn: number }).turn !== turn) throw new WorldTakenError();
    work();
  });

  return {
    async load(): Promise<Records> {
      const rows = database.prepare("SELECT key, value FROM records").all() as { key: string; value: string }[];
      return new Map(rows.map(({ key, value }) => [key, JSON.parse(value) as StateRecord]));
    },
    async save(changes: Change[]): Promise<void> {
      writeAsOwner(() => {
        for (const { key, value } of changes) {
          if (value === null) remove.run(key);
          else put.run(key, JSON.stringify(value));
        }
      });
    },
    async replaceAll(records: Records): Promise<void> {
      writeAsOwner(() => {
        database.exec("DELETE FROM records");
        for (const [key, value] of records) put.run(key, JSON.stringify(value));
      });
    },
  };
}
