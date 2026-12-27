// How players protect themselves, and how the administrator keeps order.
// It works on whoever is playing, so a new character changes nothing.
import { readDuration } from "./clock.ts";
import { PlayerError } from "./command.ts";
import type { Contests } from "./contests.ts";
import { VOID } from "./content.ts";
import { plain } from "./markup.ts";
import type { Part } from "./markup.ts";
import { cleanSpeech, findNamed, fold, matchNamed } from "./names.ts";
import type { Named } from "./names.ts";
import type { Stage } from "./stage.ts";
import { challengeKey, logKey, reportKey, safetyKey, standingKey } from "./state.ts";
import type { Penalty, Person, Report } from "./state.ts";
import { regionOf } from "./whereabouts.ts";

const MAX_LISTED = 200;
const MAX_WAITING_REPORTS = 10;
const MAX_WORDS = 1000;
const LOG_LINES = 40;
const DAY_MS = 24 * 60 * 60 * 1000;
/** What was said is private, so a report forgets it this long after an answer. */
const EVIDENCE_KEPT_MS = 90 * DAY_MS;
/** How far back a report looks. */
export const EVIDENCE_MS = 30 * 60 * 1000;
export const EVIDENCE_LINES = 40;

/** Something a user saw or did that involved a player. */
export interface Heard {
  at: string;
  text: string;
}

/** The part of the current turn that these commands work with. */
export interface Site {
  stage: Stage;
  contests: Contests;
  user: string;
  root: string | undefined;
  /** Real time. The world's own clock can be moved. */
  now: string;
  /** What this user has seen lately. */
  heard: Heard[];
  isConnected(user: string): boolean;
}

export class Safety {
  private readonly at: Site;

  constructor(site: Site) {
    this.at = site;
  }

  // For players

  mute(wanted: string | undefined): void {
    if (wanted === undefined) return this.listHidden();
    const person = this.findPlayer(wanted);
    this.hide("muted", person);
    this.tell(`You will no longer read what ${person.name} says or does with emote. Type unmute ${quote(person.name)} to change that.`);
  }

  /** Each side stops noticing the other, and the blocked player cannot enter the other's regions. */
  block(wanted: string): void {
    const { stage, contests, user } = this.at;
    const person = this.findPlayer(wanted);
    const [self, other] = [stage.where.player(user), stage.where.player(person.user)];
    if (self && other) {
      if (stage.draft.engaged(self.id)?.foe === other.id) contests.concede(self);
      for (const [to, from] of [[self, other], [other, self]] as const) {
        const offer = stage.draft.get(challengeKey(to.id));
        if (offer?.kind === "challenge" && offer.from === from.id) stage.draft.remove(challengeKey(to.id));
      }
    }
    this.hide("blocked", person);
    const region = stage.draft.pack(regionOf(stage.where.placeOf(person.user)));
    if (region?.owner === user && person.user !== this.at.root && stage.where.isPresent(person.user)) stage.travel(person.user, VOID, "slips away into the void");
    const effect = person.user === this.at.root
      ? `You will no longer see or hear ${person.name}. They run this world, so they can still see you.`
      : `You and ${person.name} will no longer see or hear each other. They are not told.`;
    this.tell(`${effect} Type unblock ${quote(person.name)} to change that.`);
  }

  unhide(list: "muted" | "blocked", wanted: string): void {
    const lists = this.at.stage.draft.safety(this.at.user);
    const { id, name } = findNamed(wanted, lists[list].map(({ user, name: known }) => ({ id: user, name: known })), undefined, `You have not ${list} anyone called "${wanted}".`);
    this.saveHidden(list, lists[list].filter(({ user }) => user !== id));
    this.tell(list === "muted" ? `You will hear ${name} again.` : `You and ${name} can see and hear each other again.`);
  }

  report(wanted: string | undefined, about: string | undefined): void {
    if (wanted === undefined && about === undefined) throw new PlayerError('Say who or what, such as: report "Wren" about="what happened"');
    const person = wanted === undefined ? undefined : this.findPlayer(wanted);
    const number = this.file({ words: this.clean(about ?? ""), isAppeal: false, ...(person && { about: person }) });
    this.tell(`Thank you. This is report ${number}, and only the administrator can read it. It includes what you and other players said and did in front of you in the last half hour. You will hear when it has been looked at.`);
    if (person) this.tellParts([{ text: "Until then, you can " }, { text: `block ${person.name}`, command: `block ${quote(person.name)}` }, { text: `. ${person.name} is not told about either.` }]);
    this.tell("If somebody is in danger, contact your local emergency services. This game cannot do that for you.");
  }

  /** Asks the administrator to think again. Somebody who is suspended can still do this. */
  appeal(words: string): void {
    const { draft } = this.at.stage;
    if (draft.reports().some(([, { isAppeal, by, closed }]) => isAppeal && by.user === this.at.user && !closed)) throw new PlayerError("Your last appeal is still waiting for an answer.");
    this.file({ words: this.clean(words), isAppeal: true });
    this.tell("Your appeal has been sent. You will read the answer here.");
  }

  /** Throws if the user has lost the right to put their own words in front of others. */
  mustBeHeard(): void {
    const penalty = this.at.stage.draft.penalty("silenced", this.at.user, this.at.now);
    if (penalty) throw new PlayerError(`You cannot speak${describeEnd(penalty)}. The reason: ${penalty.why} If you think this is a mistake, type appeal and say why.`);
  }

  /** What somebody who is suspended reads, or undefined for everyone else. */
  suspension(): string | undefined {
    const penalty = this.at.stage.draft.penalty("suspended", this.at.user, this.at.now);
    return penalty && `You cannot play${describeEnd(penalty)}. The reason: ${penalty.why} If you think this is a mistake, type appeal and say why.`;
  }

  /** Whatever was sent while they were away, and what waits for the administrator. */
  greet(): void {
    const { stage, user } = this.at;
    const standing = stage.draft.standing(user);
    if (standing.letters.length) {
      for (const letter of standing.letters) this.tell(letter);
      stage.draft.set(standingKey(user), { ...standing, letters: [] });
    }
    if (user !== this.at.root) return;
    this.forgetOldEvidence();
    const waiting = stage.draft.reports().filter(([, { closed }]) => !closed).length;
    if (waiting) this.tellParts([{ text: `${waiting === 1 ? "One report is" : `${waiting} reports are`} waiting. Type ` }, { text: "reports", command: "reports" }, { text: "." }]);
  }

  // For the administrator

  reports(wanted: string | undefined): void {
    if (wanted !== undefined) return this.showReport(...this.findReport(wanted));
    const waiting = this.at.stage.draft.reports().filter(([, { closed }]) => !closed);
    if (!waiting.length) return this.tell("No reports are waiting.");
    for (const [number, report] of waiting) {
      this.tellParts([{ text: `${number}`, command: `reports ${number}` }, { text: ` – ${this.titleOf(report)}, ${shortTime(report.at)}.` }]);
    }
  }

  /** Closes a report. Whoever made it hears that much, and the note if there is one. */
  resolve(wanted: string, note: string | undefined): void {
    const [number, report] = this.findReport(wanted);
    if (report.closed) throw new PlayerError(`Report ${number} is already closed.`);
    const words = note === undefined ? "" : ` ${this.clean(note)}`;
    this.at.stage.draft.set(reportKey(number), { ...report, closed: this.at.now });
    this.send(report.by.user, `The administrator has looked at ${report.isAppeal ? "your appeal" : `your report ${number}. Thank you for making it`}.${words}`);
    this.log(`closed ${report.isAppeal ? "appeal" : "report"} ${number}.${words}`);
    this.tell(`Closed ${number}.`);
  }

  warn(wanted: string, why: string): void {
    const person = this.findPlayer(wanted);
    const reason = this.reason(why);
    this.send(person.user, `The administrator has sent you a warning: ${reason}`);
    this.log(`warned ${person.name}: ${reason}`);
    this.tell(`Warned ${person.name}.`);
  }

  punish(kind: "silenced" | "suspended", wanted: string, length: string | undefined, why: string): void {
    const { stage, contests, now } = this.at;
    const person = this.findPlayer(wanted);
    if (person.user === this.at.root) throw new PlayerError("The administrator cannot be shut out.");
    const time = length === undefined ? undefined : readDuration(length);
    if (length !== undefined && !time) throw new PlayerError('Say how long, such as "2h" or "3d". Leave it out to mean until you change it.');
    const penalty: Penalty = { why: this.reason(why), ...(time && { until: new Date(Date.parse(now) + time).toISOString() }) };
    const player = stage.where.player(person.user);
    if (kind === "suspended" && player && stage.where.isPresent(person.user)) {
      contests.concede(player);
      stage.tell(stage.where.witnesses(stage.where.placeOf(person.user), [person.user]).filter((user) => user !== person.user), "action", plain(`${player.name} fades from view.`));
    }
    stage.draft.set(standingKey(person.user), { ...stage.draft.standing(person.user), [kind]: penalty });
    // A suspension is read on arrival anyway.
    const news = kind === "suspended" ? `You cannot play${describeEnd(penalty)}.` : `You can no longer speak${describeEnd(penalty)}.`;
    this.send(person.user, `${news} The reason: ${penalty.why} If you think this is a mistake, type appeal and say why.`, kind === "silenced");
    this.log(`${kind} ${person.name}${describeEnd(penalty)}: ${penalty.why}`);
    this.tell(`${person.name} is ${kind}${describeEnd(penalty)}.`);
  }

  reinstate(wanted: string): void {
    const { draft } = this.at.stage;
    const person = this.findPlayer(wanted);
    const { silenced, suspended, ...rest } = draft.standing(person.user);
    if (!silenced && !suspended) throw new PlayerError(`${person.name} is not silenced or suspended.`);
    draft.set(standingKey(person.user), rest);
    this.send(person.user, "The administrator has lifted the limits on your account. Type look to see where you are.");
    this.log(`lifted the limits on ${person.name}.`);
    this.tell(`${person.name} can play and speak again.`);
  }

  showLog(): void {
    const lines = this.at.stage.draft.log().slice(-LOG_LINES).map(({ at, text }) => `${shortTime(at)}  ${text}`);
    if (lines.length) this.at.stage.tell([this.at.user], "code", plain(lines.join("\n")));
    else this.tell("The administrator has not had to do anything yet.");
  }

  private showReport(number: number, report: Report): void {
    const { stage } = this.at;
    const { about, by, words, seen, place, closed } = report;
    const lines = [`${number}: ${this.titleOf(report)}`, `Made ${shortTime(report.at)} in ${stage.content().locations.get(place)?.name ?? "the void"} (${place}).${closed ? ` Closed ${shortTime(closed)}.` : ""}`];
    lines.push("", words || "They gave no reason.");
    for (const person of [about, by].filter((one) => one !== undefined)) lines.push("", ...this.describePerson(person));
    if (seen.length) lines.push("", `What ${by.name} saw, in UTC:`, ...seen);
    stage.tell([this.at.user], "code", plain(lines.join("\n")));
    this.log(`read ${report.isAppeal ? "appeal" : "report"} ${number}.`);
    if (closed) return;
    const name = quote((report.isAppeal ? by : about)?.name ?? "");
    const actions = report.isAppeal ? [`reinstate ${name}`] : about ? [`warn ${name} about="`, `silence ${name} "1d" about="`, `suspend ${name} "3d" about="`] : [];
    this.tellParts([{ text: "You can " }, ...[...actions, `resolve ${number} note="`].flatMap((command, index) => [{ text: index ? ", " : "" }, { text: command.split(" ")[0]!, command }]), { text: "." }]);
  }

  /** Everything the game knows that helps to judge a report about them. */
  private describePerson({ user, name }: Person): string[] {
    const { stage, now } = this.at;
    const others = stage.draft.characters().filter(([, character]) => character.user === user && character.awake && character.name !== name).map(([, character]) => character.name);
    const reports = stage.draft.reports().filter(([, { about, isAppeal }]) => !isAppeal && about?.user === user);
    const limits = (["silenced", "suspended"] as const).flatMap((kind) => {
      const penalty = stage.draft.penalty(kind, user, now);
      return penalty ? [`${kind}${describeEnd(penalty)}`] : [];
    });
    return [`${name}${others.length ? `, who also plays ${others.join(", ")}` : ""}: ${["not reported", "reported once"][reports.length] ?? `reported ${reports.length} times`}${limits.length ? `, ${limits.join(", ")}` : ""}.`];
  }

  private titleOf({ isAppeal, about, by }: Report): string {
    return isAppeal ? `appeal from ${by.name}` : `${about ? `about ${about.name}, ` : ""}from ${by.name}`;
  }

  private findReport(wanted: string): [number: number, report: Report] {
    const found = this.at.stage.draft.reports().find(([number]) => String(number) === wanted);
    if (!found) throw new PlayerError(`There is no report ${wanted}. Type reports for a list.`);
    return found;
  }

  private file(report: Pick<Report, "words" | "isAppeal" | "about">): number {
    const { stage, user, now, heard, root } = this.at;
    const all = stage.draft.reports();
    if (all.filter(([, { by, closed }]) => by.user === user && !closed).length >= MAX_WAITING_REPORTS) throw new PlayerError(`You have ${MAX_WAITING_REPORTS} reports waiting. Give the administrator time to read them.`);
    const number = Math.max(0, ...all.map(([known]) => known)) + 1;
    const oldest = Date.parse(now) - EVIDENCE_MS;
    const seen = heard.filter(({ at }) => Date.parse(at) >= oldest).map(({ at, text }) => `${at.slice(11, 19)}  ${text}`);
    const by = { user, name: this.nameOf(user) };
    stage.draft.set(reportKey(number), { kind: "report", ...report, by, place: stage.where.placeOf(user), seen, at: now });
    if (root !== undefined && root !== user && this.at.isConnected(root)) {
      stage.tell([root], "notice", [{ text: report.isAppeal ? `${by.name} has made an appeal: ` : `${by.name} has made a report: ` }, { text: `reports ${number}`, command: `reports ${number}` }]);
    }
    return number;
  }

  private forgetOldEvidence(): void {
    const { stage, now } = this.at;
    for (const [number, report] of stage.draft.reports()) {
      const isOld = report.closed !== undefined && Date.parse(now) - Date.parse(report.closed) > EVIDENCE_KEPT_MS;
      if (isOld && (report.seen.length || report.words)) stage.draft.set(reportKey(number), { ...report, seen: [], words: "" });
    }
  }

  // Shared

  private listHidden(): void {
    const { muted, blocked } = this.at.stage.draft.safety(this.at.user);
    for (const [label, people, undo] of [["Muted", muted, "unmute"], ["Blocked", blocked, "unblock"]] as const) {
      const links = people.flatMap(({ name }, index) => [{ text: index ? ", " : "" }, { text: name, command: `${undo} ${quote(name)}` }]);
      this.tellParts([{ text: `${label}: ` }, ...(links.length ? links : [{ text: "nobody" }]), { text: "." }]);
    }
  }

  private hide(list: "muted" | "blocked", person: Person): void {
    const people = this.at.stage.draft.safety(this.at.user)[list];
    if (people.some(({ user }) => user === person.user)) throw new PlayerError(`You have already ${list} ${person.name}.`);
    if (people.length >= MAX_LISTED) throw new PlayerError(`You can have up to ${MAX_LISTED} people ${list}.`);
    this.saveHidden(list, [...people, person]);
  }

  private saveHidden(list: "muted" | "blocked", people: Person[]): void {
    const { draft } = this.at.stage;
    draft.set(safetyKey(this.at.user), { ...draft.safety(this.at.user), [list]: people });
  }

  /** Any part of the name of somebody here will do. Anyone else needs their full name, wherever they are. */
  private findPlayer(wanted: string): Person {
    const { stage, user } = this.at;
    const everyone = stage.draft.characters().filter(([, character]) => character.awake && character.user !== user)
      .map(([id, { name, user: owner }]) => ({ id, name, user: owner }));
    const here = stage.where.playersAt(stage.where.placeOf(user)).filter((player) => player.user !== user && !stage.where.hides(user, player.user));
    const exact = everyone.find(({ name }) => fold(name) === fold(wanted));
    const found: Named & { user: string } = exact ?? (matchNamed(wanted, here).length ? findNamed(wanted, here) : findNamed(wanted, everyone.filter(({ id }) => id.endsWith(`:${fold(wanted)}`)), undefined, `There is no other player called "${wanted}". Type who for a list.`));
    return { user: found.user, name: found.name };
  }

  private nameOf(user: string): string {
    return this.at.stage.where.player(user)?.name ?? "A ghost";
  }

  /** Tells somebody now, or when they next arrive if it is worth keeping. */
  private send(user: string, text: string, isKept = true): void {
    const { stage } = this.at;
    if (this.at.isConnected(user)) stage.tell([user], "notice", plain(text));
    else if (isKept) stage.draft.set(standingKey(user), { ...stage.draft.standing(user), letters: [...stage.draft.standing(user).letters, text] });
  }

  private reason(typed: string): string {
    const words = this.clean(typed);
    if (!words) throw new PlayerError("Give a reason. The player will read it.");
    return /[.!?]$/.test(words) ? words : `${words}.`;
  }

  private clean(typed: string): string {
    const words = cleanSpeech(typed);
    if (words.length > MAX_WORDS) throw new PlayerError(`Keep that under ${MAX_WORDS} characters.`);
    return words;
  }

  private log(text: string): void {
    const { draft } = this.at.stage;
    draft.set(logKey(draft.log().length + 1), { kind: "log", at: this.at.now, by: this.at.user, text });
  }

  private tell(text: string): void {
    this.tellParts(plain(text));
  }

  private tellParts(parts: Part[]): void {
    this.at.stage.tell([this.at.user], "notice", parts);
  }
}

const quote = (name: string): string => JSON.stringify(name);
const shortTime = (at: string): string => `${at.slice(0, 16).replace("T", " ")} UTC`;
const describeEnd = ({ until }: Penalty): string => (until === undefined ? " until the administrator decides otherwise" : ` until ${shortTime(until)}`);
