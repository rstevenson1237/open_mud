import { describe, expect, test } from "vitest";
import { loadContent } from "../src/engine/content.ts";
import { TestWorld } from "./helpers.ts";

function worldWith(name: string): TestWorld {
  const world = new TestWorld();
  world.connect("ann");
  world.do("ann", `create character "${name}"`);
  return world;
}

describe("ghosts", () => {
  test("can travel and look, but not speak or take", () => {
    const world = new TestWorld();
    world.connect("ann");
    expect(world.read("ann", "go emberfall", "north")).toContain("Market Square");
    expect(world.read("ann", "say hello")).toContain("Ghosts can only watch");
    expect(world.read("ann", "north", "take lantern")).toContain("Ghosts can only watch");
  });

  test("are counted but not named", () => {
    const world = worldWith("Ann");
    world.connect("bob");
    expect(world.read("ann", "look")).toContain("One ghost is watching.");
  });
});

describe("speech", () => {
  test("reaches people in the same place only", () => {
    const world = worldWith("Ann");
    world.connect("bob");
    expect(world.do("ann", "say hi").map(({ to }) => to)).toEqual(["ann", "bob"]);
    world.do("ann", "go emberfall");
    expect(world.do("ann", "say hi").map(({ to }) => to)).toEqual(["ann"]);
  });

  test("keeps markup and quotes as typed", () => {
    const said = worldWith("Ann").do("ann", 'say **loud** [x](cmd:"void") "ok"')[0];
    expect(said?.parts).toEqual([{ text: 'You say, “**loud** [x](cmd:"void") "ok"”' }]);
  });

  test("loses marks that reverse or hide text", () => {
    expect(worldWith("Ann").read("ann", "say a\u202Eb\u200Bc")).toBe("speech: You say, “abc”");
  });
});

describe("items", () => {
  test("can be held by one character at a time", () => {
    const world = worldWith("Ann");
    world.connect("bob");
    world.do("bob", 'create character "Bob"');
    for (const user of ["ann", "bob"]) world.do(user, "go emberfall", "n", "n");
    expect(world.read("ann", "take lantern")).toContain("You take the Rusty Lantern");
    expect(world.read("bob", "take lantern")).toContain("You see nothing called");
  });

  test("stay with the version of a character that belongs to their region", () => {
    const world = worldWith("Ann");
    world.do("ann", "go emberfall", "n", "n", "take lantern", "void");
    expect(world.read("ann", "inventory")).toContain("carrying nothing");
    expect(world.read("ann", "go emberfall")).toContain("The Gatehouse");
    expect(world.read("ann", "inventory")).toContain("Rusty Lantern");
  });

  test("that are scenery stay put", () => {
    expect(worldWith("Ann").read("ann", "go emberfall", "n", "take fountain")).toContain("will not move");
  });
});

describe("characters", () => {
  test("have one awake version, however often they travel", () => {
    const world = worldWith("Ann");
    world.do("ann", "go emberfall", "void", "go emberfall", "void", "go emberfall");
    const versions = [...world.records.values()].filter(({ kind }) => kind === "character");
    expect(versions.map((version) => "awake" in version && [version.region, version.awake])).toEqual([["void", false], ["emberfall", true]]);
  });

  test("are found where they were left after switching", () => {
    const world = worldWith("Ann");
    world.do("ann", "void");
    world.do("ann", 'create character "Beth"', "go emberfall", "n", "play Ann");
    expect(world.engine.surroundings("ann")).toMatchObject({ character: "Ann", place: "The Void" });
    expect(world.read("ann", "play Beth")).toContain("Market Square");
  });

  test("cannot share a name, in any case or width", () => {
    const world = worldWith("Ann");
    expect(world.read("ann", 'create character "ANN"')).toContain("is taken");
    expect(world.read("ann", 'create character "Ａｎｎ"')).toContain("is taken");
  });

  test("cannot mix alphabets in a name", () => {
    // The first letter is Cyrillic.
    expect(worldWith("Ann").read("ann", 'create character "Аnn"')).toContain("one alphabet");
  });
});

describe("places", () => {
  test("hide secret exits but let you use them", () => {
    const world = worldWith("Ann");
    const square = world.read("ann", "go emberfall", "n");
    expect(square).toContain("Exits: south, north, east, west.");
    expect(world.read("ann", "go cellar")).toContain("Smugglers' Cellar");
  });

  test("that content removes send people to the entrance, and items home", () => {
    const pack = (extra: string): string => `\`\`\`kdl
pack p version="1" format=1
region p { name "P"; description "P"; visibility public; entrance a }
location a { name "A"; description "A"; exit b to=${extra ? "b" : "a"} }
item coin { name "Coin"; description "C"; in a }
${extra}
\`\`\``;
    const voidPack = '```kdl\npack void version="1" format=1\nregion void { name "Void"; description "V" }\n```';
    const load = (extra: string) => loadContent([{ name: "void.md", text: voidPack }, { name: "p.md", text: pack(extra) }]);
    const before = load('location b { name "B"; description "B" }');
    expect(before.problems).toEqual([]);

    const world = new TestWorld(before.content);
    world.connect("ann");
    world.do("ann", 'create character "Ann"', "go p", "take coin", "go b", "drop coin");
    const updated = new TestWorld(load("").content, world.records);
    updated.connect("ann");
    const seen = updated.read("ann", "look");
    expect(seen).toContain("title: A");
    expect(seen).toContain("You see: Coin.");
  });
});

test("a command does nothing until it is committed", () => {
  const world = worldWith("Ann");
  const before = JSON.stringify([...world.records]);
  world.engine.run("ann", "go emberfall");
  expect(JSON.stringify([...world.records])).toBe(before);
});
