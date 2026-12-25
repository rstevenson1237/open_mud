import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { complete } from "../src/browser/completion.ts";
import { STYLE_CHOICES } from "../src/engine/content.ts";

const css = await readFile(new URL("../src/browser/style.css", import.meta.url), "utf8");
/** The dark theme, the light theme, and the light theme chosen by the device. */
const themes = [...css.matchAll(/color-scheme: (dark|light);([^}]*)/g)].map(([, name, body = ""]) => ({
  name,
  colors: Object.fromEntries([...body.matchAll(/--([a-z]+): (#[0-9a-f]{6})/g)].map(([, key = "", value = ""]) => [key, value])),
}));

test("every theme has the same colours, and both light themes match", () => {
  expect(themes.map(({ name }) => name)).toEqual(["dark", "light", "light"]);
  expect(Object.keys(themes[1]!.colors)).toEqual(Object.keys(themes[0]!.colors));
  expect(themes[2]).toEqual(themes[1]);
});

test("every text colour is readable, even at the faintest point of a fade", () => {
  for (const { name, colors } of themes) {
    for (const color of ["ink", "quiet", "link", "alert", ...STYLE_CHOICES.color]) {
      const canFade = (STYLE_CHOICES.color as readonly string[]).includes(color);
      const ratio = contrast(colors[color]!, colors.page!, canFade ? 0.8 : 1);
      expect(ratio, `${color} in the ${name} theme`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("every style choice has a rule", () => {
  for (const [aspect, choices] of Object.entries(STYLE_CHOICES)) {
    for (const choice of choices) expect(css).toContain(`.${aspect}-${choice} {`);
  }
});

test("Tab completes commands and names", () => {
  const known = { verbs: ["take", "tell", "look"], names: ["Rusty Lantern", "Rusty Nail", "north"] };
  expect(complete("loo", known)).toBe("look ");
  expect(complete("t", known)).toBeUndefined();
  expect(complete("take ru", known)).toBe('take "Rusty ');
  expect(complete('take "Rusty l', known)).toBe('take "Rusty Lantern" ');
  expect(complete("go n", known)).toBe("go north ");
  expect(complete("", known)).toBeUndefined();
  expect(complete("take zz", known)).toBeUndefined();
});

/** WCAG contrast between text at some opacity and the page behind it. */
function contrast(text: string, page: string, opacity: number): number {
  const channels = (hex: string): number[] => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  const luminance = (rgb: number[]): number => {
    const [r = 0, g = 0, b = 0] = rgb.map((value) => {
      const share = value / 255;
      return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const behind = channels(page);
  const blended = channels(text).map((value, index) => value * opacity + behind[index]! * (1 - opacity));
  const [light = 0, dark = 0] = [luminance(blended), luminance(behind)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}
