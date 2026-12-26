import { describe, expect, test, vi } from "vitest";
import { loadContent } from "../src/engine/content.ts";
import type { EngineOptions } from "../src/engine/engine.ts";
import { Host } from "../src/engine/host.ts";
import { DEPTH_LIMIT, STEP_LIMIT } from "../src/engine/reactions.ts";
import { makeBackup, readBackup } from "../src/engine/state.ts";
import { TestWorld, transcribe } from "./helpers.ts";

const voidPack = { name: "void.md", text: '```kdl\npack void version="1" format=1\nregion void { name "Void"; description "V" }\n```' };

function packWith(kdl: string): string {
  return `\`\`\`kdl
pack p version="1" format=1
region p { name "P"; description "P"; visibility public; entrance a }
location b { name "Bee"; description "B"; exit south to=a }
${kdl.includes("location a") ? "" : 'location a { name "Ay"; description "A"; exit north to=b; exit secret to=b hidden=#true }'}
item coin { name "Coin"; description "C"; in a }
${kdl}
\`\`\``;
}

const options = (kdl: string, extra: Partial<EngineOptions> = {}): EngineOptions => ({
  shipped: { packs: [voidPack, { name: "p.md", text: packWith(kdl) }], homeTemplate: "" }, root: "root", ...extra,
});

/** Ann stands in the first location of a region with this content. */
function enter(kdl: string, extra?: Partial<EngineOptions>): TestWorld {
  expect(problemsIn(kdl)).toEqual([]);
  const world = new TestWorld(options(kdl, extra));
  world.connect("ann");
  world.do("ann", 'create character "Ann"', "go p");
  return world;
}

const problemsIn = (kdl: string): string[] => loadContent([{ name: "p.md", text: packWith(kdl) }]).problems.map(({ message }) => message);

const guide = (body: string): string => `character guide { name "Guide"; description "G"; in a; ${body} }`;

const heard = (messages: ReturnType<TestWorld["do"]>, user = "ann"): string => messages.filter(({ to }) => to === user).map(transcribe).join("\n");

describe("a trigger that never ends", () => {
  const loop = guide(`
    when hear match="start" {
      set region.memory.touched #true
      move actor to=b
      say "Round we go."
      signal ping
    }
    when signal name=ping { signal pong }
    when signal name=pong { signal ping }
    when hear match="check" { if "region.memory.touched" { say "Touched." }; else { say "Untouched." } }`);

  test("is stopped, undone, and explained to its author only", () => {
    const world = enter(loop);
    world.connect("root");
    const messages = world.do("ann", "say start");
    expect(heard(messages)).toBe("speech: You say, “start”");
    const report = heard(messages, "root");
    expect(report).toContain(`guide when hear 1 (line 8) failed: it set off ${DEPTH_LIMIT} others`);
    expect(report).toContain("guide when signal 1");
    expect(report).toContain("Everything it did was undone.");
    expect(world.read("ann", "look")).toContain("Ay");
    expect(world.read("ann", "say check")).toContain("Untouched.");
    expect(world.read("root", "trace p")).toContain("Failed 1 of 3 times");
  });

  test("is switched off after three failures, until its region is published again", () => {
    const world = enter(loop);
    world.connect("root");
    expect(heard(world.do("ann", "say start", "say start", "say start"), "root")).toContain("switched off until you publish p again");
    expect(heard(world.do("ann", "say start"), "root")).toBe("");
    expect(heard(world.connect("root"), "root")).toContain("A trigger in p is switched off");
    world.do("root", "go p", "change guide { when signal name=pong { say \"Done.\" } }", "publish");
    expect(world.read("ann", "say start")).toContain("title: Bee");
    expect(world.read("root", "trace")).not.toContain("Switched off");
  });

  test("is caught when it moves someone round in circles", () => {
    const world = enter(`location a { name "Ay"; description "A"; exit north to=b; when enter exit=never { describe "x" }; when look { move actor to=c } }
      location c { name "Sea"; description "C"; when enter { move actor to=d } }
      location d { name "Dee"; description "D"; when enter { move actor to=c } }`);
    world.connect("root");
    expect(heard(world.do("ann", "look"), "root")).toContain("may never end");
    expect(world.engine.surroundings("ann").place).toBe("Ay");
  });

  test("is stopped when it only repeats itself widely", () => {
    const steps = "signal many; ".repeat(29);
    const world = enter(guide(`when hear { ${steps} }; when signal name=many { ${"set self.memory.x 1; ".repeat(29)} }`));
    world.connect("root");
    expect(heard(world.do("ann", "say go"), "root")).toContain(`still going after ${STEP_LIMIT} steps`);
  });

  test("cannot pile up delays without end", () => {
    const world = enter(guide('when hear { signal grow }; when signal name=grow { after "1s" { signal grow; signal grow } }'));
    world.connect("root");
    world.do("ann", "say go");
    for (let second = 0; second < 12; second += 1) world.pass(1);
    expect([...world.records.keys()].filter((key) => key.startsWith("waiting/")).length).toBeLessThanOrEqual(100);
    expect(world.read("root", "trace p")).toContain("100 delays running");
  });
});

describe("before", () => {
  test("can stop an action, and a condition can let it through", () => {
    const world = enter(`location a { name "Ay"; description "A"
      exit north to=b { before use needs="not actor.has(coin)" { stop "The guard wants to see a coin." } }
    }`);
    expect(world.read("ann", "north")).toBe("text: The guard wants to see a coin.");
    expect(world.read("ann", "take coin", "north")).toContain("Bee");
  });

  test("cannot keep anyone from the void", () => {
    const world = enter('location a { name "Ay"; description "A"; exit north to=b; before leave { stop "No." } }');
    expect(world.read("ann", "north")).toBe("text: No.");
    expect(world.read("ann", "void")).toContain("title: Void");
  });

  test("works for taking, dropping, speaking and giving", () => {
    const world = enter(guide('before take item=coin { say "Hands off." }; before hear match="magic word" { stop "Your voice fails." }; before give { stop "Guide steps back." }; before drop { stop "Not here." }'));
    expect(world.read("ann", "take coin")).toBe("speech: Guide says, “Hands off.”\naction: You take the Coin.");
    expect(world.read("ann", "say the MAGIC  word!")).toBe("text: Your voice fails.");
    expect(world.read("ann", "give coin to=guide")).toBe("text: Guide steps back.");
    expect(world.read("ann", "drop coin")).toBe("text: Not here.");
  });
});

describe("memory", () => {
  test("is separate for each visitor, the thing and the region", () => {
    const world = enter(guide(`when talk {
      add actor.memory.visits 1; add self.memory.visits 1; add region.memory.visits 1
      say "{actor.memory.visits} {self.memory.visits} {region.memory.visits}"
    }`));
    world.connect("bob");
    world.do("bob", 'create character "Bob"', "go p");
    world.do("ann", "talk guide");
    expect(world.read("ann", "talk guide")).toContain("“2 2 2”");
    expect(world.read("bob", "talk guide")).toContain("“1 3 3”");
  });

  test("happens once for each actor, or once ever", () => {
    const world = enter(guide('when talk once=actor { say "Hello, {actor.name}." }; when talk once=ever { say "First!" }'));
    world.connect("bob");
    world.do("bob", 'create character "Bob"', "go p");
    expect(world.read("ann", "talk guide")).toBe("speech: Guide says, “Hello, Ann.”\nspeech: Guide says, “First!”");
    expect(world.read("ann", "talk guide")).toBe("text: Guide has nothing to say.");
    expect(world.read("bob", "talk guide")).toBe("speech: Guide says, “Hello, Bob.”");
  });

  test("never turns what players say into markup or commands", () => {
    const world = enter(guide('when hear { say "You said {words}" }'));
    const reply = world.do("ann", 'say **x** [y](cmd:"void") {actor.name}').at(-1);
    expect(reply?.parts.every(({ command, strong }) => !command && !strong)).toBe(true);
    expect(transcribe(reply!)).toContain('You said **x** [y](cmd:"void") {actor.name}');
  });
});

describe("time", () => {
  test("runs delays in the order they fall due, and saves them with the world", () => {
    const world = enter(guide('when talk { after "3s" { say "Three." }; after "2s" { say "Two, {actor.name}." } }'));
    world.do("ann", "talk guide");
    expect(world.engine.untilNextDue(world.now)).toBe(2000);
    expect(world.pass(1)).toEqual([]);
    const reopened = new TestWorld(options(guide("")), readBackup(JSON.stringify(makeBackup(world.records, ""))));
    reopened.connect("ann");
    expect(heard(reopened.pass(60))).toBe("speech: Guide says, “Two, Ann.”\nspeech: Guide says, “Three.”");
    expect(reopened.pass(60)).toEqual([]);
  });

  test("forgets the actor of a delay once they have left", () => {
    const world = enter(guide('when talk { after "2s" { move actor to=b; describe "x" to=actor; say "Gone, {actor.name}?" } }'));
    world.connect("bob");
    world.do("bob", "go p");
    world.do("ann", "talk guide", "void");
    const messages = world.pass(5);
    expect(heard(messages)).toBe("");
    expect(heard(messages, "bob")).toBe("speech: Guide says, “Gone, ?”");
    expect(world.engine.surroundings("ann").place).toBe("Void");
  });

  test("lets a region sleep, and catches up once when somebody comes", () => {
    const world = enter(guide('when tick every="10s" { add self.memory.ticks 1 }; when talk { say "{self.memory.ticks}" }'));
    world.do("ann", "void");
    expect(world.engine.untilNextDue(world.now)).toBeUndefined();
    world.pass(1000);
    world.do("ann", "go p");
    expect(world.read("ann", "talk guide")).toContain("“1”");
    world.pass(10);
    expect(world.read("ann", "talk guide")).toContain("“2”");
  });

  test("puts characters where their schedule says, before anyone arrives", () => {
    const schedule = guide("when time at=8 { move self to=b }; when time at=20 { move self to=a }");
    const world = new TestWorld(options(schedule));
    world.connect("root");
    world.do("root", 'create character "Rue"', "time 9");
    expect(world.read("root", "go p")).not.toContain("Guide");
    expect(world.read("root", "time 20")).toContain("Guide arrives.");
    expect(world.read("root", "void", "time 9", "go p")).not.toContain("Guide");
  });

  test("can only be changed by an administrator, and stands still when stopped", () => {
    const world = enter(guide('when talk { after "2s" { say "Now." } }'));
    expect(world.read("ann", "time 9")).toContain("Only an administrator");
    expect(world.read("ann", 'wait "10m"')).toContain("Only an administrator");
    world.connect("root");
    world.do("root", "time stop");
    world.do("ann", "talk guide");
    expect(world.engine.untilNextDue(world.now)).toBeUndefined();
    expect(world.pass(100)).toEqual([]);
    world.do("root", "time start");
    expect(world.engine.untilNextDue(world.now)).toBe(2000);
  });

  test("wakes the host by itself, and a failed save is reported", async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => {});
    const failed = vi.fn();
    const host = await Host.open(options(guide('when talk { after "2s" { say "Now." } }')), { load: async () => new Map(), save, replaceAll: async () => {} }, failed);
    const lines: string[] = [];
    await host.connect("ann", (message) => { if (message.type === "output") lines.push(...message.messages.map(transcribe)); });
    for (const line of ['create character "Ann"', "go p", "talk guide"]) await host.command("ann", line);
    await vi.advanceTimersByTimeAsync(2000);
    expect(lines.at(-1)).toBe("speech: Guide says, “Now.”");
    await host.command("ann", "talk guide");
    save.mockRejectedValueOnce(new Error("disk full"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(failed).toHaveBeenCalledOnce();
    await host.command("ann", "talk guide");
    host.close();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});

describe("characters", () => {
  test("refuse a gift that no trigger wants, and keep one that does", () => {
    const world = enter(guide('when give item=coin needs="actor.memory.asked" { create prize in=actor; say "A fair trade." }; when talk { set actor.memory.asked #true }')
      + '\nitem prize { name "Prize"; description "P" }');
    world.connect("bob");
    world.do("bob", "go p");
    const refused = world.do("ann", "take coin", "give coin to=guide");
    expect(heard(refused)).toBe("text: Guide does not want the Coin.");
    expect(heard(refused, "bob")).toBe("");
    expect(world.read("ann", "talk guide", "give coin to=guide")).toContain("A fair trade.");
    expect(world.read("ann", "inventory")).toBe("text: You are carrying: Prize.");
    expect(world.read("ann", "drop prize", "look")).toContain("You see: Prize.");
  });

  test("do not react to ghosts", () => {
    const world = enter(guide('when enter { say "Hello." }; when look { say "What?" }'));
    world.connect("bob");
    expect(heard(world.do("bob", "go p"), "bob")).not.toContain("Hello.");
    expect(world.read("bob", "look guide")).not.toContain("What?");
  });

  test("can react by chance", () => {
    const talk = (random: number): string => enter(guide('when talk chance=25 { say "Lucky." }'), { random: () => random }).read("ann", "talk guide");
    expect(talk(0.2)).toContain("Lucky.");
    expect(talk(0.3)).toContain("nothing to say");
  });

  test("lend their name to no player", () => {
    const world = new TestWorld(options(guide("")));
    world.connect("ann");
    expect(world.read("ann", 'create character "GUIDE"')).toContain("is taken");
  });
});

describe("scenes", () => {
  const scenes = `${guide("")}
    scene door { with guide; topic "the door"; needs "not actor.memory.knows"; do { say "What door?" }
      choice "Show the coin" needs="actor.has(coin)" { say "That door."; set actor.memory.knows #true; reveal exit=a.secret to=actor }
      choice "Leave it" { say "Good." }
    }
    scene weather { with guide; topic "the weather"; once; do { say "Wet." } }`;

  test("offer only what fits, and number the choices from 1", () => {
    const world = enter(scenes);
    expect(world.read("ann", "talk guide")).toBe("text: You could ask Guide about: the door, the weather.");
    expect(world.read("ann", "ask guide about=door")).toBe("speech: Guide says, “What door?”\ntext: 1. Leave it");
    expect(world.read("ann", "take coin", "ask guide about=door")).toContain("1. Show the coin");
    expect(world.read("ann", "choose 1")).toContain("That door.");
    expect(world.read("ann", "choose 1")).toContain("nothing to choose");
    expect(world.read("ann", "ask guide about=weather")).toContain("Wet.");
    expect(world.read("ann", "talk guide")).toBe("text: Guide has nothing to say.");
  });

  test("show a hidden exit to the one who earned it", () => {
    const world = enter(scenes);
    world.connect("bob");
    world.do("bob", 'create character "Bob"', "go p");
    world.do("ann", "take coin", "ask guide about=door", "choose 1");
    expect(world.read("ann", "look")).toContain("Exits: north, secret.");
    expect(world.read("bob", "look")).toContain("Exits: north.");
  });

  test("end when either one leaves", () => {
    const world = enter(scenes);
    expect(world.read("ann", "ask guide about=door", "north", "choose 1")).toContain("Guide is not here");
  });
});

describe("builders", () => {
  test("make characters in a region, and players make theirs in the void", () => {
    const world = enter("");
    world.connect("root");
    world.do("root", 'create character "Rue"', "go p");
    expect(world.read("root", 'create character cook { when talk { say "Soup?" } }')).toContain("Created the character cook");
    world.do("root", "publish");
    expect(world.read("root", "talk cook")).toContain("Soup?");
    expect(world.read("ann", "create character helper")).toContain("New characters begin in the void");
  });

  test("change one trigger and leave the others alone", () => {
    const world = enter(guide('when hear match="a" { say "A" }; when hear match="b" { say "B" }'));
    world.connect("root");
    world.do("root", 'change p:guide { when hear match="b" { say "Bee" } }', "change p:guide { when hear match=\"a\" #null }", "publish p");
    expect(world.read("ann", "say b")).toContain("Bee");
    expect(world.read("ann", "say a")).toBe("speech: You say, “a”");
  });

  test("see why a trigger did not run", () => {
    const world = enter(guide('when talk needs="actor.memory.trust >= 3" { say "Friend." }; when talk { add actor.memory.trust 1 }'));
    world.connect("root");
    world.do("ann", "talk guide", "talk guide");
    expect(world.read("root", "trace p")).toContain("its needs were not met (actor.memory.trust is 1)");
    expect(world.read("ann", "trace")).toContain("You cannot build here");
  });
});

test("an else on the same line as its if is explained", () => {
  expect(problemsIn(guide('when talk { if "words" { say "x" } else { say "y" } }'))[0]).toContain("before else");
});

test.each([
  ['when dance { say "x" }', "needs one event"],
  ["when talk { }", "Say what happens"],
  ['when talk { shout "x" }', '"shout" is not something a trigger can do'],
  ['when talk { stop "x" }', "Only a before trigger"],
  ['before tick every="1m" { say "x" }', "Nothing can stop a tick"],
  ['when tick every="1s" { say "x" }', "at least 10 seconds"],
  ['when tick every="1m" { create coin in=actor }', "there is no actor"],
  ["when time at=24 { emote \"x\" }", "whole hour from 0 to 23"],
  ['when talk needs="actor.memory.x >" { say "x" }', "ends too soon"],
  ['when talk needs="actor.skill.x > 1" { say "x" }', "not something a condition can ask about"],
  ['when talk needs="actor.has(sword)" { say "x" }', 'no item "sword"'],
  ['when talk { say "{actor.secret}" }', "not something a condition can ask about"],
  ["when talk { move self to=void:x }", "in another region"],
  ["when talk { reveal exit=a.cellar }", 'no exit "a.cellar"'],
  ['when talk { else { say "x" } }', "straight after an if"],
  ["when talk { set actor.name Bob }", "Name what to remember"],
])("the checker explains: %s", (trigger, message) => {
  expect(problemsIn(guide(trigger)).join("\n")).toContain(message);
});
