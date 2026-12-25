import type { Storage } from "../engine/host.ts";
import type { Change, Records, StateRecord } from "../engine/state.ts";

/** The database's own shape. What the records mean can change without it. */
const DATABASE_LAYOUT = 1;
const RECORDS = "records";
const OWNER = "owner";
const OWNER_KEY = "turn";

export class TakenOverError extends Error {}

/**
 * Keeps the world in IndexedDB. Opening it makes this tab the owner, and any
 * earlier owner can no longer save, so two tabs never overwrite each other.
 */
export async function openStorage(name: string): Promise<Storage> {
  const database = await openDatabase(name);
  let turn = 0;
  await write(database, async (transaction) => {
    const owner = transaction.objectStore(OWNER);
    turn = (((await result(owner.get(OWNER_KEY))) as number | undefined) ?? 0) + 1;
    owner.put(turn, OWNER_KEY);
  });

  const writeAsOwner = (work: (records: IDBObjectStore) => void): Promise<void> =>
    write(database, async (transaction) => {
      if ((await result(transaction.objectStore(OWNER).get(OWNER_KEY))) !== turn) throw new TakenOverError();
      work(transaction.objectStore(RECORDS));
    });

  return {
    async load(): Promise<Records> {
      const store = database.transaction(RECORDS).objectStore(RECORDS);
      const [keys, values] = await Promise.all([result(store.getAllKeys()), result(store.getAll())]);
      return new Map(keys.map((key, index) => [String(key), values[index] as StateRecord]));
    },
    save: (changes: Change[]) =>
      writeAsOwner((records) => {
        for (const { key, value } of changes) {
          if (value === null) records.delete(key);
          else records.put(value, key);
        }
      }),
    replaceAll: (world: Records) =>
      writeAsOwner((records) => {
        records.clear();
        for (const [key, value] of world) records.put(value, key);
      }),
  };
}

function openDatabase(name: string): Promise<IDBDatabase> {
  const request = indexedDB.open(name, DATABASE_LAYOUT);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(RECORDS);
    request.result.createObjectStore(OWNER);
  };
  return result(request);
}

/** Finishes only when everything is saved. An error in `work` saves nothing. */
function write(database: IDBDatabase, work: (transaction: IDBTransaction) => Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([RECORDS, OWNER], "readwrite");
    let cause: unknown;
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(cause ?? transaction.error);
    work(transaction).catch((error: unknown) => {
      cause = error;
      transaction.abort();
    });
  });
}

function result<Value>(request: IDBRequest<Value>): Promise<Value> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
