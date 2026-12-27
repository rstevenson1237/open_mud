import { beforeEach, describe, expect, test } from "vitest";
import { makeBackup, readBackup } from "../src/engine/state.ts";
import { shipped, TestWorld } from "./helpers.ts";

let world: TestWorld;

/** Ann runs the world as Robin, and Ben and Cat play Wren and Fox. All three stand in the same square. */
beforeEach(() => {
  world = new TestWorld({ shipped, root: "ann", random: () => 0.01 });
  for (const [user, name] of [["ann", "Robin"], ["ben", "Wren"], ["cat", "Fox"]] as const) {
    world.connect(user);
    world.do(user, `create character "${name}"`, "go emberfall", "n");
  }
});

/** What one user reads when another does something. */
const heardBy = (reader: string, user: string, line: string): string =>
  world.do(user, line).filter(({ to }) => to === reader).map(({ parts }) => parts.map(({ text }) => text).join("")).join("\n");

describe("muting", () => {
  test("hides words, and nothing else", () => {
    world.do("cat", "mute Wren");
    expect(heardBy("cat", "ben", "say Hello")).toBe("");
    expect(heardBy("cat", "ben", "emote waves a rude sign")).toBe("");
    expect(heardBy("ann", "ben", "say Hello")).toContain("Hello");
    expect(heardBy("ben", "cat", "say Hello")).toContain("Hello");
    expect(heardBy("cat", "ben", "n")).toContain("Wren leaves");
    expect(world.read("cat", "mute")).toContain("Muted: Wren.");
    world.do("cat", "unmute wren");
    world.do("ben", "s");
    expect(heardBy("cat", "ben", "say Hello")).toContain("Hello");
  });

  test("covers every character that the person plays", () => {
    world.do("cat", "mute Wren");
    world.do("ben", "void", 'create character "Sable"', "go emberfall", "n");
    expect(world.read("ben", "look")).toContain("Market Square");
    expect(heardBy("ann", "ben", "say Hello again")).toContain("Sable");
    expect(heardBy("cat", "ben", "say Hello again")).toBe("");
  });

  test("stops saved routines from answering, and offers of contests", () => {
    world.do("cat", 'routine reply { when hear; do "say What?" }', "mute Wren");
    world.do("ben", "say Hello");
    expect(world.pass(10).some(({ parts }) => parts[0]?.text.includes("What?"))).toBe(false);
    expect(heardBy("cat", "ben", "attack fox")).toBe("");
  });
});

describe("blocking", () => {
  test("hides each from the other, and from nobody else", () => {
    world.do("cat", "block Wren");
    expect(heardBy("cat", "ben", "say Hello")).toBe("");
    expect(heardBy("ben", "cat", "say Hello")).toBe("");
    expect(heardBy("ben", "cat", "n")).toBe("");
    world.do("cat", "s");
    for (const [user, other] of [["ben", "Fox"], ["cat", "Wren"]] as const) {
      expect(world.read(user, "look")).not.toContain(other);
      expect(world.read(user, "who")).not.toContain(other);
      expect(world.engine.surroundings(user, world.now).names).not.toContain(other);
      expect(world.read(user, `attack ${other}`)).toContain("error");
    }
    expect(world.read("ann", "look")).toMatch(/Wren.*Fox|Fox.*Wren/);
    world.do("cat", "unblock Wren");
    expect(world.read("ben", "look")).toContain("Fox");
  });

  test("ends a contest between them", () => {
    world.do("ben", "attack fox");
    world.do("cat", "accept");
    expect(world.read("ben", "defend")).toContain("guard");
    world.do("cat", "block Wren");
    expect(world.read("ben", "defend")).toContain("not in a contest");
  });

  test("keeps them out of the blocker's own regions", () => {
    world.do("cat", "home");
    const user = world.records.get("user/cat");
    const home = (user?.kind === "user" && user.home) || "";
    world.do("cat", `change ${home} { visibility unlisted }`, "publish");
    world.do("ben", "void", `go ${home}`);
    expect(world.read("cat", "look")).toContain("Wren");
    world.do("cat", "block Wren");
    expect(world.engine.surroundings("ben", world.now).place).toBe("The Void");
    expect(world.read("ben", `go ${home}`)).toContain("error");
  });

  test("hides nobody from the administrator", () => {
    expect(world.read("ben", "block Robin")).toContain("they can still see you");
    expect(heardBy("ann", "ben", "say Nobody can hear me")).toContain("Nobody can hear me");
    expect(heardBy("ben", "ann", "say Hello")).toBe("");
    expect(world.read("ann", "who")).toContain("Wren");
  });

  test("works in the void, and from afar with a full name", () => {
    world.do("cat", "void");
    expect(world.read("cat", "block Nobody")).toContain("no other player");
    expect(world.read("cat", "block wren")).toContain("no longer see or hear");
    world.do("ben", "void");
    expect(heardBy("cat", "ben", "say Hello")).toBe("");
  });

  test("hides words that the world's own characters repeat", () => {
    const parrot = { name: "zoo.md", text: '```kdl\npack zoo version="1" format=1\nregion zoo { name "Zoo"; description "Z"; visibility public; entrance cage }\nlocation cage { name "Cage"; description "C"; exit void to=void }\ncharacter polly { name "Polly"; description "P"; in cage; when hear { say "{words}" } }\n```' };
    world = new TestWorld({ shipped: { ...shipped, packs: [...shipped.packs, parrot] } });
    for (const [user, name] of [["ben", "Wren"], ["cat", "Fox"]] as const) {
      world.connect(user);
      world.do(user, `create character "${name}"`, "go zoo");
    }
    expect(heardBy("cat", "ben", "say Boo")).toContain("Polly says, “Boo”");
    world.do("cat", "mute Wren");
    expect(heardBy("cat", "ben", "say Boo")).toBe("");
  });
});

describe("reporting", () => {
  test("reaches only the administrator, with what the reporter saw", () => {
    world.do("ben", "say Something cruel");
    const told = world.do("cat", 'report Wren about="He keeps on at me"');
    expect(told.some(({ to }) => to === "ben")).toBe(false);
    expect(told.some(({ to, parts }) => to === "ann" && parts[1]?.command === "reports 1")).toBe(true);
    const shown = world.read("ann", "reports 1");
    for (const part of ["about Wren, from Fox", "He keeps on at me", "Wren says, “Something cruel”", "reported once"]) expect(shown).toContain(part);
    expect(world.read("ben", "reports")).toContain("Only the administrator");
    expect(world.read("ben", "help")).not.toContain("suspend");
  });

  test("leaves out what is old, and what the reporter could not see", () => {
    world.do("ben", "say An old remark");
    world.pass(31 * 60);
    world.do("cat", "mute Wren");
    world.do("ben", "say An unheard remark");
    world.do("cat", "report Wren");
    expect(world.read("ann", "reports 1")).not.toMatch(/remark/);
  });

  test("tells the reporter when it is closed, even if they were away", () => {
    world.do("cat", 'report about="The well is broken"');
    world.engine.commit(world.engine.disconnect("cat", world.now));
    world.do("ann", 'resolve 1 note="Mended."');
    const read = (): string => world.connect("cat").map(({ parts }) => parts.map(({ text }) => text).join("")).join("\n");
    expect(read()).toContain("looked at your report 1. Thank you for making it. Mended.");
    expect(read()).not.toContain("Mended.");
    expect(world.read("ann", "reports")).toContain("No reports are waiting");
  });

  test("is limited, and forgets what was said once it is long settled", () => {
    world.do("ben", "say Something cruel");
    for (let count = 0; count < 10; count += 1) world.do("cat", "report Wren");
    expect(world.read("cat", "report Wren")).toContain("10 reports waiting");
    world.do("ann", "resolve 1");
    world.pass(91 * 24 * 60 * 60);
    world.connect("ann");
    expect(world.read("ann", "reports 1")).not.toContain("cruel");
    expect(world.read("ann", "reports 2")).toContain("cruel");
  });

  test.each([
    ["report Wren for shouting at me and not stopping", "shouting at me and not stopping"],
    ["Wren is harassing me", "about Wren"],
    ["report wren", "about Wren"],
  ])("understands: %s", (line, expected) => {
    world.do("cat", line);
    expect(world.read("ann", "reports 1")).toContain(expected);
  });

  test("other plain English works too", () => {
    expect(world.read("cat", "ignore Wren")).toContain("(mute Wren)");
    expect(world.read("cat", "stop ignoring wren")).toContain("hear Wren again");
    expect(world.read("cat", "keep Wren away from me")).toContain("(block Wren)");
    expect(world.read("cat", "stop blocking wren")).toContain("see and hear each other again");
    expect(world.read("cat", "look wren")).toContain("mute, block, report");
  });
});

describe("the administrator", () => {
  test("warns, now or on the next visit", () => {
    expect(heardBy("ben", "ann", 'warn Wren about="Please stop shouting"')).toContain("a warning: Please stop shouting.");
    expect(world.read("ben", 'warn Fox about="No"')).toContain("Only the administrator");
  });

  test("silences for a time", () => {
    expect(heardBy("ben", "ann", 'silence Wren "2h" about="Insults"')).toContain("The reason: Insults.");
    expect(heardBy("cat", "ben", "say Hello")).toBe("");
    expect(world.read("ben", "emote sulks")).toContain("You cannot speak until 2026-01-01 02:00 UTC");
    expect(world.read("ben", "n")).toContain("Lamplighters");
    world.pass(2 * 60 * 60);
    expect(world.read("ben", "say Sorry")).toContain("You say");
  });

  test("suspends, and the person can only appeal", () => {
    expect(heardBy("cat", "ann", 'suspend Wren "3d" about="Threats"')).toContain("Wren fades from view");
    expect(world.read("cat", "look")).not.toContain("Wren");
    for (const line of ["say Hello", "look", "who", "home"]) expect(world.read("ben", line)).toContain("You cannot play until 2026-01-04 00:00 UTC. The reason: Threats.");
    expect(world.import("ben", "x.md", "x")).toContain("You cannot play");
    expect(world.engine.surroundings("ben", world.now)).toMatchObject({ place: "suspension", names: [] });
    expect(heardBy("ben", "cat", "say Good")).toBe("");
    expect(world.read("ben", "appeal It was my brother")).toContain("Your appeal has been sent");
    expect(world.read("ben", "appeal Please")).toContain("still waiting");
    expect(world.read("ann", "reports 1")).toContain("It was my brother");
    expect(heardBy("ben", "ann", "reinstate Wren")).toContain("lifted the limits");
    expect(world.read("ben", "look")).toContain("Market Square");
  });

  test("a suspension covers a new visit and other characters, and runs out", () => {
    world.do("ann", 'suspend Wren "1d" about="Threats"');
    world.engine.commit(world.engine.disconnect("ben", world.now));
    expect(world.connect("ben").map(({ parts }) => parts[0]?.text).join()).toContain("You cannot play");
    expect(world.read("ben", 'create character "Sable"')).toContain("You cannot play");
    world.pass(24 * 60 * 60);
    expect(world.read("ben", "look")).toContain("Market Square");
  });

  test("keeps a record of every action", () => {
    world.do("cat", "report Wren");
    world.do("ann", "reports 1", 'warn Wren about="Stop"', 'suspend Wren about="Threats"', "resolve 1");
    const log = world.read("ann", "log");
    for (const part of ["read report 1", "warned Wren: Stop.", "suspended Wren until the administrator decides otherwise: Threats.", "closed report 1"]) expect(log).toContain(part);
  });

  test("cannot be shut out, and must give a reason", () => {
    expect(world.read("ann", 'suspend Robin about="x"')).toContain("no other player");
    expect(world.read("ann", "suspend Wren")).toContain("Try: suspend");
    expect(world.read("ann", 'suspend Wren "soon" about="x"')).toContain("Say how long");
  });
});

test("safety survives a backup, and a damaged record is refused", () => {
  world.do("ben", "say Boo");
  world.do("cat", "block Wren", 'report Wren about="Boo"');
  world.do("ann", 'silence Wren "1h" about="Boo"', 'suspend Wren about="Boo"', "resolve 1");
  const text = JSON.stringify(makeBackup(world.records, ""));
  expect(readBackup(text)).toEqual(world.records);
  expect(() => readBackup(text.replace('"why":"Boo."', '"why":7'))).toThrow("damaged");
});
