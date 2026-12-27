import { describe, expect, test } from "vitest";
import { loadContent } from "../src/engine/content.ts";
import type { EngineOptions } from "../src/engine/engine.ts";
import { averageStats, harmFrom, poolSize, roll } from "../src/engine/rules.ts";
import { makeBackup, readBackup } from "../src/engine/state.ts";
import { shipped, TestWorld, transcribe } from "./helpers.ts";

const voidPack = { name: "void.md", text: '```kdl\npack void version="1" format=1\nregion void { name "Void"; description "V" }\n```' };
const library = { name: "lib.md", text: `\`\`\`kdl
pack lib version="1" format=1 library=#true
skill fists { name "Fists"; stat physical.power; family melee; attack "swings at" }
skill words { name "Words"; stat social.power; family persuasion; attack "presses" }
skill craft { name "Craft"; stat mental.finesse; family craft }
\`\`\`` };

function packWith(kdl: string, region = ""): string {
  return `\`\`\`kdl
pack p version="1" format=1 { uses lib }
region p { name "P"; description "P"; visibility public; entrance a; setback b; ${region} }
location a { name "Ay"; description "A"; exit north to=b; discovery nook skill=craft difficulty=40 { create coin in=actor } }
location b { name "Bee"; description "B"; exit south to=a }
item coin { name "Coin"; tags metal; description "C"; in a }
item ring { name "Ring"; description "R" }
recipe ring-making { name "Ring"; skill craft difficulty=40; needs tag=metal; makes ring; open }
${kdl}
\`\`\``;
}

const options = (kdl: string, extra: Partial<EngineOptions> = {}, region = ""): EngineOptions => ({
  shipped: { packs: [voidPack, library, { name: "p.md", text: packWith(kdl, region) }], homeTemplate: "" }, root: "root", ...extra,
});

const problemsIn = (kdl: string, region = ""): string[] => loadContent([voidPack, library, { name: "p.md", text: packWith(kdl, region) }]).problems.map(({ message }) => message);

/** Every roll of the dice is this number, and low rolls succeed. */
const always = (rolled: number): Partial<EngineOptions> => ({ random: () => (rolled - 1) / 100 });

function enter(kdl: string, extra: Partial<EngineOptions> = always(30), region = ""): TestWorld {
  expect(problemsIn(kdl, region)).toEqual([]);
  const world = new TestWorld(options(kdl, extra, region));
  join(world, "ann", "Ann");
  return world;
}

function join(world: TestWorld, user: string, name: string): void {
  world.connect(user);
  world.do(user, `create character "${name}"`, "go p");
}

const heard = (messages: ReturnType<TestWorld["do"]>, user = "ann"): string => messages.filter(({ to }) => to === user).map(transcribe).join("\n");

const rival = (extra = ""): string => `character rival { name "Rival"; description "R"; in a; contests physical social; ${extra} }`;

describe("the dice", () => {
  test("favour the stronger side by half the gap, and never promise anything", () => {
    expect(roll(50, 50, 0.49).result).toBe("success");
    expect(roll(50, 50, 0.5).result).toBe("cost");
    expect(roll(50, 50, 0.65).result).toBe("failure");
    expect(roll(100, 0, 0.94).result).toBe("success");
    expect(roll(100, 0, 0.95).result).toBe("cost");
    expect(roll(0, 100, 0.04).result).toBe("success");
  });

  test("teach nothing when the outcome was hardly in doubt", () => {
    expect(roll(100, 20, 0.3).teaches).toBe(false);
    expect(roll(40, 40, 0.3).teaches).toBe(true);
  });

  test("end an even contest in about 8 rounds", () => {
    let seed = 1;
    const luck = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let rounds = 0;
    for (let bout = 0; bout < 2000; bout += 1) {
      for (let [a, b] = [28, 28]; a > 0 && b > 0; rounds += 1) {
        a -= harmFrom(roll(40, 40, luck()));
        b -= harmFrom(roll(40, 40, luck()));
      }
    }
    expect(poolSize(averageStats(), "health")).toBe(28);
    expect(rounds / 2000).toBeGreaterThan(6);
    expect(rounds / 2000).toBeLessThan(11);
  });
});

describe("a beat", () => {
  test("resolves both sides together, once, however fast anyone types", () => {
    const world = enter(rival());
    world.do("ann", "attack rival", "attack", "attack with=fists", "attack");
    expect(world.pass(5)).toEqual([]);
    expect(heard(world.pass(1))).toBe("action: Ann swings at Rival. Rival loses 6 health.\naction: Rival swings at Ann. Ann loses 6 health.\ntext: Your health is 22 of 28. Rival's health is steady.");
    expect(world.engine.untilNextDue(world.now)).toBe(6000);
  });

  test("has a length that each region can set", () => {
    const world = enter(rival(), always(30), 'tick "2s"');
    world.do("ann", "attack rival");
    expect(world.engine.untilNextDue(world.now)).toBe(2000);
    expect(problemsIn("", 'tick "1s"').join()).toContain("from 2 to 60 seconds");
  });

  test("does not come when nothing waits for it", () => {
    const world = enter(rival());
    expect(world.engine.untilNextDue(world.now)).toBeUndefined();
    world.do("ann", "attack rival", "concede");
    world.pass(6);
    expect(world.engine.untilNextDue(world.now)).toBeUndefined();
  });
});

describe("contests", () => {
  test("carry a beaten player to safety, with some strength back", () => {
    const world = enter(rival("stats physical=80; when victory { set actor.memory.lost #true }"));
    world.do("ann", "attack rival");
    const all = [1, 2, 3, 4, 5].map(() => heard(world.pass(6))).join("\n");
    expect(all).toContain("Ann falls, beaten");
    expect(all).toContain("title: Bee");
    expect(all).toContain("Fists improves to 22");
    expect(world.read("ann", "stats")).toMatch(/health 1\d of 28/);
    expect(world.read("ann", "south", "look")).toContain("Also here: Rival");
  });

  test("tell triggers who won, and leave the loser needing rest", () => {
    const world = enter(rival('stats physical=10; when defeat kind=physical { say "Enough, {actor.name}." }; when harm needs="self.health < 15" { emote "staggers." }'));
    world.do("ann", "attack rival");
    const all = [1, 2, 3, 4, 5, 6].map(() => heard(world.pass(6))).join("\n");
    expect(all).toContain("Rival staggers.");
    expect(all).toContain("Rival says, “Enough, Ann.”");
    expect(world.read("ann", "attack rival")).toContain("has had enough for now");
    world.pass(60);
    expect(world.read("ann", "attack rival")).toContain("squares up to");
  });

  test("can be refused by who they are, or by a trigger", () => {
    const world = enter(rival('before conflict kind=social { stop "Rival turns away." }'));
    expect(world.read("ann", "outwit rival")).toContain("will not be drawn into that");
    expect(world.read("ann", "argue rival")).toBe("text: Rival turns away.");
    expect(world.read("ann", "defend")).toContain("not in a contest");
  });

  test("end by leaving, and void always works", () => {
    const world = enter(rival('when victory { say "Ha." }'));
    world.connect("bob");
    world.do("bob", "go p");
    world.do("ann", "attack rival");
    const messages = world.do("ann", "void");
    expect(heard(messages, "bob")).toContain("Ann concedes.");
    expect(heard(messages, "bob")).toContain("Rival says, “Ha.”");
    expect(heard(messages)).toContain("title: Void");
    expect(heard(world.pass(60), "bob")).toBe("");
  });

  test("between players need both to agree", () => {
    const world = enter("");
    join(world, "bob", "Bob");
    const offer = world.do("ann", "attack bob");
    expect(heard(offer, "bob")).toContain("Ann offers you a fight");
    expect(world.pass(60)).toEqual([]);
    world.do("bob", "accept");
    expect(heard(world.pass(6), "bob")).toContain("Ann swings at Bob. Bob loses 6 health.");
    expect(world.read("bob", "accept")).toContain("Nobody here is waiting");
  });

  test("let several people face one, who turns to the next when the first leaves", () => {
    const world = enter(rival());
    join(world, "bob", "Bob");
    world.do("ann", "attack rival");
    world.do("bob", "attack rival");
    expect(heard(world.pass(6))).toContain("Rival swings at Ann");
    world.do("ann", "north");
    expect(heard(world.pass(6), "bob")).toContain("Rival swings at Bob");
  });

  test("carry on after a reload", () => {
    const world = enter(rival());
    world.do("ann", "attack rival");
    world.pass(6);
    const reopened = new TestWorld(options(rival(), always(30)), readBackup(JSON.stringify(makeBackup(world.records, ""))));
    reopened.connect("ann");
    expect(heard(reopened.pass(12))).toContain("Your health is 16 of 28");
  });
});

describe("saved routines", () => {
  test("greet whoever arrives, on the next beat", () => {
    const world = enter(rival("when time at=3 { move self to=b }"));
    world.connect("root");
    world.do("ann", 'routine greet { when enter; do "say Hello, {actor.name}!" }');
    world.connect("bob");
    world.do("bob", 'create character "Bob"', "go p");
    expect(heard(world.pass(6))).toBe("speech: You say, “Hello, Bob!”");
  });

  test("answer the world's own characters too", () => {
    const world = enter('character cat { name "Cat"; description "C"; in b; when signal name=come { move self to=a } }\nlocation c { name "Sea"; description "C"; exit up to=a }\nitem bell { name "Bell"; description "B"; in a; when use { signal come } }');
    world.do("ann", 'routine greet { when enter; do "say Hello, {actor.name}!" }', "use bell");
    expect(heard(world.pass(6))).toContain("Hello, Cat!");
  });

  test("never set each other off", () => {
    const world = enter(rival('when hear { say "Hello yourself." }; when hear { after "1s" { say "Still here." } }'));
    join(world, "bob", "Bob");
    for (const user of ["ann", "bob"]) world.do(user, 'routine reply { when hear; do "say Hello!" }');
    world.do("ann", "say Hi");
    const said = Array.from({ length: 20 }, () => heard(world.pass(3))).join("\n").match(/Hello!/g) ?? [];
    // One each: Bob answers Ann, and both answer the rival's reply to her.
    expect(said.length).toBe(2);
    expect(world.engine.untilNextDue(world.now)).toBeUndefined();
  });

  test("choose a move only when the player has not", () => {
    const world = enter(rival("stats physical=60"));
    world.do("ann", 'routine careful { when round; needs "self.health < 25"; do "concede" }', "attack rival");
    expect(heard(world.pass(6))).toContain("Your health is 22");
    world.do("ann", "defend");
    expect(heard(world.pass(6))).toContain("Ann is on guard.");
    expect(heard(world.pass(6))).toContain("Ann concedes.");
  });

  test("have only their player's ordinary rights, and take nothing as a command", () => {
    const world = enter(rival());
    join(world, "bob", "Bob");
    expect(world.read("ann", 'routine x { when enter; do "publish" }')).toContain("A routine cannot publish");
    expect(world.read("ann", 'routine x { when enter; do "say hi"; needs "actor.memory.x" }')).toContain("cannot use memory");
    expect(world.read("ann", 'routine x { when dance; do "say hi" }')).toContain("Say when");
    world.do("ann", 'routine fetch { when hear; do "take {words}" }');
    world.do("bob", 'say coin"; void; say "');
    expect(heard(world.pass(6))).toContain("You see nothing called");
    expect(world.engine.surroundings("ann", world.now).place).toBe("Ay");
  });

  test("can be listed, switched off and removed", () => {
    const world = enter(rival());
    join(world, "bob", "Bob");
    world.do("ann", 'routine greet { when hear match="hi, hey"; do "emote nods to {actor.name}." }');
    expect(world.read("ann", "routine")).toContain("routine greet {");
    world.do("bob", "say hey there");
    expect(heard(world.pass(6))).toBe("action: Ann nods to Bob.");
    world.do("ann", "routine greet off");
    world.do("bob", "say hey there");
    expect(world.pass(6)).toEqual([]);
    expect(world.read("ann", "routine greet remove")).toContain("Removed");
    expect(world.read("ann", "routine")).toContain("no routines yet");
  });

  test("stay with a character in every region, and in a backup", () => {
    const world = enter(rival());
    world.do("ann", 'routine greet { when enter; do "say Hi" }', "void");
    expect(world.read("ann", "routine")).toContain("greet");
    expect(readBackup(JSON.stringify(makeBackup(world.records, "")))).toEqual(world.records);
  });
});

describe("searching", () => {
  test("finds a hidden thing once, and teaches the skill", () => {
    const world = enter("");
    world.do("ann", "search");
    expect(heard(world.pass(6))).toBe("notice: Your Craft improves to 22.");
    expect(world.read("ann", "inventory")).toContain("Coin");
    world.do("ann", "search");
    expect(heard(world.pass(6))).toBe("text: You search, and find nothing new.");
  });

  test("tires, and stops if the searcher walks away", () => {
    const world = enter("", always(99));
    world.do("ann", "search", "north");
    expect(world.pass(6)).toEqual([]);
    world.do("ann", "south", "search");
    world.pass(6);
    expect(world.read("ann", "stats")).toContain("focus 27 of 28");
  });
});

describe("crafting", () => {
  test("uses up materials, and a good roll makes a fine thing", () => {
    const world = enter("", always(5));
    expect(world.read("ann", "craft ring")).toContain("you still need something with the tag metal");
    world.do("ann", "take coin", "craft ring");
    expect(heard(world.pass(6))).toContain("You make: Fine Ring.");
    expect(world.read("ann", "inventory")).toBe("text: You are carrying: Fine Ring.");
  });

  test("can spoil a material, or come out rough", () => {
    const spoiled = enter("", always(99));
    spoiled.do("ann", "take coin", "craft ring");
    expect(heard(spoiled.pass(6))).toContain("you spoil the Coin");
    expect(spoiled.read("ann", "inventory")).toContain("carrying nothing");
    const rough = enter("", always(50));
    rough.do("ann", "take coin", "craft ring");
    expect(heard(rough.pass(6))).toContain("Rough Ring");
  });

  test("lets the maker name an open recipe, in plain text only", () => {
    const world = enter("");
    world.do("ann", "take coin", 'craft ring { name "Moon"; description "**Big** [x](cmd:\\"void\\")" }');
    world.pass(6);
    expect(world.do("ann", "look moon").at(-1)?.parts).toEqual([{ text: '**Big** [x](cmd:"void")' }]);
  });
});

describe("stats", () => {
  test("can be shared out in the void, within limits, until something is learned", () => {
    const world = enter("");
    expect(world.read("ann", "stats physical.power=60 social.power=20")).toContain("in the void only");
    world.do("ann", "void");
    expect(world.read("ann", "stats physical.power=60")).toContain("Lower others");
    expect(world.read("ann", "stats physical.power=90 social.power=10")).toContain("from 10 to 70");
    expect(world.read("ann", "stats physical.power=60 social.power=20")).toContain("power 60");
    world.do("ann", "go p", "search");
    world.pass(6);
    expect(world.read("ann", "void", "stats physical.power=40")).toContain("begun to learn");
  });
});

describe("triggers", () => {
  test("can roll, harm, heal and start a contest", () => {
    const kdl = rival(`when talk { roll words difficulty=40 { success { say "Fair." }; failure { harm actor health=5; conflict physical } } }
      when hear { heal actor health=2 }`);
    expect(enter(kdl).read("ann", "talk rival")).toContain("Fair.");
    const world = enter(kdl, always(99));
    expect(world.read("ann", "talk rival", "stats")).toContain("health 23 of 28");
    expect(world.read("ann", "say sorry", "stats")).toContain("health 25 of 28");
    expect(heard(world.pass(6))).toContain("Rival swings at Ann and fails.");
  });
});

test("fixing the dice takes an administrator", () => {
  const world = enter(rival());
  expect(world.read("ann", "dice 1")).toContain("Only an administrator");
  world.connect("root");
  world.do("root", "dice 99");
  world.do("ann", "attack rival");
  expect(heard(world.pass(6))).toContain("Ann swings at Rival and fails.");
});

describe("the missing oil can be solved", () => {
  const landing = (rolled: number): TestWorld => {
    const world = new TestWorld({ shipped, root: "root", ...always(rolled) });
    world.connect("you");
    world.do("you", 'create character "Robin"', "stats physical.resistance=55 social.resistance=55 mental.power=10", "go emberfall", "north", "go cellar", "east");
    return world;
  };
  const deliver = (world: TestWorld): string => world.read("you", "west", "up", "north", "up", "give tally to=hale", "inventory");

  test.each([["fighting", "attack bram"], ["talking", "argue bram"]])("by %s", (_, command) => {
    const world = landing(30);
    world.do("you", command);
    const all = Array.from({ length: 8 }, () => heard(world.pass(6), "you")).join("\n");
    expect(all).toContain("Bram says");
    expect(deliver(world)).toContain("Warden's Lamp");
  });

  test("by exploring", () => {
    const world = landing(30);
    world.do("you", "search");
    expect(heard(world.pass(6), "you")).toContain("One plank lifts too easily");
    expect(deliver(world)).toContain("Warden's Lamp");
  });
});

test.each([
  ['skill x { name "X"; stat physical.luck; family melee }', "stat must be one of"],
  ['skill x { name "X"; stat physical.power; family lore }', "family must be one of"],
  ['recipe r { name "R"; skill flying difficulty=3; needs tag=x; makes ring }', 'no skill "flying"'],
  ['recipe r { name "R"; skill craft difficulty=3; makes ring }', "Add what it uses up"],
  ['character c { name "C"; description "C"; in a; stats strength=4 }', "is not a stat"],
  ['character c { name "C"; description "C"; in a; contests chess }', "contests takes any of"],
  ['character c { name "C"; description "C"; in a; when talk { roll craft difficulty=400 { success { say "x" } } } }', "from 0 to 100"],
  ['character c { name "C"; description "C"; in a; when talk { harm actor luck=4 } }', "Name one of health"],
])("the checker explains: %s", (kdl, message) => {
  expect(problemsIn(kdl).join("\n")).toContain(message);
});
