import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const sessionFile = (session: string, part: string): URL => new URL(`../sessions/${session}.${part}.txt`, import.meta.url);

test.beforeEach(({ page }) => {
  // Anything the page's own content policy blocks also arrives here.
  page.on("console", (message) => {
    if (message.type() === "error") throw new Error(message.text());
  });
  page.on("pageerror", (error) => {
    throw error;
  });
});

async function open(page: Page): Promise<void> {
  await page.goto("");
  await expect(page.locator(".title").first()).toBeVisible();
}

/** Sends a command and waits for its answer. */
async function type(page: Page, line: string): Promise<void> {
  await page.getByLabel("Command").fill(line);
  await page.keyboard.press("Enter");
  await expect(page.locator("#log > .typed:last-child")).toHaveCount(0);
}

for (const session of ["first-visit", "building", "living", "contests", "english", "portal", "mysteries"]) test(`gives the recorded output of the ${session} session`, async ({ page }) => {
  await open(page);
  for (const line of (await readFile(sessionFile(session, "commands"), "utf8")).trimEnd().split("\n")) await type(page, line);
  const heard = await page.locator(".entry:not(.typed):not(.art)").evaluateAll((entries) =>
    entries.map((entry) => {
      const kind = (entry.classList[1] ?? "").replace("art-description", "art");
      return `${kind}: ${entry.textContent}`.replace(/\s+/g, " ").trim();
    }));
  // Only the time of publishing may differ.
  const output = `${heard.join("\n")}\n`.replace(/\d{4}-\d\d-\d\d \d\d:\d\d UTC/g, "2026-01-01 00:00 UTC");
  expect(output).toBe(await readFile(sessionFile(session, "expected"), "utf8"));
});

test("keeps everything after a reload", async ({ page }) => {
  await open(page);
  for (const line of ['create character "Robin"', "go emberfall", "n", "n", "take lantern"]) await type(page, line);
  await page.reload();
  await expect(page.locator(".title")).toHaveText("Lamplighters' Row");
  await expect(page.locator("#character")).toHaveText("Robin");
  await type(page, "inventory");
  await expect(page.locator(".entry").last()).toHaveText("You are carrying: Rusty Lantern.");
});

test("runs in one tab at a time, and either can take over", async ({ page, context }) => {
  await open(page);
  await type(page, 'create character "Robin"');

  const second = await context.newPage();
  await second.goto("");
  await expect(second.getByRole("dialog")).toContainText("already open in another tab");
  await second.getByRole("button", { name: "Use it in this tab" }).click();
  await expect(second.locator("#character")).toHaveText("Robin");
  await expect(page.getByRole("dialog")).toContainText("now open in another tab");

  await type(second, "go emberfall");
  await page.getByRole("button", { name: "Use it in this tab" }).click();
  await expect(page.locator("#place")).toHaveText("The Gatehouse");
});

test("backs up and restores the world", async ({ page }) => {
  await open(page);
  await type(page, 'create character "Robin"');
  await expect(page.locator("#last-backup")).toHaveText("No backup yet");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Back up" }).click();
  const backup = await (await downloading).path();
  await expect(page.locator("#last-backup")).toContainText("Last backup:");

  await type(page, "go emberfall");
  await page.getByRole("button", { name: "Restore" }).click();
  await page.locator("#backup-file").setInputFiles(backup);
  await expect(page.locator(".notice").last()).toHaveText("Your backup has been restored.");
  await expect(page.locator("#place")).toHaveText("The Void");

  await page.locator("#backup-file").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.locator(".error").last()).toHaveText("This file is not an Open Mud backup.");
});

test("shows typed text as text, never as HTML", async ({ page }) => {
  await open(page);
  await type(page, 'create character "Robin"');
  await type(page, "say <img src=x onerror=alert(1)>");
  await expect(page.locator(".speech")).toContainText("<img src=x");
  await expect(page.locator("#log img")).toHaveCount(0);
});

test("a link fills the prompt, and Tab completes a name", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Emberfall", exact: true }).click();
  const prompt = page.getByLabel("Command");
  await expect(prompt).toHaveValue("go emberfall");
  await expect(prompt).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#place")).toHaveText("The Gatehouse");
  await prompt.fill("go no");
  await page.keyboard.press("Tab");
  await expect(prompt).toHaveValue("go north ");
});

test("screen reader mode describes art, and is remembered", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("log")).toContainText("A scatter of stars");
  await page.getByRole("button", { name: "Display" }).click();
  await page.getByLabel("Screen reader mode").check();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".art").first()).toBeHidden();
  await page.reload();
  await expect(page.locator(".art-description").first()).toBeVisible();
  await expect(page.locator(".art").first()).toBeHidden();
});

test("fits a phone without scrolling sideways", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByLabel("Command")).toBeInViewport();
});

test("the editor marks mistakes, saves, and warns about unsaved work", async ({ page }) => {
  await open(page);
  await type(page, "go emberfall");
  await page.getByLabel("Command").fill("edit");
  await page.keyboard.press("Enter");
  const editor = page.getByRole("dialog", { name: "Edit gatehouse in emberfall" });
  const text = editor.getByRole("textbox");
  const original = await text.inputValue();
  expect(original).toContain('name "The Gatehouse"');

  await text.fill(original.replace("exit void to=void", "exit void to=("));
  await editor.getByRole("button", { name: "Save to the draft" }).click();
  await expect(editor.getByRole("status")).toContainText("Not saved");
  await editor.getByRole("button", { name: /^Line \d+/ }).first().click();
  await expect(text).toBeFocused();

  await text.fill(original.replace("The Gatehouse", "The Old Gate"));
  await editor.getByRole("button", { name: "Close" }).click();
  await expect(editor).toContainText("not saved");
  await page.keyboard.press("Tab");
  await editor.getByRole("button", { name: "Save to the draft" }).click();
  await expect(editor).toBeHidden();
  await type(page, "publish");
  await type(page, "look");
  await expect(page.locator(".title").last()).toHaveText("The Old Gate");
  await page.reload();
  await expect(page.locator(".title").last()).toHaveText("The Old Gate");
});

test("a region goes out as a file and comes back in", async ({ page }) => {
  await open(page);
  const shipped = await readFile(new URL("../../packs/emberfall.md", import.meta.url), "utf8");
  const downloading = page.waitForEvent("download");
  await type(page, "export emberfall");
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("emberfall.md");
  expect(await readFile(await download.path(), "utf8")).toBe(shipped);

  await page.getByLabel("Command").fill("import");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Import a file" })).toBeVisible();
  const buffer = Buffer.from(shipped.replace("The Gatehouse", "The Water Gate"));
  await page.locator("#import-file").setInputFiles({ name: "emberfall.md", mimeType: "text/markdown", buffer });
  await expect(page.locator(".notice").last()).toContainText("2 lines differ");
  await type(page, "publish emberfall");
  await type(page, "go emberfall");
  await expect(page.locator(".title").last()).toHaveText("The Water Gate");
});

test("characters act by themselves, and a delay survives a reload", async ({ page }) => {
  await open(page);
  for (const line of ['create character "Robin"', "time 9", "go emberfall", "time stop", "north"]) await type(page, line);
  await page.reload();
  await expect(page.locator(".title")).toHaveText("Market Square");
  await type(page, "time start");
  await expect(page.locator(".speech").last()).toHaveText("Old Marta says, “New face. Mind the fountain.”", { timeout: 10_000 });
});

test("a contest goes on by itself, one beat at a time, and through a reload", async ({ page }) => {
  await open(page);
  for (const line of ["dice 30", 'create character "Robin"', "go emberfall", "north", "go cellar", "east", "attack bram"]) await type(page, line);
  await expect(page.locator(".action", { hasText: "Bram loses" }).first()).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.locator(".action", { hasText: "Bram loses" }).first()).toBeVisible({ timeout: 10_000 });
});

test("a command can run over several lines", async ({ page }) => {
  await open(page);
  await type(page, "home");
  await type(page, 'create item chair {\n  name "Creaky Chair"\n  description "It creaks."\n}');
  await type(page, "publish");
  await type(page, "look");
  await expect(page.locator(".entry").last()).toHaveText("You see: Creaky Chair.");
  await expect(page.getByLabel("Command")).toHaveAttribute("rows", "1");
});
