// Who may use the server. An account is a person, and never appears in the
// game, where only characters are seen.
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { inTransaction } from "./database.ts";
import { Allowance } from "./limits.ts";
import { hashPassword, isPassword } from "./passwords.ts";

/** The administrator's id. There is one, and the engine knows them by it. */
export const ADMIN = "root";
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
export const SESSION_MS = 30 * DAY_MS;
const INVITATION_MS = 7 * DAY_MS;
/** NIST's least length for a password that nothing else backs up. */
const LEAST_PASSWORD = 15;
const MOST_PASSWORD = 200;
/** What a password must not rely on, as well as the account's own name. */
const OBVIOUS = ["password", "openmud", "qwertyuiop", "asdfghjkl", "letmein", "iloveyou"];
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{1,28}[\p{L}\p{N}]$/u;
/** No letters or digits that look alike. */
const CODE_LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LENGTH = 16;

export interface Account {
  id: string;
  name: string;
  isAdmin: boolean;
}

interface AccountRow {
  id: string;
  name: string;
  password: string;
  is_closed: number;
}

/** Something the person can put right. Its message is shown to them. */
export class AccountError extends Error {}

export class Accounts {
  private readonly database: DatabaseSync;
  private readonly now: () => number;
  /** A guess counts against its source, its target, and the two together. */
  private readonly guessesFromPlace: Allowance;
  private readonly guessesAtName: Allowance;
  private readonly guessesAtBoth: Allowance;
  /** Checked when no account has a name, so an answer takes as long either way. */
  private readonly decoy = hashPassword(randomBytes(16).toString("hex"));

  constructor(database: DatabaseSync, now: () => number = Date.now) {
    this.database = database;
    this.now = now;
    this.guessesFromPlace = new Allowance(30, MINUTE_MS, now);
    this.guessesAtName = new Allowance(50, 15 * MINUTE_MS, now);
    this.guessesAtBoth = new Allowance(6, 2 * MINUTE_MS, now);
  }

  /** Makes an account and logs in. Returns the session's token. */
  async register(name: string, password: string, code: string, place: string): Promise<string> {
    this.countGuess(this.guessesFromPlace, place);
    const isForAdmin = this.invitation(code);
    if (!NAME.test(name)) throw new AccountError("Use 3 to 30 letters, digits, spaces, dots, hyphens or underscores for your account name.");
    checkPassword(password, name);
    this.checkFree(name);
    const hash = await hashPassword(password);
    const id = isForAdmin ? ADMIN : `user-${randomBytes(9).toString("base64url")}`;
    inTransaction(this.database, () => {
      // Somebody may have used the code or the name in the meantime.
      this.invitation(code);
      this.checkFree(name);
      this.database.prepare("DELETE FROM invitations WHERE code_hash = ?").run(digest(tidyCode(code)));
      if (isForAdmin) this.database.exec("DELETE FROM invitations WHERE is_for_admin = 1");
      this.database.prepare("INSERT INTO accounts (id, name, folded_name, password, created_at) VALUES (?, ?, ?, ?, ?)").run(id, name, fold(name), hash, this.now());
    });
    return this.startSession(id);
  }

  async logIn(name: string, password: string, place: string): Promise<string> {
    const folded = fold(name);
    const both = `${place} ${folded}`;
    this.countGuess(this.guessesAtBoth, both);
    this.countGuess(this.guessesFromPlace, place);
    this.countGuess(this.guessesAtName, folded);
    const account = this.byName(name);
    const isRight = await isPassword(password.slice(0, MOST_PASSWORD), account?.password ?? await this.decoy);
    if (!account || !isRight) throw new AccountError("That name and password do not match an account.");
    if (account.is_closed) throw new AccountError("This account is closed. Ask the administrator about it.");
    this.guessesAtBoth.forget(both);
    this.guessesAtName.forget(folded);
    return this.startSession(account.id);
  }

  logOut(token: string): void {
    this.database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(digest(token));
  }

  /** Logs the person out everywhere, and in again here. */
  async changePassword(id: string, current: string, next: string): Promise<string> {
    this.countGuess(this.guessesAtBoth, id);
    const { name, password } = this.byId(id);
    if (!await isPassword(current.slice(0, MOST_PASSWORD), password)) throw new AccountError("Your current password is not right.");
    checkPassword(next, name);
    await this.setPassword(id, next);
    this.guessesAtBoth.forget(id);
    return this.startSession(id);
  }

  /** The account that a token belongs to, if its session is still good. */
  withToken(token: string): Account | undefined {
    const row = this.database.prepare(`
      SELECT accounts.id, name FROM sessions JOIN accounts ON accounts.id = account
      WHERE token_hash = ? AND expires_at > ? AND NOT is_closed
    `).get(digest(token), this.now()) as { id: string; name: string } | undefined;
    return row && { ...row, isAdmin: row.id === ADMIN };
  }

  /** Makes a code that lets one person create an account. */
  invite(isForAdmin = false): string {
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
    this.database.prepare("INSERT INTO invitations VALUES (?, ?, ?)").run(digest(code), Number(isForAdmin), this.now() + INVITATION_MS);
    return code.match(/.{4}/g)!.join("-");
  }

  hasAdmin(): boolean {
    return this.database.prepare("SELECT 1 FROM accounts WHERE id = ?").get(ADMIN) !== undefined;
  }

  /** Reports name characters, so this shows whose they are. */
  list(): { name: string; isAdmin: boolean; isClosed: boolean; characters: string[] }[] {
    const rows = this.database.prepare("SELECT id, name, is_closed FROM accounts ORDER BY folded_name").all() as unknown as AccountRow[];
    const names = this.database.prepare("SELECT DISTINCT value ->> 'name' AS name FROM records WHERE key LIKE 'character/%' AND value ->> 'user' = ? ORDER BY name");
    return rows.map(({ id, name, is_closed }) => ({
      name, isAdmin: id === ADMIN, isClosed: Boolean(is_closed), characters: (names.all(id) as { name: string }[]).map(({ name: known }) => known),
    }));
  }

  /** Gives an account a new password to pass on to its owner. */
  async resetPassword(name: string): Promise<string> {
    const password = Array.from({ length: 5 }, () => Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("")).join("-");
    await this.setPassword(this.mustFind(name).id, password);
    return password;
  }

  setClosed(name: string, isClosed: boolean): void {
    const { id } = this.mustFind(name);
    if (id === ADMIN && isClosed) throw new AccountError("The administrator's account cannot be closed.");
    this.database.prepare("UPDATE accounts SET is_closed = ? WHERE id = ?").run(Number(isClosed), id);
    if (isClosed) this.endSessions(id);
  }

  /** Clears away what has run out. */
  tidy(): void {
    this.database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(this.now());
    this.database.prepare("DELETE FROM invitations WHERE expires_at <= ?").run(this.now());
    for (const allowance of [this.guessesFromPlace, this.guessesAtName, this.guessesAtBoth]) allowance.tidy();
  }

  private startSession(id: string): string {
    const token = randomBytes(32).toString("base64url");
    this.database.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(digest(token), id, this.now() + SESSION_MS);
    return token;
  }

  private endSessions(id: string): void {
    this.database.prepare("DELETE FROM sessions WHERE account = ?").run(id);
  }

  private async setPassword(id: string, password: string): Promise<void> {
    const hash = await hashPassword(password);
    inTransaction(this.database, () => {
      this.database.prepare("UPDATE accounts SET password = ? WHERE id = ?").run(hash, id);
      this.endSessions(id);
    });
  }

  /** Says whether a code makes an administrator, or refuses it. */
  private invitation(code: string): boolean {
    const row = this.database.prepare("SELECT is_for_admin FROM invitations WHERE code_hash = ? AND expires_at > ?").get(digest(tidyCode(code)), this.now()) as { is_for_admin: number } | undefined;
    if (!row) throw new AccountError("That invitation code is not right, or has been used or run out.");
    return Boolean(row.is_for_admin);
  }

  private checkFree(name: string): void {
    if (this.byName(name)) throw new AccountError("That account name is taken.");
  }

  private byName(name: string): AccountRow | undefined {
    return this.database.prepare("SELECT * FROM accounts WHERE folded_name = ?").get(fold(name)) as AccountRow | undefined;
  }

  private byId(id: string): AccountRow {
    return this.database.prepare("SELECT * FROM accounts WHERE id = ?").get(id) as unknown as AccountRow;
  }

  private mustFind(name: string): AccountRow {
    const account = this.byName(name);
    if (!account) throw new AccountError(`There is no account called "${name}".`);
    return account;
  }

  private countGuess(allowance: Allowance, key: string): void {
    if (!allowance.spend(key)) throw new AccountError("There have been too many tries. Wait a few minutes, then try again.");
  }
}

function checkPassword(password: string, name: string): void {
  const length = [...password].length;
  if (length < LEAST_PASSWORD) throw new AccountError(`Use at least ${LEAST_PASSWORD} characters for your password. Four or five unrelated words work well.`);
  if (length > MOST_PASSWORD) throw new AccountError(`Keep your password under ${MOST_PASSWORD} characters.`);
  const squash = (text: string): string => fold(text).replace(/[^\p{L}\p{N}]/gu, "");
  const surprising = [squash(name), ...OBVIOUS].reduce((left, obvious) => left.replaceAll(obvious, ""), squash(password)).replace(/\d+$/, "");
  if (surprising.length < 8 || new Set(surprising).size < 5) throw new AccountError("That password is easy to guess. Four or five unrelated words work well.");
}

const fold = (text: string): string => text.normalize("NFKC").toLowerCase();
const tidyCode = (code: string): string => code.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Tokens and codes are long and random, so a fast hash is enough. */
const digest = (secret: string): string => createHash("sha256").update(secret).digest("hex");
