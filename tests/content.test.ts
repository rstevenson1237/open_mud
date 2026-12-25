import { describe, expect, test } from "vitest";
import { loadContent } from "../src/engine/content.ts";
import type { Problem } from "../src/engine/content.ts";
import { readMarkup } from "../src/engine/markup.ts";
import { shipped } from "./helpers.ts";

function problemsIn(kdl: string): Pick<Problem, "line" | "message" | "severity">[] {
  const text = `# Notes\n\n\`\`\`kdl\npack p version="1" format=1\n${kdl}\n\`\`\`\n`;
  return loadContent([{ name: "p.md", text }]).problems;
}

test("the shipped packs have no problems", () => {
  expect(loadContent([...shipped.packs, { name: "home-template.md", text: shipped.homeTemplate }]).problems).toEqual([]);
});

describe("problems name the line in the Markdown file", () => {
  // The first line after the pack is line 5 of the file.
  test.each([
    ['item coin {\n  name "Coin\n}', 7, "missing its closing quote"],
    ["monster orc", 5, "not a kind of content"],
    ["item Bad_Id", 5, "lowercase letters"],
    ['style s {\n  color pink\n}', 6, "color must be one of"],
    ['style s {\n  colour red\n}', 6, 'unknown field "colour"'],
    ['item coin { name "C"; description "[x]{.none}"; in nowhere }', 5, "not a location"],
    ['item coin { name "C"; description "[x]{.none}"; in nowhere }', 5, 'the style "none"'],
    ['region p { name "P"; description "P"; entrance a }', 5, "is not a location in this region"],
    ['region q { name "P"; description "P"; entrance a }', 5, "must share its id"],
    ['location a { name "A"; description "A"; exit up to=b }', 5, 'leads to "b"'],
    ['location a { name "A"; description "A"; art "x" }', 5, "cannot see it"],
    ['style s\nstyle s', 6, "already used"],
    ["item p", 5, "already used"],
  ])("%s", (kdl, line, message) => {
    expect(problemsIn(kdl)).toContainEqual(expect.objectContaining({ line, message: expect.stringContaining(message) }));
  });
});

test("a pack from another format is refused", () => {
  const { problems } = loadContent([{ name: "p.md", text: '```kdl\npack p version="1" format=2\n```' }]);
  expect(problems[0]?.message).toContain("reads pack format 1");
});

test("example blocks are ignored", () => {
  const text = '```kdl\npack p version="1" format=1\nregion p { name "P"; description "P"; entrance a }\nlocation a { name "A"; description "A" }\n```\n\n```kdl example\nnonsense (\n```';
  expect(loadContent([{ name: "p.md", text }]).problems).toEqual([]);
});

test("markup becomes parts, and anything else stays as text", () => {
  expect(readMarkup('A **loud** *soft* [stone]{.old} [door](cmd:"go in") <b>x</b> [y](http://z)', "p")).toEqual([
    { text: "A " }, { text: "loud", strong: true }, { text: " " }, { text: "soft", soft: true }, { text: " " },
    { text: "stone", style: "p:old" }, { text: " " }, { text: "door", command: "go in" },
    { text: " <b>x</b> [y](http://z)" },
  ]);
});
