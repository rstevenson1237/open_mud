// Works out where everyone and everything is, from content and what has
// happened since.
import { VOID } from "./content.ts";
import type { Content, Item, Resident } from "./content.ts";
import type { Named } from "./names.ts";
import { itemKey, NOWHERE, residentKey } from "./state.ts";
import type { Character, Draft } from "./state.ts";

export type Player = Named & Character;

export class Whereabouts {
  private readonly draft: Draft;
  private readonly present: ReadonlySet<string>;
  private readonly current: () => Content;
  private readonly root: string | undefined;

  /** The content can change during a turn, so it is asked for each time. */
  constructor(current: () => Content, draft: Draft, present: ReadonlySet<string>, root?: string) {
    this.current = current;
    this.draft = draft;
    this.present = present;
    this.root = root;
  }

  player(user: string): Player | undefined {
    const id = this.draft.user(user)?.character;
    const character = id === undefined ? undefined : this.draft.character(id);
    return id !== undefined && character ? { id, ...character } : undefined;
  }

  isPresent(user: string): boolean {
    return this.present.has(user);
  }

  /** The name of a player's character, or of one of the world's own. */
  nameOf(id: string): string {
    return this.draft.character(id)?.name ?? this.current().residents.get(id)?.name ?? "Someone";
  }

  /** Where a user is. Falls back to the entrance when content has removed the place. */
  placeOf(user: string): string {
    return this.standing(this.player(user)?.at ?? this.draft.user(user)?.ghostAt ?? VOID);
  }

  /**
   * True if one user must not notice another. Blocking hides each from the
   * other, except that nobody can hide from the administrator. Muting hides
   * only words.
   */
  hides(viewer: string, other: string, isWords = false): boolean {
    if (viewer === other) return false;
    const among = (people: { user: string }[], user: string): boolean => people.some((person) => person.user === user);
    const { muted, blocked } = this.draft.safety(viewer);
    if (among(blocked, other) || (isWords && among(muted, other))) return true;
    return viewer !== this.root && among(this.draft.safety(other).blocked, viewer);
  }

  /** The users in a place who may notice what these others do there. */
  witnesses(place: string, others: string[], isWords = false): string[] {
    return this.usersAt(place).filter((user) => !others.some((other) => this.hides(user, other, isWords)));
  }

  usersAt(place: string): string[] {
    return [...this.present].filter((user) => this.placeOf(user) === place);
  }

  usersIn(region: string): string[] {
    return [...this.present].filter((user) => regionOf(this.placeOf(user)) === region);
  }

  playersAt(place: string): Player[] {
    return this.usersAt(place).flatMap((user) => this.player(user) ?? []);
  }

  residentsAt(place: string): Resident[] {
    return [...this.current().residents.values()].filter((resident) => this.whereResident(resident) === place);
  }

  /** Items in a location, or held by a character. */
  itemsAt(place: string): Item[] {
    return this.items().filter((item) => this.whereItem(item) === place);
  }

  /** Every item there is, with copies and removed items that are still held. */
  items(): Item[] {
    const retired = this.draft.withPrefix("retired/").flatMap(([, record]) => (record.kind === "retired" ? [record.item] : []));
    const originals = new Map([...this.current().items, ...retired.map((item) => [item.id, item] as const)]);
    const copies = this.draft.withPrefix("copy/").flatMap(([id, record]) => {
      const original = record.kind === "copy" ? originals.get(record.of) : undefined;
      if (!original || record.kind !== "copy") return [];
      const { quality, name = original.name, description } = record;
      const copy = { ...original, id, name: quality ? `${quality === "fine" ? "Fine" : "Rough"} ${name}` : name };
      return [description === undefined ? copy : { ...copy, description, isPlain: true as const }];
    });
    return [...originals.values(), ...copies];
  }

  /** The location of a location, exit, item or resident. Items count as where their holder is. */
  locationOf(id: string): string | undefined {
    const { locations, residents } = this.current();
    const place = id.split(".")[0]!;
    if (locations.has(place) || place === VOID) return place;
    const resident = residents.get(id);
    if (resident) return this.whereResident(resident);
    const player = this.draft.character(id);
    if (player) return player.awake ? this.standing(player.at) : undefined;
    const item = this.items().find((known) => known.id === id);
    const holder = item && this.whereItem(item);
    return holder === undefined || holder === NOWHERE ? undefined : this.locationOf(holder);
  }

  whereResident({ id, startsIn }: Resident): string {
    const moved = this.draft.get(residentKey(id));
    return moved?.kind === "resident" && this.current().locations.has(moved.at) ? moved.at : startsIn;
  }

  /** An item goes back to its first place if whatever held it no longer exists. */
  private whereItem(item: Item): string {
    const { locations, residents, regions } = this.current();
    const isCopy = item.id.includes("@");
    const first = isCopy ? (regions.get(item.region)?.entrance ?? NOWHERE) : (item.startsIn ?? NOWHERE);
    const moved = this.draft.get(itemKey(item.id));
    if (moved?.kind !== "item") return first;
    if (moved.at === NOWHERE || locations.has(moved.at)) return moved.at;
    const isHeld = this.draft.character(moved.at) !== undefined || residents.has(moved.at);
    return isHeld && !item.fixed ? moved.at : first;
  }

  private standing(at: string): string {
    const { locations, regions } = this.current();
    return locations.has(at) ? at : (regions.get(regionOf(at))?.entrance ?? VOID);
  }
}

export function regionOf(id: string): string {
  return id.split(":")[0] ?? VOID;
}

/** The content that a copy came from, or the id itself. */
export function originalOf(id: string): string {
  return id.split("@")[0]!;
}
