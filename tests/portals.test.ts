import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { loadContent } from "../src/engine/content.ts";
import type { EngineOptions } from "../src/engine/engine.ts";
import { copyKey, makeBackup, NOWHERE, readBackup } from "../src/engine/state.ts";
import { shipped, TestWorld } from "./helpers.ts";

const voidPack = pack("void", 'region void { name "Void"; description "V" }');
const skills = (id: string, kdl: string): { name: string; text: string } => ({ name: `${id}.md`, text: `\`\`\`kdl\npack ${id} version="1" format=1 library=#true\n${kdl}\n\`\`\`` });
const swords = skills("old", 'skill swords { name "Swords"; stat physical.finesse; family melee; attack "cuts at" }\nskill clubs { name "Clubs"; stat physical.power; family melee; attack "hits" }');
const lasers = skills("new", 'skill lasers { name "Lasers"; stat physical.finesse; family melee; attack "burns" }\nskill talk { name "Talk"; stat social.power; family persuasion }');

function pack(id: string, kdl: string, uses = ""): { name: string; text: string } {
  return { name: `${id}.md`, text: `\`\`\`kdl\npack ${id} version="1" format=1 { ${uses} }\n${kdl}\n\`\`\`` };
}

/** Three regions in a ring. Each room has a portal to the next region and back. */
function region(id: string, next: string, before: string, uses: string, arrival: string, extra = ""): { name: string; text: string } {
  return pack(id, `
region ${id} { name "${id.toUpperCase()}"; description "D"; visibility public; entrance hall; arrival { ${arrival} } }
location hall { name "Hall"; description "H"; exit in to=room }
location room { name "Room"; description "R"; exit out to=hall; exit next to=${next}:room; exit back to=${before}:room }
item lamp { name "${id} Lamp"; tags light; description "L"; in room }
item wax { name "${id} Wax"; tags wax; description "W"; in room }
item coin { name "${id} Coin"; tags metal; description "C"; in room }
item rod { name "${id} Rod"; tags light; description "Stands in for lamps."; ${arrival.includes("to=rod") ? "" : "in hall"} }
${extra}`, uses);
}

const packs = [voidPack, swords, lasers,
  region("a", "b", "c", "uses old", "convert tag=light to=rod", 'recipe melt { name "Slag"; skill clubs difficulty=0; needs tag=light; makes coin }'),
  region("b", "c", "a", "uses new", "stats max=50; skills max=45; convert tag=light to=rod; refuse tag=wax", 'recipe burn { name "Ash"; skill lasers difficulty=0; needs tag=light; makes coin }'),
  region("c", "a", "b", "uses new", "refuse"),
];
const options = (extra: Partial<EngineOptions> = {}): EngineOptions => ({ shipped: { packs, homeTemplate: "" }, root: "ann", random: () => 0.3, ...extra });

function start(): TestWorld {
  expect(loadContent(packs).problems).toEqual([]);
  const world = new TestWorld(options());
  world.connect("ann");
  world.do("ann", "time stop", 'create character "Ann"', "go a", "in");
  return world;
}

const inventory = (world: TestWorld): string => world.read("ann", "inventory").replace("text: You are carrying: ", "").replace("text: You are carrying nothing.", "");

/** Each original item is in one place, or rests behind exactly one item that stands in for it. */
function checkNothingIsCopied(world: TestWorld, used = 0): void {
  const records = [...world.records];
  const behind = records.flatMap(([, record]) => (record.kind === "crossing" ? [record.original] : []));
  expect(new Set(behind).size).toBe(behind.length);
  const resting = records.filter(([key, record]) => key.startsWith("item/") && record.kind === "item" && record.at === NOWHERE).map(([key]) => key.slice("item/".length));
  expect(resting.filter((id) => !behind.includes(id))).toHaveLength(used);
  for (const id of behind) expect(resting).toContain(id);
  for (const [key] of records) if (key.startsWith("crossing/")) expect(world.records.has(copyKey(key.slice("crossing/".length)))).toBe(true);
}

describe("belongings", () => {
  test("change, come along or wait, and are themselves again on the way back", () => {
    const world = start();
    world.do("ann", 'take "a lamp"', 'take "a wax"', 'take "a coin"');
    const crossing = world.read("ann", "go next");
    expect(crossing).toContain("notice: Here, your a Lamp is a b Rod.");
    expect(crossing).toContain("notice: Your a Wax cannot come here, and will wait for you in A.");
    expect(inventory(world)).toBe("a Coin, b Rod.");
    expect(world.read("ann", "go back")).toContain("notice: Here, your b Rod is an a Lamp.");
    expect(inventory(world)).toBe("a Lamp, a Wax, a Coin.");
    checkNothingIsCopied(world);
  });

  test("are left behind in the void, and are still there on return", () => {
    const world = start();
    world.do("ann", 'take "a lamp"');
    expect(world.read("ann", "void")).toContain("notice: What you were carrying waits for you in A.");
    expect(inventory(world)).toBe("");
    world.do("ann", "go b");
    expect(inventory(world)).toBe("");
    world.do("ann", "void", "go a");
    expect(inventory(world)).toBe("a Lamp.");
  });

  test("stay with the version of the character that took them through", () => {
    const world = start();
    world.do("ann", 'take "a lamp"', "go next", "void", "go a");
    expect(inventory(world)).toBe("");
    world.do("ann", "void", "go b", "in", "go back");
    expect(inventory(world)).toBe("a Lamp.");
    checkNothingIsCopied(world);
  });

  test("are gone for good once what stands in for them is used up", () => {
    const world = start();
    world.do("ann", 'take "a lamp"', "go next", "craft ash", 'wait "6s"');
    expect(inventory(world)).toBe("Fine b Coin.");
    world.do("ann", "go back");
    expect(inventory(world)).toBe("Fine b Coin.");
    checkNothingIsCopied(world, 1);
  });

  test("belong to whoever carries them back", () => {
    const world = start();
    world.connect("bob");
    world.do("bob", 'create character "Bob"', "go b", "in");
    world.do("ann", 'take "a lamp"', "go next", 'give "b rod" to=bob');
    world.do("ann", "go back");
    expect(inventory(world)).toBe("");
    world.do("bob", "go back");
    expect(world.read("bob", "inventory")).toBe("text: You are carrying: a Lamp.");
    checkNothingIsCopied(world);
  });

  test("keep the name their maker gave them", () => {
    const world = new TestWorld({ shipped, root: "you", random: () => 0.05 });
    world.connect("you");
    world.do("you", "time 9", "time stop", 'create character "Robin"', "go emberfall", "n", "n", "take lantern", "take wicks", 'craft "bright lantern" { name "Night Eye" }', 'wait "6s"', "s", "w");
    expect(world.read("you", "go mirror")).not.toContain("Here, your");
    expect(world.read("you", "look eye")).toContain("cold light");
    world.do("you", "go mirror");
    expect(world.read("you", "look eye")).toContain("nothing to apologise for");
  });

  test("come home if their stand-in disappears from the world", () => {
    const world = start();
    world.do("ann", 'take "a lamp"', "go next", 'drop "b rod"', "go back", "void", "go b", "in");
    world.do("ann", "remove rod", "edit file");
    const text = world.export("ann", "b").replace("convert tag=light to=rod;", "").replace(/^item rod .*$/m, "");
    world.do("ann", "discard");
    world.import("ann", "b.md", text);
    expect(world.read("ann", "publish")).toContain("Published");
    world.do("ann", "go back", "out");
    expect(world.read("ann", "look")).toContain("You see: a Lamp.");
    checkNothingIsCopied(world);
  });

  test("are never copied or lost on 400 random trips", () => {
    const world = start();
    let seed = 7;
    const pick = <Choice>(choices: Choice[]): Choice => choices[(seed = (seed * 16807) % 2147483647) % choices.length]!;
    const names = ["a", "b", "c"].flatMap((id) => ["lamp", "wax", "coin", "rod"].map((thing) => `"${id} ${thing}"`));
    let crossed = 0;
    for (let step = 0; step < 400; step += 1) {
      const action = pick(["go next", "go back", "go next", "go back", `take ${pick(names)}`, `take ${pick(names)}`, `drop ${pick(names)}`, "void"]);
      if (action === "void") world.do("ann", "void", `go ${pick(["a", "b", "c"])}`, "in");
      else world.do("ann", action);
      checkNothingIsCopied(world);
      crossed += [...world.records.keys()].filter((key) => key.startsWith("crossing/")).length;
    }
    expect(crossed).toBeGreaterThan(100);
  });

  test("survive a backup, and a damaged one is refused", () => {
    const world = start();
    world.do("ann", 'take "a lamp"', "go next");
    const backup = makeBackup(world.records, world.now);
    const copy = new TestWorld(options(), readBackup(JSON.stringify(backup)));
    copy.connect("ann");
    copy.do("ann", "go back");
    expect(inventory(copy)).toBe("a Lamp.");
    const broken = { ...backup, records: backup.records.filter(([key]) => !key.startsWith("copy/")) };
    expect(() => readBackup(JSON.stringify(broken))).toThrow("damaged");
  });
});

describe("abilities", () => {
  const trained = (): TestWorld => {
    const world = start();
    const sheet = [...world.records].find(([key]) => key.startsWith("character/a:"))![1];
    if (sheet.kind !== "character") throw new Error("Ann is missing.");
    world.records.set(`sheet/${sheet.self}`, { kind: "sheet", stats: { "physical.power": 70 }, skills: { "old:swords": 60, "old:clubs": 30 } });
    return world;
  };

  test("are matched by family, and capped where the region says so", () => {
    const world = trained();
    expect(world.read("ann", "stats")).toContain("power 70");
    expect(world.read("ann", "stats")).toContain("Swords 60, Clubs 30");
    const there = world.read("ann", "go next", "stats");
    expect(there).toContain("power 50");
    expect(there).toContain("Lasers 45 (from Swords), Talk 20");
    expect(world.read("ann", "go next", "stats")).toContain("Lasers 60 (from Swords)");
  });

  test("keep what they learn elsewhere, and are untouched at home", () => {
    const world = trained();
    world.do("ann", 'take "a lamp"', "go next", "craft ash", 'wait "6s"');
    expect(world.read("ann", "go back", "stats")).toContain("power 70");
    expect(world.read("ann", "stats")).toContain("Swords 60");
  });

  test("do not heal a traveller who only steps through", () => {
    const world = new TestWorld({ shipped, root: "you", random: () => 0.3 });
    world.connect("you");
    world.do("you", "time stop", 'create character "Robin"', "go emberfall", "n", "w", "outwit moth", 'wait "6s"', "concede");
    const focus = /focus \d+ of \d+/.exec(world.read("you", "stats"))![0];
    expect(focus).not.toBe("focus 28 of 28");
    expect(world.read("you", "go mirror", "stats")).toContain(focus);
    expect(world.read("you", "void", "stats")).toContain(focus);
  });
});

describe("portals", () => {
  const oneWay = [voidPack,
    pack("a", 'region a { name "A"; description "D"; visibility public; entrance hall }\nlocation hall { name "Hall"; description "H"; exit vault to=b:vault }'),
    pack("b", 'region b { name "B"; description "D"; visibility public; entrance gate }\nlocation gate { name "Gate"; description "G"; exit in to=vault }\nlocation vault { name "Vault"; description "V"; exit out to=gate }'),
  ];

  test("open only where both sides have an exit, so nobody can build a way into a vault", () => {
    expect(loadContent(oneWay).problems.map(({ severity, message }) => `${severity}: ${message}`).join()).toContain("warning: The exit \"vault\" leads to another region, which has no exit back");
    const world = new TestWorld(options({ shipped: { packs: oneWay, homeTemplate: "" } }));
    world.connect("ann");
    expect(world.read("ann", "go a", "go vault")).toContain("title: Gate");
  });

  test.each([
    ["convert tag=light", "Add to="],
    ["convert tag=light to=ghost", 'There is no item "ghost"'],
    ["convert tag=light to=post", "is fixed"],
    ["stats max=200", "from 0 to 100"],
    ["skills", "Add max="],
  ])("explain a mistake in: %s", (arrival, message) => {
    const wrong = pack("a", `region a { name "A"; description "D"; entrance hall; arrival { ${arrival} } }\nlocation hall { name "H"; description "H" }\nitem post { name "Post"; description "P"; fixed; in hall }`);
    expect(loadContent([voidPack, wrong]).problems.map((problem) => problem.message).join()).toContain(message);
  });
});

describe("the beacon can be lit", () => {
  const begin = (rolled = 30): TestWorld => {
    const world = new TestWorld({ shipped, root: "you" });
    world.connect("you");
    world.do("you", "time 9", "time stop", `dice ${rolled}`, 'create character "Robin"', "go candle-station");
    return world;
  };
  const finish = (world: TestWorld): string => {
    expect(world.read("you", "inventory")).toContain("Flux Regulator");
    return world.read("you", "void", "go candle-station", "in", "aft", "down", "out", "use rack", "out", "use regulator on=beacon");
  };

  test.each(["attack", "argue", "outwit"])("after beating Captain Sable with %s", (contest) => {
    const world = begin(5);
    world.do("you", "down", `${contest} sable`, ...Array<string>(8).fill('wait "6s"'));
    expect(finish(world)).toContain("sweeps past");
  });

  test("with the spare in the shaft", () => {
    const world = begin(10);
    world.do("you", "down", "search", 'wait "6s"', "go shaft", "search", 'wait "6s"');
    expect(finish(world)).toContain("sweeps past");
  });

  test("with one built in the workshop, and goes out again at midnight", () => {
    const world = begin(10);
    world.do("you", "in", "aft", "take board", "down", "take board", "up", 'craft "flux regulator"', 'wait "6s"');
    expect(finish(world)).toContain("sweeps past");
    expect(world.read("you", "time 0")).toContain("goes out");
  });

  test("but not without a suit", () => {
    const world = begin();
    expect(world.read("you", "in", "aft", "down", "out", "out")).toContain("text: The outer door will not open for you without a suit. It is very firm about this.");
  });
});

test("a world saved by stage 5 still opens, and its belongings can cross", async () => {
  const records = readBackup(await readFile(new URL("./sessions/stage-5-backup.json", import.meta.url), "utf8"));
  const old = new TestWorld({ shipped, root: "you" }, records);
  old.connect("you");
  expect(old.read("you", "inventory")).toContain("Night Eye, Candle");
  old.do("you", "void", "go emberfall", "n", "w");
  expect(old.read("you", "go mirror")).toContain("Here, your Candle is a Glow Rod.");
});

describe("the Rainmarket case can be solved", () => {
  const begin = (rolled = 5): TestWorld => {
    const world = new TestWorld({ shipped, root: "you" });
    world.connect("you");
    world.do("you", "time 21", "time stop", `dice ${rolled}`, 'create character "Robin"', "go rainmarket", "out");
    return world;
  };
  /** Starts in the street. */
  const accuse = (world: TestWorld, evidence: string[]): string =>
    world.read("you", "north", ...evidence.map((item) => `give ${item} to=crane`), 'ask crane about="who did it"', "choose 3");

  const inShop: Record<string, string[]> = {
    ticket: ["east", "search", 'wait "6s"', "west"],
    photograph: ["east", "use camera", "west", "upstairs", "craft photograph", 'wait "6s"', "down"],
    statement: ["down", 'ask dolores about="Tuesday night"', "choose 1", "up"],
    "cufflink by fight": ["south", "attack fitch", ...Array<string>(8).fill('wait "6s"'), "north"],
    "cufflink by argument": ["south", "argue fitch", ...Array<string>(8).fill('wait "6s"'), "north"],
  };

  test.each([
    ["ticket", "photograph"],
    ["statement", "cufflink by fight"],
    ["cufflink by argument", "ticket"],
    ["photograph", "statement"],
  ])("with the %s and the %s", (first, second) => {
    const world = begin();
    world.do("you", ...inShop[first]!, ...inShop[second]!);
    const ending = accuse(world, [first.split(" ")[0]!, second.split(" ")[0]!]);
    expect(ending).toContain("COUNCILMAN HELD");
    expect(world.read("you", "inventory")).toContain("Private Licence");
    expect(world.read("you", "look")).toContain("Councilman Voss");
    world.do("you", "time 6");
    expect(world.read("you", "look")).not.toContain("Councilman Voss");
  });

  test.each(["argue", "outwit"])("with a confession, after beating Voss with %s", (contest) => {
    const world = begin();
    world.do("you", ...inShop["ticket"]!, "in", "up", "penthouse", `${contest} voss`, ...Array<string>(12).fill('wait "6s"'), "out", "down", "out");
    expect(accuse(world, ["confession"])).toContain("COUNCILMAN HELD");
  });

  test("but not with one piece of evidence, or the same one twice", () => {
    const world = begin();
    world.do("you", ...inShop["statement"]!);
    expect(accuse(world, ["statement"])).toContain("two things");
    world.do("you", "south", "down");
    expect(world.read("you", "talk dolores")).not.toContain("Tuesday night");
    expect(world.read("you", "up", "in", "up", "penthouse")).toContain("The Penthouse");
  });

  test("and the barman says where Dolores is by day", () => {
    const world = begin();
    world.do("you", "time 9");
    expect(world.read("you", "down")).toContain("Over at the diner");
    expect(world.read("you", "up", "west")).toContain("Dolores Finch");
  });

  test("and nobody reaches Voss without a reason", () => {
    expect(begin().read("you", "in", "up", "penthouse")).toContain("Come back with a reason");
  });

  test("and a lamp from another region finds the cufflink", () => {
    const world = new TestWorld({ shipped, root: "you" });
    world.connect("you");
    world.do("you", "time 9", "time stop", 'create character "Robin"', "go emberfall", "n", "n", "take lantern", "s", "w", "go mirror", "down");
    expect(world.read("you", "go lift")).toContain("Here, your Glow Rod is a Pocket Torch.");
    world.do("you", "down", "out", "east", "back", 'use torch on="storm drain"');
    expect(world.read("you", "inventory")).toContain("Gold Cufflink");
    expect(world.read("you", "in", "west", "in", "up", "go lift", "up", "go mirror")).toContain("Here, your Glow Rod is a Rusty Lantern.");
  });
});

describe("the girl at Vesper House can be laid to rest", () => {
  const begin = (rolled = 5, hour = 9): TestWorld => {
    const world = new TestWorld({ shipped, root: "you" });
    world.connect("you");
    world.do("you", `time ${hour}`, "time stop", `dice ${rolled}`, 'create character "Robin"', "go vesper-house", "north");
    return world;
  };
  const beats = Array<string>(12).fill('wait "6s"');
  /** Each starts in the avenue and ends in the crypt. */
  const ways: Record<string, string[]> = {
    "a fight": ["east", "attack sexton", ...beats, "down"],
    "a battle of wits": ["east", "outwit sexton", ...beats, "down"],
    "a draught": ["north", "west", "take wine", "east", "north", "take nightshade", 'craft "sleeping draught"', 'wait "6s"', "south", "south", "east", "give draught to=sexton", "down"],
    "the stair": ["north", "north", "search", 'wait "6s"', "go stair"],
  };

  test.each(Object.keys(ways))("by name, after reaching the crypt with %s", (way) => {
    const world = begin();
    world.do("you", ...ways[way]!);
    expect(world.read("you", "look")).toContain("The Crypt");
    expect(world.read("you", "say Elspeth, you may go.")).toContain("a clock ticks");
    expect(world.read("you", "time 12")).toContain("Every clock in the house stops");
  });

  test.each(["argue", "outwit"])("with the locket, after beating Lord Vesper with %s", (contest) => {
    const world = begin();
    world.do("you", "north", "east", `${contest} vesper`, ...beats, "west", "south", ...ways["the stair"]!);
    expect(world.read("you", 'use locket on="small tomb"')).toContain("a clock ticks");
    expect(world.read("you", "inventory")).not.toContain("Silver Locket");
    expect(world.read("you", "stair", "south", "west", 'ask thorne about="a keepsake"', "inventory")).toContain("Running Watch");
  });

  test("and the dark gallery frightens only those without a light", () => {
    const dark = begin(5, 20);
    expect(dark.read("you", "north", "up")).toContain("a small cold hand");
    expect(dark.read("you", "stats")).toMatch(/composure 2\d of 28/);
    const lit = new TestWorld({ shipped, root: "you" });
    lit.connect("you");
    lit.do("you", "time 20", "time stop", 'create character "Robin"', "go emberfall", "n", "n", "take lantern", "s", "e", "go barge", "north", "north");
    expect(lit.read("you", "up")).toContain("lets you pass");
  });

  test("and the draught can be made again by the next visitor", () => {
    const world = begin();
    world.do("you", ...ways["a draught"]!, "stair", "take berries", "south", "west", "take wine");
    expect(world.read("you", "inventory")).toContain("Nightshade, Black Wine");
  });

  test("and she writes her name for anybody who asks", () => {
    expect(begin().read("you", "north", "up", "up", 'ask girl about="her name"')).toContain("E L S P E T H");
  });
});
