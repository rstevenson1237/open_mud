import { describe, expect, test } from "vitest";
import { parseCommand } from "../src/engine/command.ts";
import { findNamed } from "../src/engine/names.ts";

describe("commands", () => {
  test.each([
    ["n", { verb: "go", args: ["north"], fields: [] }],
    ["LOOK", { verb: "look", args: [], fields: [] }],
    ["take “rusty lantern”", { verb: "take", args: ["rusty lantern"], fields: [] }],
    ["take coin nth=2", { verb: "take", args: ["coin"], number: 2, fields: [] }],
    ["say It's (fine); \"really\" {", { verb: "say", args: ["It's (fine); \"really\" {"], fields: [] }],
    ['"hello', { verb: "say", args: ["hello"], fields: [] }],
    [":waves", { verb: "emote", args: ["waves"], fields: [] }],
  ])("reads %s", (line, command) => expect(parseCommand(line)).toEqual(command));

  test.each([
    ["take rusty lantern", 'take "rusty lantern"'],
    ["take", "take needs an item"],
    ["dance", 'do not know the command "dance"'],
    ["constructor", "do not know the command"],
    ["__proto__", "do not know the command"],
    ["look; who", "one command at a time"],
    ["look { x }", "does not take a { } block"],
    ["take coin nth=0", "whole number"],
    ["take coin colour=red", "does not use colour="],
    ['take "coin', "I could not read that"],
    [`say ${"x".repeat(2001)}`, "too long to say"],
    ["say", "Add some words"],
    ["   ", "Type a command"],
    ["x".repeat(20_001), "too long"],
  ])("explains what is wrong with %s", (line, advice) => expect(() => parseCommand(line)).toThrow(advice));
});

describe("names", () => {
  const things = [
    { id: "p:lamp", name: "Brass Lamp" },
    { id: "p:old", name: "Lamp" },
    { id: "p:key", name: "Iron Key", aliases: ["opener"] },
    { id: "p:key-two", name: "Iron Key" },
  ];
  const find = (wanted: string, nth?: number): string => findNamed(wanted, things, nth).id;

  test("prefer an id, then a full name, then part of one", () => {
    expect(find("lamp")).toBe("p:lamp");
    expect(find("p:old")).toBe("p:old");
    expect(find("opener")).toBe("p:key");
    expect(find("bra")).toBe("p:lamp");
  });

  test("ask when several match, and nth= answers", () => {
    expect(() => find("iron")).toThrow("Which one do you mean? Iron Key (nth=1), Iron Key (nth=2)");
    expect(find("iron", 2)).toBe("p:key-two");
    expect(() => find("iron", 3)).toThrow("only 2");
  });
});
