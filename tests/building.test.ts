import { readFile } from "node:fs/promises";
import { beforeEach, describe, expect, test } from "vitest";
import { compareLines } from "../src/engine/diff.ts";
import type { EditorSave } from "../src/engine/builder.ts";
import { readBackup } from "../src/engine/state.ts";
import { expectedPath, readSession, shipped, TestWorld, transcribe } from "./helpers.ts";

const emberfall = shipped.packs.find(({ name }) => name === "emberfall.md")!.text;

let world: TestWorld;
beforeEach(() => {
  world = new TestWorld({ shipped, root: "root" });
  world.connect("root");
  world.do("root", 'create character "Rue"', "go emberfall", "n");
});

const save = (user: string, edit: EditorSave) => {
  const outcome = world.engine.saveEdit(user, edit, "");
  world.engine.commit(outcome);
  return outcome;
};

test("the building session gives its recorded output", async () => {
  const solo = new TestWorld({ shipped, root: "you" });
  const messages = [solo.connect("you"), ...(await readSession("building")).map((line) => solo.do("you", line))].flat();
  await expect(`${messages.map(transcribe).join("\n")}\n`).toMatchFileSnapshot(expectedPath("building"));
});

describe("files", () => {
  test("come back identical after an export and an import, notes included", () => {
    expect(world.export("root", "emberfall")).toBe(emberfall);
    expect(world.import("root", "emberfall.md", emberfall)).toContain("same as what is live");

    world.do("root", 'change fountain { name "Dry Fountain" }', "publish");
    const edited = world.export("root", "emberfall");
    expect(edited).toBe(emberfall.replace('name "Old Fountain"', 'name "Dry Fountain"'));

    const elsewhere = new TestWorld({ shipped, root: "root" });
    elsewhere.connect("root");
    expect(elsewhere.import("root", "any name.md", edited)).toContain("2 lines differ");
    elsewhere.do("root", "publish emberfall");
    expect(elsewhere.export("root", "emberfall")).toBe(edited);
  });

  test("never replace unpublished work", () => {
    world.do("root", "remove fountain");
    expect(world.import("root", "emberfall.md", emberfall)).toContain("unpublished draft");
    expect(world.export("root", "emberfall")).not.toContain("item fountain");
  });

  test("can hold a list of changes, carried out together or not at all", () => {
    const list = 'create item cup { description "A cup" }\nchange fountain { name "Fish Fountain" }\n';
    expect(world.import("root", "list.kdl", `${list}remove nothing-here`)).toContain("nothing called");
    expect(world.read("root", "changes")).toContain("no draft");
    world.import("root", "list.kdl", list);
    expect(world.read("root", "publish", "look")).toContain("You see: Cup");
  });

  test("with mistakes name the line, and change nothing", () => {
    expect(world.import("root", "bad.kdl", "create item cup\nchange (")).toContain("line 2");
    expect(world.import("root", "notes.md", "# Nothing")).toContain("no KDL");
  });

  test("can add a region", () => {
    const text = '```kdl\npack mill version="1" format=1\nregion mill { name "Mill"; description "M"; entrance yard }\nlocation yard { name "Yard"; description "Y" }\n```\n';
    expect(world.import("root", "mill.md", text)).toContain("Read mill into a draft");
    world.do("root", "publish mill", "void");
    expect(world.read("root", "go mill")).toContain("Yard");
  });
});

describe("publishing", () => {
  test("is refused while the draft has mistakes, and players see no change", () => {
    world.do("root", "change market-square { exit north to=nowhere }");
    expect(world.read("root", "publish")).toContain('leads to "nowhere"');
    expect(world.read("root", "north")).toContain("Lamplighters' Row");
  });

  test("keeps where things are, and undo keeps players' progress", () => {
    world.do("root", "north", "take lantern", 'change rusty-lantern { name "Brass Lantern" }', "publish");
    expect(world.read("root", "inventory")).toContain("Brass Lantern");
    world.do("root", "undo");
    expect(world.read("root", "inventory")).toContain("Rusty Lantern");
  });

  test("retires a removed item that somebody holds", () => {
    world.do("root", "north", "take lantern", "remove rusty-lantern", "publish");
    expect(world.read("root", "inventory")).toContain("Rusty Lantern");
    expect(world.read("root", "drop lantern", "look")).toContain("Rusty Lantern");
    expect(world.read("root", "undo", "look").match(/Rusty Lantern/g)).toHaveLength(1);
  });

  test("tells the people who are there", () => {
    world.connect("ann");
    world.do("ann", "go emberfall");
    world.do("root", "remove fountain");
    expect(world.do("root", "publish").find(({ to }) => to === "ann")?.parts[0]?.text).toContain("has changed");
  });

  test("undo names versions, and stops where there are none", () => {
    world.do("root", 'change fountain { name "One" }', "publish", 'change fountain { name "Two" }', "publish");
    world.do("root", "undo");
    expect(world.read("root", "look one")).toContain("title: One");
    world.do("root", "undo");
    expect(world.export("root", "emberfall")).toBe(emberfall);
    expect(world.read("root", "undo")).toContain("no earlier version");
    expect(world.read("root", "undo to=2", "look two")).toContain("title: Two");
    expect(world.read("root", "undo to=9")).toContain("no version 9");
  });
});

describe("who may build", () => {
  beforeEach(() => {
    world.connect("ann");
  });

  test("guests build at home, and nowhere else", () => {
    world.do("ann", "go emberfall");
    for (const line of ["create item x", "dig up x", "show", "edit file", "export", "publish emberfall", "undo void", "create region mine"]) {
      expect(world.read("ann", line), line).toMatch(/cannot build here|Only an administrator/);
    }
    expect(world.import("ann", "emberfall.md", emberfall)).toContain("cannot build here");
    expect(world.engine.saveEdit("ann", { region: "emberfall", before: emberfall, text: "" }, "").changes).toEqual([]);
    expect(world.read("ann", "home", "dig up attic", "publish", "up")).toContain("Attic");
  });

  test("homes are private, and cannot be made public by guests", () => {
    world.do("ann", "home");
    const home = [...world.engine.content.regions.keys()].find((id) => id.startsWith("home-"))!;
    world.connect("bob");
    expect(world.read("bob", `go ${home}`)).toContain("nothing called");
    expect(world.read("ann", `change ${home} { visibility public }`, "publish")).toContain("Only an administrator");
    world.do("root", `change market-square { exit up to=${home}:hearth }`, "publish");
    expect(world.read("bob", "go emberfall", "n", "u")).toContain("That way is closed.");
  });
});

describe("the editor", () => {
  const open = (line: string) => {
    const { action } = world.engine.run("root", line, "");
    if (action?.type !== "edit") throw new Error("The editor did not open.");
    return action;
  };

  test("saves one definition, and reports mistakes by its own lines", () => {
    const { region, id, text } = open("edit fountain");
    const wrong = text.replace("in market-square", "in nowhere");
    const { action } = save("root", { region, id: id!, before: text, text: wrong });
    const line = wrong.split("\n").findIndex((row) => row.includes("item fountain")) + 1;
    expect(action).toMatchObject({ type: "saved", problems: [{ line, message: expect.stringContaining("nowhere") }] });
  });

  test("refuses text it cannot read, or that changed meanwhile", () => {
    const { region, id, text } = open("edit fountain");
    expect(save("root", { region, id: id!, before: text, text: "item (" }).action).toMatchObject({ type: "not saved", problems: [{ line: 1 }] });
    world.do("root", 'change fountain { name "Other" }');
    expect(save("root", { region, id: id!, before: text, text: `${text} ` }).action).toMatchObject({ type: "not saved" });
  });

  test("saves a whole file", () => {
    const { region, text } = open("edit file");
    save("root", { region, before: text, text: text.replace("A small river town", "A small harbour town") });
    expect(world.export("root", "emberfall")).toContain("A small harbour town");
  });
});

test("a world saved by stage 3 still opens, with its story and characters", async () => {
  const records = readBackup(await readFile(new URL("./sessions/stage-3-backup.json", import.meta.url), "utf8"));
  const old = new TestWorld({ shipped, root: "you" }, records);
  old.connect("you");
  expect(old.read("you", "inventory")).toContain("Warden's Token");
  expect(old.read("you", "stats")).toContain("physical 40");
  expect(old.read("you", "time")).toContain("Time is stopped");
  expect(old.read("you", "south", "look")).toContain("Exits: south, north, east, west, cellar.");
});

test("a world saved by stage 2 still opens, with its homes and changed regions", async () => {
  const records = readBackup(await readFile(new URL("./sessions/stage-2-backup.json", import.meta.url), "utf8"));
  const old = new TestWorld({ shipped, root: "you" }, records);
  expect(old.connect("you").map(transcribe).join("\n")).toContain("newer emberfall");
  expect(old.read("you", "inventory")).toContain("Rusty Lantern");
  expect(old.read("you", "look")).toContain("Lamplighters' Row");
  expect(old.read("you", "home", "north")).toContain("Garden");
  old.do("you", "undo emberfall to=0", "time 9", "void", "go emberfall");
  expect(old.read("you", "north")).toContain("Also here: Old Marta");
});

test("a world saved by stage 1 still opens", async () => {
  const records = readBackup(await readFile(new URL("./sessions/stage-1-backup.json", import.meta.url), "utf8"));
  const old = new TestWorld({ shipped, root: "you" }, records);
  old.connect("you");
  expect(old.read("you", "inventory")).toContain("Rusty Lantern");
  expect(old.read("you", "home")).toContain("The Hearth");
});

test("a newer shipped pack is mentioned, and never replaces changes made here", () => {
  world.do("root", 'change fountain { name "Mine" }', "publish");
  const packs = shipped.packs.map((pack) => ({ ...pack, text: pack.text.replace("A small river town", "A newer town") }));
  const updated = new TestWorld({ shipped: { ...shipped, packs }, root: "root" }, world.records);
  expect(updated.connect("root").map(transcribe).join()).toContain("newer emberfall");
  expect(updated.read("root", "look mine")).toContain("Mine");
  updated.do("root", "undo to=0");
  expect(updated.export("root", "emberfall")).toContain("A newer town");
});

test("comparing lines finds the smallest change", () => {
  expect(compareLines("a\nb\nc\nd", "a\nx\nc\nd\ne")).toEqual([
    { sign: "-", line: 2, text: "b" }, { sign: "+", line: 2, text: "x" }, { sign: "+", line: 5, text: "e" },
  ]);
  expect(compareLines("a", "a")).toEqual([]);
});
