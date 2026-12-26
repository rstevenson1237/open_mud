import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { parseCommand, writeCommand } from "../src/engine/command.ts";
import { shipped, TestWorld, transcribe } from "./helpers.ts";

const fair = await readFile(new URL("./english/fair.md", import.meta.url), "utf8");

/** How to reach each place that the sentences are typed in. */
const PLACES: Record<string, string[]> = {
  ghost: [],
  void: ['create character "Robin"'],
  square: ['create character "Robin"', "go emberfall", "n", "e", "take key", "w", "w", "e", "n", "take lantern", "take wicks", "s"],
  row: ['create character "Robin"', "go emberfall", "n", "n"],
  cellar: ['create character "Robin"', "go emberfall", "n", "e", "take key", "w", "go cellar"],
  landing: ['create character "Robin"', "go emberfall", "n", "go cellar", "e"],
  fight: ['create character "Robin"', "go emberfall", "n", "go cellar", "e", "attack bram"],
  talk: ['create character "Robin"', "go emberfall", "n", "w", "look ledger", "e", 'ask marta about="the old cellar"'],
  home: ['create character "Robin"', "home", 'create item bench { name "Old Bench" }'],
  fair: ['create character "Robin"', "go fair"],
};
const DESTRUCTIVE = /^(give|remove|discard|undo|publish)\b/;

const worldIn = (place: string): TestWorld => {
  const world = new TestWorld({ shipped: { ...shipped, packs: [...shipped.packs, { name: "fair.md", text: fair }] }, root: "you" });
  world.connect("you");
  world.do("you", "time 9", "time stop", "dice 30", ...PLACES[place]!);
  return world;
};

/** The commands that a sentence became, or what happened instead. */
function understand(place: string, sentence: string): string {
  const heard = worldIn(place).do("you", sentence).filter(({ to }) => to === "you").map(transcribe);
  const steps = heard.flatMap((line) => {
    const [, command] = /^notice: \((.*)\)$/.exec(line) ?? [];
    if (command !== undefined) return [command];
    return /^(notice: Do you mean|text: Which do you mean)/.test(line) ? ["ask"] : [];
  });
  // A strict command is carried out without being repeated.
  if (!steps.length && !heard.some((line) => line.startsWith("error"))) return writeCommand(parseCommand(sentence));
  return steps.join("; ") || "nothing";
}

const sentences = (await readFile(new URL("./english/sentences.txt", import.meta.url), "utf8"))
  .split(/^\[(\w+)\]$/m).slice(1)
  .flatMap((part, index, parts) => (index % 2 ? part.trim().split("\n").map((line) => {
    const [sentence = "", expected = ""] = line.split(" => ");
    return { place: parts[index - 1]!, sentence, expected };
  }) : []));

test("plain English becomes the right commands", () => {
  const wrong = sentences.map((one) => ({ ...one, actual: understand(one.place, one.sentence) })).filter(({ actual, expected }) => actual !== expected);
  const report = wrong.map(({ place, sentence, expected, actual }) => `[${place}] ${sentence} => ${actual}, not ${expected}`).join("\n");
  expect(wrong.filter(({ actual }) => actual.split("; ").some((step) => DESTRUCTIVE.test(step))), report).toEqual([]);
  expect(report).toBe("");
}, 60_000);

describe("a conversation in plain English", () => {
  const read = (place: string, ...lines: string[]): string => worldIn(place).read("you", ...lines);

  test.each([
    ["the red one", "take \"Red Ball\""],
    ["blue", "take \"Blue Ball\""],
    ["2", "take \"Blue Ball\""],
    ["the first", "take \"Red Ball\""],
    ['take "Red Ball"', "take \"Red Ball\""],
  ])("asks which, and takes %s for an answer", (answer, command) => {
    expect(read("fair", "take the ball")).toBe("text: Which do you mean: Red Ball, Blue Ball.");
    expect(read("fair", "take the ball", answer)).toContain(`notice: (${command})\naction: You take`);
  });

  test("goes on with the rest of the line after an answer", () => {
    expect(read("fair", "take the ball and give it to Tom", "red")).toContain('notice: (give "Red Ball" to=Tom)');
    expect(read("fair", "take the ball and give it to Tom", "red", "inventory")).toBe("text: You are carrying nothing.");
  });

  test("forgets a question when anything else is typed", () => {
    expect(read("fair", "take the ball", "inventory", "red")).toContain("I did not understand that");
    expect(read("fair", "take the ball", "never mind")).toBe("text: All right.");
    expect(read("fair", "take the ball", "never mind", "inventory")).toBe("text: You are carrying nothing.");
  });

  test("deletes and undoes only after a yes", () => {
    expect(read("home", "delete the bench")).toBe('notice: Do you mean remove "Old Bench"? Type yes or no.');
    expect(read("home", "delete the bench", "show bench")).toContain("Old Bench");
    expect(read("home", "delete the bench", "no", "yes")).toContain("I did not understand that");
    expect(read("home", "delete the bench", "yes")).toContain("Removed bench");
  });

  test("keeps the steps that worked when a later one fails", () => {
    expect(read("row", "take the lantern and take the zebra")).toContain('You see nothing called "zebra" here.');
    expect(read("row", "take the lantern and take the zebra", "inventory")).toBe("text: You are carrying: Rusty Lantern.");
  });

  test("does nothing at all if part of a line makes no sense", () => {
    for (const line of ["take the lantern. Frobnicate it.", "take the lantern and don't drop it"]) {
      expect(read("row", line)).toMatch(/^error/);
      expect(read("row", line, "inventory")).toBe("text: You are carrying nothing.");
    }
  });

  test("never mentions what the player has not found", () => {
    for (const line of ["go to the smugglers' cellar", "enter the cellar", "go to the watchtower"]) {
      expect(read("square", line)).toMatch(/^error: There is no exit called "[^"]+" here\.$/);
    }
  });

  test("leaves the strict command line's own errors alone", () => {
    expect(read("square", "look zebra")).toBe('error: You see nothing called "zebra" here.');
    expect(read("square", "give lantern to=zebra")).toBe('error: You see nothing called "zebra" here.');
    expect(read("square", "attack marta")).toBe("error: Old Marta will not be drawn into that.");
  });

  test("answers the longest and strangest lines quickly", () => {
    const world = worldIn("fair");
    const lines = ["give a ball to tom ".repeat(12), "and ".repeat(5000), "take ball, ".repeat(9), "a ".repeat(60), "(".repeat(500), "put it in it with it to it ".repeat(8)];
    const start = performance.now();
    for (const line of lines) world.do("you", line);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
