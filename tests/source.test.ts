import { describe, expect, test } from "vitest";
import { readKdl, writeKdl } from "../src/engine/kdl.ts";
import type { KdlNode } from "../src/engine/kdl.ts";
import { addDefinition, changeDefinition, definitionText, removeDefinition, replaceDefinition } from "../src/engine/source.ts";

const FILE = `# Town

Notes stay here.

\`\`\`kdl
pack town version="1" format=1

// About the lamp
item lamp {
  name   "Lamp" // odd spacing
  tags light  metal
  in square
}
item coin { name "Coin"; in square }
item bare
location square {
  exit north to=hill // steep
  exit south to=river
}
\`\`\`

More notes.
`;

function nodes(kdl: string): KdlNode[] {
  const result = readKdl(kdl);
  if ("problems" in result) throw new Error(result.problems[0]?.message);
  return result.nodes;
}

const change = (id: string, fields: string, file = FILE): string => changeDefinition(file, id, nodes(fields));

/** Lines that were removed, then lines that were added. */
function difference(before: string, after: string): string[] {
  const [a, b] = [before.split("\n"), after.split("\n")];
  return [...a.filter((line) => !b.includes(line)).map((line) => `-${line}`), ...b.filter((line) => !a.includes(line)).map((line) => `+${line}`)];
}

describe("changing one field leaves everything else alone", () => {
  test.each([
    ["a value, keeping its comment", "lamp", 'name "Brass Lamp"', ['-  name   "Lamp" // odd spacing', '+  name "Brass Lamp" // odd spacing']],
    ["a list", "lamp", "tags { add old light; remove metal }", ["-  tags light  metal", "+  tags light old"]],
    ["a new field", "lamp", "fixed", ["+  fixed"]],
    ["a removed field", "lamp", "tags #null", ["-  tags light  metal"]],
    ["one of several exits", "square", "exit north to=tower", ["-  exit north to=hill // steep", "+  exit north to=tower // steep"]],
    ["a new exit", "square", "exit up to=roof", ["+  exit up to=roof"]],
    ["a removed exit", "square", "exit south #null", ["-  exit south to=river"]],
    ["a one-line definition", "coin", 'name "Gold Coin"; fixed', ['-item coin { name "Coin"; in square }', '+item coin { name "Gold Coin"; in square; fixed }']],
    ["a field cut from one line", "coin", "name #null", ['-item coin { name "Coin"; in square }', "+item coin {  in square }"]],
    ["a definition with no fields", "bare", "name Bare", ["-item bare", "+item bare {", "+  name Bare"]],
  ])("%s", (_, id, fields, expected) => expect(difference(FILE, change(id, fields))).toEqual(expected));
});

test("Windows line endings are kept", () => {
  const windows = FILE.replaceAll("\n", "\r\n");
  const added = addDefinition(change("lamp", "fixed; name Lamplet", windows), nodes("item key { name Key }")[0]!);
  expect(added.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
});

test("adding and then removing a definition keeps its neighbours", () => {
  const added = addDefinition(FILE, nodes('item key { name "Key" }')[0]!);
  expect(added.startsWith(FILE)).toBe(true);
  expect(definitionText(added, "key")).toBe("item key {\n  name Key\n}");
  expect(definitionText(removeDefinition(added, "key"), "lamp")).toBe(definitionText(FILE, "lamp"));
  expect(() => definitionText(removeDefinition(FILE, "coin"), "coin")).toThrow("nothing with the id");
});

test("replacing keeps the author's own text, but not a new id", () => {
  expect(definitionText(replaceDefinition(FILE, "coin", 'item coin {   name "C" }'), "coin")).toBe('item coin {   name "C" }');
  expect(() => replaceDefinition(FILE, "coin", "item money")).toThrow("Ids never change");
  expect(() => replaceDefinition(FILE, "coin", "item coin; item x")).toThrow("Keep this as one item");
});

test("text that would break out of its block is refused", () => {
  const text = "x\n```\n\n# Not mine\n\n```kdl\nitem stolen";
  const sneaky = replaceable(text);
  expect(() => replaceDefinition(FILE, "coin", sneaky)).toThrow("nothing was");
});

const replaceable = (text: string): string => `item coin { name """\n${text}\n""" }`;

test("a block in a list is left for the author to edit", () => {
  const listed = `${FILE}\n- One:\n\n  \`\`\`kdl\n  item gem {\n    name Gem\n  }\n  \`\`\`\n`;
  expect(() => change("gem", "fixed", listed)).toThrow("edit file");
});

test.each([
  'item a b=1 c=#true d=#null -2.5 "two words" "true" "" "a\\"b\\\\c"',
  'item a {\n  text "one\\ntwo \\"\\"\\" three\\n\\nfour"\n}',
  'item a "  \\n x" "tab\\there" "\\u{202E}" #inf #-inf',
])("written KDL reads back the same: %s", (kdl) => {
  const [node] = nodes(kdl);
  const [again] = nodes(writeKdl(node!));
  const plain = (item: KdlNode | undefined): unknown => JSON.stringify(item, (key, value) => (["line", "start", "end"].includes(key) ? undefined : value instanceof Map ? [...value] : value === Infinity ? "inf" : value));
  expect(plain(again)).toBe(plain(node));
});
