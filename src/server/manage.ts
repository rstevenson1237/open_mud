// Looks after accounts from the server's own computer: npm run accounts
import { existsSync } from "node:fs";
import { join } from "node:path";
import { AccountError, Accounts } from "./accounts.ts";
import { openDatabase } from "./database.ts";

const USAGE = `Use one of:
  npm run accounts list              List the accounts and their characters
  npm run accounts invite            Make a code that lets one person join
  npm run accounts reset "Robin"     Give an account a new password
  npm run accounts close "Robin"     Log somebody out, and keep them out
  npm run accounts open "Robin"      Let them back in`;

const file = join(process.env.OPEN_MUD_FOLDER ?? "world", "world.db");
const [action, name = ""] = process.argv.slice(2);

async function manage(accounts: Accounts): Promise<string> {
  switch (action) {
    case "list": return accounts.list().map(({ name: known, isAdmin, isClosed, characters }) => `${known}${isAdmin ? " (administrator)" : ""}${isClosed ? " (closed)" : ""}${characters.length ? `, plays ${characters.join(", ")}` : ""}`).join("\n") || "There are no accounts yet.";
    case "invite": return `This code works once, for seven days: ${accounts.invite()}`;
    case "reset": return `${name}'s new password is ${await accounts.resetPassword(name)}\nAsk them to change it after they log in.`;
    case "close": accounts.setClosed(name, true); return `${name}'s account is closed. They will be logged out within a minute.`;
    case "open": accounts.setClosed(name, false); return `${name}'s account is open again.`;
    default: return USAGE;
  }
}

if (!existsSync(file)) {
  console.error(`There is no world at ${file} yet. Start the server first.`);
  process.exitCode = 1;
} else {
  const database = openDatabase(file);
  try {
    console.log(await manage(new Accounts(database)));
  } catch (error) {
    if (!(error instanceof AccountError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    database.close();
  }
}
