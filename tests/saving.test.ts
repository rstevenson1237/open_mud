import "fake-indexeddb/auto";
import { describe, expect, test, vi } from "vitest";
import { openStorage, TakenOverError } from "../src/browser/storage.ts";
import { Host } from "../src/engine/host.ts";
import type { FromHost, Storage } from "../src/engine/host.ts";
import { makeBackup, readBackup } from "../src/engine/state.ts";
import type { StateRecord } from "../src/engine/state.ts";
import { shipped, TestWorld } from "./helpers.ts";

const coin: StateRecord = { kind: "item", at: "p:a" };

describe("browser storage", () => {
  test("gives back what was saved", async () => {
    const storage = await openStorage("round-trip");
    await storage.save([{ key: "item/p:coin", value: coin }, { key: "item/p:gone", value: coin }]);
    await storage.save([{ key: "item/p:gone", value: null }]);
    expect(await (await openStorage("round-trip")).load()).toEqual(new Map([["item/p:coin", coin]]));
  });

  test("stops an earlier owner from saving", async () => {
    const earlier = await openStorage("owners");
    const later = await openStorage("owners");
    await expect(earlier.save([{ key: "item/p:coin", value: coin }])).rejects.toThrow(TakenOverError);
    await expect(earlier.replaceAll(new Map())).rejects.toThrow(TakenOverError);
    expect(await later.load()).toEqual(new Map());
  });
});

describe("the host", () => {
  const working: Storage = { load: async () => new Map(), save: async () => {}, replaceAll: async () => {} };

  test("forgets a command that could not be saved, and tells nobody", async () => {
    const save = vi.fn(working.save);
    const host = await Host.open({ shipped }, { ...working, save }, () => {});
    const heard: FromHost[] = [];
    await host.connect("ann", (message) => heard.push(message));
    save.mockRejectedValueOnce(new Error("disk full"));
    heard.length = 0;
    await expect(host.command("ann", 'create character "Ann"')).rejects.toThrow("disk full");
    expect(heard).toEqual([]);
    await host.command("ann", 'create character "Ann"');
    expect(JSON.stringify(heard)).toContain("You are now Ann.");
  });

  test("restores a backup, and keeps the world when a file is damaged", async () => {
    const host = await Host.open({ shipped }, working, () => {});
    await host.connect("ann", () => {});
    await host.command("ann", 'create character "Ann"');
    const backup = await host.backup();
    await host.command("ann", 'create character "Beth"');
    await expect(host.restore("{}")).rejects.toThrow("not an Open Mud backup");
    expect(await host.backup()).toContain("Beth");
    await host.restore(backup);
    expect(readBackup(await host.backup())).toEqual(readBackup(backup));
  });
});

describe("backups", () => {
  const withRecords = (records: unknown, format = 2): string => JSON.stringify({ openMud: "world backup", format, records });

  test("survive a round trip", () => {
    const world = new TestWorld();
    world.connect("ann");
    world.do("ann", 'create character "Ann"', "go emberfall", "n", "n", "take lantern");
    expect(readBackup(JSON.stringify(makeBackup(world.records, "")))).toEqual(world.records);
  });

  test.each([
    ["not JSON", "hello", "not an Open Mud backup"],
    ["null", "null", "not an Open Mud backup"],
    ["a later format", withRecords([], 99), "save format 99"],
    ["an unknown record", withRecords([["x", { kind: "x" }]]), "damaged"],
    ["a mismatched key", withRecords([["item/p:a", { kind: "user", ghostAt: "void" }]]), "damaged"],
    ["a missing character", withRecords([["user/you", { kind: "user", ghostAt: "void", character: "void:x@1" }]]), "damaged"],
  ])("refuse %s", (_, text, message) => expect(() => readBackup(text)).toThrow(message));
});
