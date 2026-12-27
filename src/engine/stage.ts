// What the parts of a turn share: the world as it is, and ways to change it
// and to tell people. Each part does one thing with them.
import type { Content } from "./content.ts";
import type { Message, MessageKind } from "./engine.ts";
import type { Event, Trigger } from "./script.ts";
import type { Sheets } from "./sheets.ts";
import type { Draft } from "./state.ts";
import type { Player, Whereabouts } from "./whereabouts.ts";
import type { Domain } from "./rules.ts";

export interface Happening {
  event: Event;
  /** The things whose triggers may react, in order. */
  owners: string[];
  actor?: Player;
  /** Reactions stop if the actor is moved away from here. */
  place?: string;
  words?: string;
  item?: string;
  on?: string;
  exit?: string;
  signal?: string;
  domain?: Domain;
}

/** Something that a player's saved routines may answer. */
export interface Notice {
  event: "enter" | "leave" | "hear" | "give" | "conflict" | "harm";
  /** The character that did it: a player's, or one of the world's own. */
  by: string;
  place: string;
  /** The only one it concerns. Everyone else in the place notices it when missing. */
  to?: string;
  words?: string;
}

export interface Stage {
  content(): Content;
  draft: Draft;
  where: Whereabouts;
  sheets: Sheets;
  /** World time. */
  now: number;
  /** From 0 up to 1. */
  random(): number;
  /** `by` is the user whose doing this is, if it was anyone's. */
  tell(users: string[], kind: MessageKind, parts: Message["parts"], by?: string): void;
  /** Remembers this moment. Calling the result undoes everything since. */
  mark(): () => void;
  travel(user: string, to: string, departure?: string): void;
  /** Adds a line to what `trace` shows. */
  note(region: string, text: string): void;
  tellAuthors(region: string, text: string): void;
  /** True while a saved routine is acting, which no other routine may answer. */
  isAutomatic(): boolean;
  automatically(act: () => void): void;
  notice(notice: Notice): void;
  /** Runs the triggers for something a player did themselves. */
  react(timing: Trigger["timing"], happening: Happening): { ran: number; stopped: boolean };
  /** Sets one of the world's own characters against a player. */
  contest(resident: string, player: Player, domain: Domain): void;
}
