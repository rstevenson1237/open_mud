import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readShipped } from "../../src/server/packs.ts";
import { startServer } from "../../src/server/server.ts";
import type { Server } from "../../src/server/server.ts";
import { readSite } from "../../src/server/site.ts";

const PASSWORD = "seven grey herons waiting";

interface World {
  server: Server;
  /** Stops the server and starts it again on the same address, as an update would. */
  restart(): Promise<void>;
}

const test = base.extend<{ world: World }>({
  world: async ({}, use) => {
    const folder = await mkdtemp(join(tmpdir(), "open-mud-"));
    const start = async (port: number): Promise<Server> => startServer({
      file: join(folder, "world.db"), port, site: await readSite(new URL("../../dist/", import.meta.url)), world: { shipped: await readShipped() },
    });
    const world: World = {
      server: await start(0),
      async restart() {
        const port = Number(new URL(world.server.address).port);
        await world.server.close();
        world.server = await start(port);
      },
    };
    await use(world);
    await world.server.close();
    await rm(folder, { recursive: true });
  },
});

async function register(page: Page, world: World, name: string, isAdmin = false): Promise<void> {
  await page.goto(world.server.address);
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Account name").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Invitation code").fill(world.server.accounts.invite(isAdmin));
  await page.getByRole("button", { name: "Create the account" }).click();
  await expect(page.locator(".title").first()).toHaveText("The Void");
}

async function type(page: Page, line: string, answer: string): Promise<void> {
  await page.getByLabel("Command").fill(line);
  await page.keyboard.press("Enter");
  await expect(page.locator("#log")).toContainText(answer);
}

test("two people meet, and stay logged in after a reload", async ({ page, browser, world }) => {
  const problems: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
  await register(page, world, "Ann");
  await expect(page.getByRole("button", { name: "Back up" })).toBeHidden();
  await type(page, 'create character "Robin"', "You are now Robin.");

  const other = await (await browser.newContext()).newPage();
  await register(other, world, "Ben");
  await type(other, 'create character "Wren"', "You are now Wren.");
  await type(other, "say Good evening", "You say");
  await expect(page.locator("#log")).toContainText("Wren says, “Good evening”");

  await page.reload();
  await expect(page.locator("#character")).toHaveText("Robin");
  await expect(page.locator("#login")).toBeHidden();
  expect(problems).toEqual([]);
  await other.context().close();
});

test("explains what is wrong when logging in, and logs out", async ({ page, world }) => {
  await register(page, world, "Ann");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await page.getByLabel("Account name").fill("Ann");
  await page.getByLabel("Password", { exact: true }).fill("not the password");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("That name and password do not match an account.");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.locator(".title").first()).toHaveText("The Void");
});

test("carries on by itself when the server restarts", async ({ page, world }) => {
  await register(page, world, "Ann");
  await type(page, 'create character "Robin"', "You are now Robin.");
  await type(page, "go emberfall", "The Gatehouse");
  await world.restart();
  await expect(page.locator("#log")).toContainText("The connection is lost. Trying again…");
  await expect(page.locator("#log")).toContainText("You are connected again.", { timeout: 15_000 });
  await expect(page.locator(".title").last()).toHaveText("The Gatehouse");
  await type(page, "say Still here", "You say, “Still here”");
});

test("plays in one tab at a time, and either can take over", async ({ page, context, world }) => {
  await register(page, world, "Ann");
  const second = await context.newPage();
  await second.goto(world.server.address);
  await expect(second.locator(".title").first()).toHaveText("The Void");
  await expect(page.getByRole("dialog")).toContainText("playing in another tab or on another device");
  await page.getByRole("button", { name: "Use it in this tab" }).click();
  await expect(second.getByRole("dialog")).toContainText("another tab");
  await type(page, "who", "Nobody but ghosts.");
});

test("lets the administrator invite people, and anyone change their password", async ({ page, world }) => {
  await register(page, world, "Ann", true);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Make an invitation" }).click();
  await expect(page.locator("#account-status")).toHaveText(/: (\w{4}-){3}\w{4}$/);
  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByLabel("New password").fill("nine lamps on the river");
  await page.getByRole("button", { name: "Change it" }).click();
  await expect(page.locator("#account")).toBeHidden();
  await expect(page.locator(".title").first()).toHaveText("The Void");
  await page.waitForLoadState();
  await expect(page.locator("#login")).toBeHidden();
  await expect(page.locator("#stopped")).toBeHidden();
});

test("fits a phone, login included", async ({ page, world }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(world.server.address);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByLabel("Invitation code")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("somebody blocks and reports another player with the links, and the administrator deals with it", async ({ page, browser, world }) => {
  await register(page, world, "Ann", true);
  await type(page, 'create character "Robin"', "You are now Robin.");
  const [bens, cats] = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()];
  await register(bens, world, "Ben");
  await type(bens, 'create character "Wren"', "You are now Wren.");
  await register(cats, world, "Cat");
  await type(cats, 'create character "Fox"', "You are now Fox.");
  await type(bens, "say You are useless", "You say");

  await cats.locator("#log").getByRole("button", { name: "Wren", exact: true }).last().click();
  await cats.keyboard.press("Enter");
  await cats.locator("#log").getByRole("button", { name: "report", exact: true }).click();
  await cats.keyboard.press("Enter");
  await expect(cats.locator("#log")).toContainText("This is report 1");
  await cats.locator("#log").getByRole("button", { name: "block Wren" }).click();
  await cats.keyboard.press("Enter");
  await expect(cats.locator("#log")).toContainText("no longer see or hear each other");

  await page.locator("#log").getByRole("button", { name: "reports 1" }).click();
  await page.keyboard.press("Enter");
  await expect(page.locator("#log")).toContainText("Wren says, “You are useless”");
  await type(page, 'suspend Wren "1d" about="Insults"', "Wren is suspended until");
  await expect(bens.locator("#log")).toContainText("You cannot play until");
  await expect(bens.locator("#place")).toHaveText("suspension");
  await Promise.all([bens.context().close(), cats.context().close()]);
});
