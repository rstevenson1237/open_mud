// Turns Markdown packs into checked definitions.
import { findKdlBlocks } from "./markdown.ts";
import { Fields } from "./fields.ts";
import { readKdl } from "./kdl.ts";
import type { KdlNode } from "./kdl.ts";
import { readMarkup } from "./markup.ts";
import { AVERAGE_STAT, averageStats, domainOf, DOMAINS, FAMILIES, isStat, STATS } from "./rules.ts";
import type { Domain, Stat, Stats } from "./rules.ts";
import { readDuration } from "./clock.ts";
import { readDifficulty, readDiscovery, readScene, readTriggers } from "./script.ts";
import type { Discovery, OwnerKind, Referent, Scene, Setting, Trigger } from "./script.ts";

export const PACK_FORMAT = 1;
export const VOID = "void";
/** Triggers in one region that may run by themselves. */
const MAX_TIMERS = 50;
const USUAL_BEAT_MS = 6000;
const LEAST_BEAT_MS = 2000;
const MOST_BEAT_MS = 60_000;

export interface PackFile {
  /** The pack's id, followed by .md */
  name: string;
  text: string;
}

export interface Problem {
  severity: "error" | "warning";
  file: string;
  line: number;
  message: string;
}

export interface Art {
  text: string;
  /** Read out in place of the art. */
  alt: string;
}

/** What a region does with the people and things that arrive from others. */
export interface Arrival {
  /** The most that any stat or skill from elsewhere can count for. */
  statsMax?: number;
  /** 0 when skills from elsewhere count for nothing. */
  skillsMax?: number;
  /** The first rule that fits an item decides. An item that none fits comes as it is. */
  rules: { tag?: string; /** The local item that stands in for it. Without one, it is refused. */ to?: string }[];
}

export interface Region {
  id: string;
  name: string;
  description: string;
  genre: string;
  /** Unlisted regions can be entered by id. Private ones admit only their owner. */
  visibility: "public" | "unlisted" | "private";
  art?: Art;
  /** Where visitors arrive. The void has none. */
  entrance?: string;
  /** Milliseconds between beats, when contests and queued actions resolve together. */
  beat: number;
  /** Where players wake after losing a fight. The entrance, if missing. */
  setback?: string;
  arrival?: Arrival;
}

export interface Exit {
  name: string;
  to: string;
  hidden: boolean;
}

export interface Location {
  id: string;
  region: string;
  name: string;
  description: string;
  art?: Art;
  exits: Exit[];
  discoveries: Discovery[];
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  stat: Stat;
  family: string;
  /** How using it against somebody reads, such as "cuts at". Without it, the skill has no use in contests. */
  attack?: string;
}

export interface Need {
  tag?: string;
  item?: string;
  count: number;
}

export interface Recipe {
  id: string;
  region: string;
  name: string;
  skill: string;
  difficulty: number;
  needs: Need[];
  /** Something that must be nearby, such as a forge. */
  station?: Need;
  makes: string;
  /** The maker may choose the name and description. */
  isOpen: boolean;
}

export interface Item {
  id: string;
  region: string;
  name: string;
  aliases: string[];
  tags: string[];
  description: string;
  /** Part of the scenery, so it cannot be taken. */
  fixed: boolean;
  /** Its first location. Without one, it appears only when a trigger creates it. */
  startsIn?: string;
  /** Described by the player who made it, so the description is never markup. */
  isPlain?: true;
}

/** A character that belongs to the world and not to a player. */
export interface Resident {
  id: string;
  region: string;
  name: string;
  aliases: string[];
  tags: string[];
  description: string;
  startsIn: string;
  stats: Stats;
  /** By the skill's name in this region. */
  skills: Record<string, number>;
  /** The kinds of contest they will take part in. */
  contests: Domain[];
}

export interface Style {
  id: string;
  color?: string;
  font?: string;
  spacing?: string;
  effect?: string;
}

export interface Content {
  regions: Map<string, Region>;
  locations: Map<string, Location>;
  items: Map<string, Item>;
  residents: Map<string, Resident>;
  scenes: Map<string, Scene>;
  skills: Map<string, Skill>;
  recipes: Map<string, Recipe>;
  /** The libraries that each pack uses. */
  uses: Map<string, string[]>;
  /** By the id of the thing that has them. An exit's id is its location's, a dot and its name. */
  triggers: Map<string, Trigger[]>;
  styles: Map<string, Style>;
}

/** The choices the site can draw. Each theme decides the exact shade. */
export const STYLE_CHOICES = {
  color: ["red", "orange", "gold", "green", "teal", "blue", "violet", "rose", "slate"],
  font: ["carved", "printed", "handwritten", "typed"],
  spacing: ["wide"],
  effect: ["glow", "fade"],
} as const;

export function loadContent(files: PackFile[]): { content: Content; problems: Problem[] } {
  const loader = new Loader();
  for (const file of files) loader.readFile(file);
  loader.checkReferences();
  return { content: loader.content, problems: loader.problems };
}

class Loader {
  readonly content: Content = {
    regions: new Map(),
    locations: new Map(),
    items: new Map(),
    residents: new Map(),
    scenes: new Map(),
    skills: new Map(),
    recipes: new Map(),
    uses: new Map(),
    triggers: new Map(),
    styles: new Map(),
  };
  readonly problems: Problem[] = [];
  /** Checks that must wait until every file has been read. */
  private readonly later: (() => void)[] = [];
  /** Ids are unique in a region across every kind of thing. */
  private readonly usedIds = new Set<string>();
  /** Items that some trigger creates. */
  private readonly createdItems = new Set<string>();

  readFile(file: PackFile): void {
    const nodes: KdlNode[] = [];
    let isReadable = true;
    for (const block of findKdlBlocks(file.text)) {
      const result = readKdl(block.text);
      if ("problems" in result) {
        isReadable = false;
        for (const problem of result.problems) {
          this.report(file.name, problem.line + block.firstLine - 1, problem.message);
        }
      } else {
        nodes.push(...result.nodes.map((node) => shiftLines(node, block.firstLine - 1)));
      }
    }

    if (!isReadable) return;

    const [first, ...rest] = nodes;
    if (first?.name !== "pack") {
      this.report(file.name, first?.line ?? 1, "The first KDL block must start with a pack, such as: pack emberfall version=\"0.1.0\" format=1");
      return;
    }
    const pack = this.readPack(first, file.name);
    if (!pack) return;
    for (const node of rest) this.readDefinition(node, pack, file.name);
    const isLibrary = first.props.get("library") === true;
    if (isLibrary && this.content.regions.has(pack)) this.report(file.name, first.line, "A library cannot have a region.");
    if (!isLibrary && !this.content.regions.has(pack)) this.report(file.name, first.line, `Add this pack's region, as: region ${pack} { }`);
  }

  checkReferences(): void {
    for (const check of this.later) check();
  }

  private readPack(node: KdlNode, file: string): string | undefined {
    const fields = new Fields(node, file, this.problems);
    const id = fields.slug();
    fields.property("version", "string");
    fields.optionalProperty("library", "boolean");
    const libraries = fields.words("uses");
    const format = fields.property("format", "number");
    fields.finish();
    if (format !== PACK_FORMAT) {
      this.report(file, node.line, `This version of Open Mud reads pack format ${PACK_FORMAT}. Set format=${PACK_FORMAT}.`);
      return undefined;
    }
    if (!id) return undefined;
    if (file !== `${id}.md`) {
      this.report(file, node.line, `This file holds the pack "${file.replace(/\.md$/, "")}", so its id cannot be "${id}".`);
      return undefined;
    }
    this.content.uses.set(id, libraries);
    this.later.push(() => {
      for (const library of libraries) if (!this.content.uses.has(library) || this.content.regions.has(library)) fields.error(`There is no library called "${library}".`);
    });
    return id;
  }

  private readDefinition(node: KdlNode, pack: string, file: string): void {
    const fields = new Fields(node, file, this.problems);
    switch (node.name) {
      case "region": return this.readRegion(fields, pack);
      case "location": return this.readLocation(fields, pack);
      case "item": return this.readItem(fields, pack);
      case "character": return this.readResident(fields, pack);
      case "scene": return this.readScene(fields, node, pack);
      case "skill": return this.readSkill(fields, pack);
      case "recipe": return this.readRecipe(fields, pack);
      case "style": return this.readStyle(fields, pack);
      default:
        fields.error(`"${node.name}" is not a kind of content. Use region, location, item, character, scene, skill, recipe or style.`);
    }
  }

  private readRegion(fields: Fields, pack: string): void {
    const id = fields.slug();
    if (id && id !== pack) fields.error(`A pack's region must share its id. Name this region "${pack}".`);
    const name = fields.text("name");
    const description = this.description(fields, pack);
    const genre = fields.optionalText("genre") ?? "";
    const visibility = fields.choice("visibility", ["public", "unlisted", "private"]) ?? "unlisted";
    const entrance = fields.optionalText("entrance");
    const setback = fields.optionalText("setback");
    const tick = fields.optionalText("tick");
    const beat = tick === undefined ? USUAL_BEAT_MS : (readDuration(tick) ?? 0);
    if (beat < LEAST_BEAT_MS || beat > MOST_BEAT_MS) fields.error('tick must be from 2 to 60 seconds, such as: tick "6s"');
    const art = fields.art();
    const arrival = this.readArrival(fields, pack);
    this.readTriggers(fields, pack, "region", pack);
    fields.finish();
    if (id !== pack) return;
    if (this.content.regions.has(id)) return fields.error(`The region "${id}" is defined twice.`);

    const region: Region = { id, name, description, genre, visibility, beat: Math.min(MOST_BEAT_MS, Math.max(LEAST_BEAT_MS, beat)) };
    if (setback) region.setback = this.placeIn(setback, fields, id);
    if (art) region.art = art;
    if (arrival) region.arrival = arrival;
    if (id === VOID) {
      if (entrance) fields.error("The void has no locations, so it cannot have an entrance.");
    } else if (!entrance) {
      fields.error("Add an entrance, such as: entrance market-square");
    } else {
      region.entrance = qualify(entrance, id);
      this.later.push(() => {
        if (this.content.locations.get(region.entrance!)?.region !== id) {
          fields.error(`The entrance "${entrance}" is not a location in this region.`);
        }
      });
    }
    this.content.regions.set(id, region);
  }

  private readArrival(parent: Fields, region: string): Arrival | undefined {
    const [node] = parent.all("arrival");
    if (!node) return undefined;
    const fields = parent.nested(node);
    const readMost = (name: string): number | undefined => {
      const [limit] = fields.all(name);
      if (!limit) return undefined;
      const inner = fields.nested(limit);
      const most = limit.args[0] === "ignore" ? 0 : inner.property("max", "number");
      inner.finish();
      if (most !== undefined && (most < 0 || most > 100)) inner.error("max= is from 0 to 100.");
      return most;
    };
    const statsMax = readMost("stats");
    const skillsMax = readMost("skills");
    fields.all("convert");
    fields.all("refuse");
    const rules = node.children.filter(({ name }) => name === "convert" || name === "refuse").map((child) => {
      const inner = fields.nested(child);
      const tag = inner.optionalProperty("tag", "string");
      const target = child.name === "convert" ? inner.property("to", "string") : undefined;
      inner.finish();
      const to = target === undefined ? undefined : qualify(target, region);
      if (to !== undefined) {
        this.refer(region, to, "new item", inner);
        this.later.push(() => { if (this.content.items.get(to)?.fixed) inner.error(`"${target}" is fixed, so nobody could carry it.`); });
      }
      return { ...(tag !== undefined && { tag }), ...(to !== undefined && { to }) };
    });
    fields.finish();
    return { rules, ...(statsMax !== undefined && { statsMax }), ...(skillsMax !== undefined && { skillsMax }) };
  }

  private readLocation(fields: Fields, region: string): void {
    const id = this.newId(fields, region);
    if (region === VOID) fields.error("The void has no locations. Move this to another region.");
    const name = fields.text("name");
    const description = this.description(fields, region);
    const art = fields.art();
    const exits = fields.all("exit").map((exit) => this.readExit(exit, fields, region, id));
    const discoveries = fields.all("discovery").flatMap((node) =>
      readDiscovery(fields.nested(node), node, { region, owner: id ?? "", ownerKind: "location", refer: (...reference) => this.refer(region, ...reference) }) ?? []);
    const keys = discoveries.map(({ key }) => key);
    if (new Set(keys).size < keys.length) fields.error("This location has two discoveries with the same id.");
    this.readTriggers(fields, id, "location", region);
    fields.finish();
    const names = exits.flatMap((exit) => exit?.name ?? []);
    const repeated = names.find((exit, index) => names.indexOf(exit) !== index);
    if (repeated) fields.error(`This location has two exits named "${repeated}".`);
    if (!id) return;
    const location: Location = { id, region, name, description, exits: exits.filter((exit) => exit !== undefined), discoveries };
    if (art) location.art = art;
    this.content.locations.set(id, location);
  }

  private readExit(node: KdlNode, parent: Fields, region: string, location: string | undefined): Exit | undefined {
    const fields = parent.nested(node);
    const name = fields.slug();
    const target = fields.property("to", "string");
    const hidden = fields.optionalProperty("hidden", "boolean") ?? false;
    this.readTriggers(fields, location && name ? `${location}.${name}` : undefined, "exit", region);
    fields.finish();
    if (!name || !target) return undefined;
    const to = target === VOID ? VOID : qualify(target, region);
    this.later.push(() => {
      if (to !== VOID && !this.content.locations.has(to)) {
        fields.error(`The exit "${name}" leads to "${target}", which does not exist.`);
      } else if (to !== VOID && !isLanding(this.content, to, region)) {
        fields.warn(`The exit "${name}" leads to another region, which has no exit back from there. Visitors will arrive at its entrance instead.`);
      }
    });
    return { name, to, hidden };
  }

  private readItem(fields: Fields, region: string): void {
    const id = this.newId(fields, region);
    const name = fields.text("name");
    const description = this.description(fields, region);
    const aliases = fields.words("alias");
    const tags = fields.words("tags");
    const place = fields.optionalText("in");
    const fixed = fields.flag("fixed");
    this.readTriggers(fields, id, "item", region);
    fields.finish();
    if (!id) return;
    const item: Item = { id, region, name, aliases, tags, description, fixed };
    if (place) item.startsIn = this.placeIn(place, fields, region);
    this.content.items.set(id, item);
    this.later.push(() => {
      if (!place && !this.createdItems.has(id)) fields.warn(`Nothing puts ${id.slice(region.length + 1)} in the world. Add in, or a trigger that creates it.`);
    });
  }

  private readResident(fields: Fields, region: string): void {
    const id = this.newId(fields, region);
    const name = fields.text("name");
    const description = this.description(fields, region);
    const aliases = fields.words("alias");
    const tags = fields.words("tags");
    const place = fields.text("in");
    const stats = this.readStats(fields);
    const skills = this.readSkillLevels(fields, region);
    const contests = fields.words("contests").flatMap((word) => {
      const domain = DOMAINS.find((known) => known === word);
      if (!domain) fields.error(`contests takes any of: ${DOMAINS.join(", ")}.`);
      return domain ?? [];
    });
    this.readTriggers(fields, id, "character", region);
    fields.finish();
    if (!id || !place) return;
    this.content.residents.set(id, { id, region, name, aliases, tags, description, startsIn: this.placeIn(place, fields, region), stats, skills, contests });
  }

  /** Reads stats such as physical=50, for all three, or physical.power=60. */
  private readStats(parent: Fields): Stats {
    const stats = averageStats();
    const [node] = parent.all("stats");
    if (!node) return stats;
    const fields = parent.nested(node);
    // Wider names first, so that a narrow one has the last word.
    for (const [name] of [...node.props].sort(([a], [b]) => a.length - b.length)) {
      const value = fields.property(name, "number") ?? AVERAGE_STAT;
      if (value < 0 || value > 100) fields.error("A stat is from 0 to 100.");
      if (isStat(name)) stats[name] = value;
      else if (DOMAINS.some((domain) => domain === name)) for (const stat of STATS) stats[stat] = domainOf(stat) === name ? value : stats[stat];
      else fields.error(`"${name}" is not a stat. Use physical, mental or social, or one part, such as physical.power.`);
    }
    fields.finish();
    return stats;
  }

  private readSkillLevels(parent: Fields, region: string): Record<string, number> {
    const [node] = parent.all("skills");
    if (!node) return {};
    const fields = parent.nested(node);
    const levels = [...node.props.keys()].map((name): [string, number] => {
      this.refer(region, name, "skill", fields);
      const value = fields.property(name, "number") ?? 0;
      if (value < 0 || value > 100) fields.error("A skill is from 0 to 100.");
      return [name, value];
    });
    fields.finish();
    return Object.fromEntries(levels);
  }

  private readSkill(fields: Fields, pack: string): void {
    const id = this.newId(fields, pack);
    const name = fields.text("name");
    const description = fields.optionalText("description") ?? "";
    const stat = fields.text("stat");
    const family = fields.text("family");
    const attack = fields.optionalText("attack");
    fields.finish();
    const domain = domainOf(stat);
    if (stat && !isStat(stat)) fields.error(`stat must be one of: ${STATS.join(", ")}.`);
    else if (domain && family && !FAMILIES[domain].includes(family)) fields.error(`A ${domain} skill's family must be one of: ${FAMILIES[domain].join(", ")}.`);
    if (!id || !isStat(stat)) return;
    this.content.skills.set(id, { id, name, description, stat, family, ...(attack && { attack }) });
  }

  private readRecipe(fields: Fields, region: string): void {
    const id = this.newId(fields, region);
    const name = fields.text("name");
    const [skillNode] = fields.all("skill");
    if (!skillNode) fields.error("Add the skill it takes, such as: skill smithing difficulty=30");
    const skillFields = fields.nested(skillNode ?? { name: "skill", args: ["none"], props: new Map([["difficulty", 0]]), children: [], line: 1, start: 0, end: 0 });
    const skill = skillFields.slug() ?? "";
    const difficulty = readDifficulty(skillFields);
    if (skillNode && skill) this.refer(region, skill, "skill", skillFields);
    skillFields.finish();
    const needs = fields.all("needs").flatMap((node) => this.readNeed(node, fields, region) ?? []);
    if (!needs.length) fields.error("Add what it uses up, such as: needs tag=metal count=2");
    const [stationNode] = fields.all("station");
    const station = stationNode && this.readNeed(stationNode, fields, region);
    const makes = qualify(fields.text("makes"), region);
    this.refer(region, makes, "new item", fields);
    const isOpen = fields.flag("open");
    fields.finish();
    if (id) this.content.recipes.set(id, { id, region, name, skill, difficulty, needs, makes, isOpen, ...(station && { station }) });
  }

  private readNeed(node: KdlNode, parent: Fields, region: string): Need | undefined {
    const fields = parent.nested(node);
    const [item] = node.args;
    const tag = fields.optionalProperty("tag", "string");
    const count = fields.optionalProperty("count", "number") ?? 1;
    fields.finish();
    if (!Number.isInteger(count) || count < 1 || count > 20) fields.error("count= must be a whole number from 1 to 20.");
    if (typeof item === "string" && tag === undefined) {
      const id = qualify(item, region);
      this.refer(region, id, "item", fields);
      return { item: id, count };
    }
    if (item === undefined && tag !== undefined) return { tag, count };
    fields.error(`${node.name} takes one item, or tag= for anything of a kind, such as: ${node.name} tag=metal`);
    return undefined;
  }

  private readScene(fields: Fields, node: KdlNode, region: string): void {
    const id = this.newId(fields, region);
    const scene = readScene(fields, node, id ?? "", { region, refer: (...reference) => this.refer(region, ...reference) });
    if (id) this.content.scenes.set(id, scene);
  }

  private placeIn(place: string, fields: Fields, region: string): string {
    const id = qualify(place, region);
    this.later.push(() => {
      if (this.content.locations.get(id)?.region !== region) fields.error(`"${place}" is not a location in this region.`);
    });
    return id;
  }

  private readTriggers(fields: Fields, owner: string | undefined, ownerKind: OwnerKind, region: string): void {
    const setting: Setting = { region, owner: owner ?? "", ownerKind, refer: (...reference) => this.refer(region, ...reference) };
    const triggers = readTriggers(fields, setting);
    if (!owner || !triggers.length) return;
    this.content.triggers.set(owner, triggers);
    const timers = [...this.content.triggers.values()].flat().filter((trigger) => trigger.region === region && (trigger.every ?? trigger.hour) !== undefined);
    if (timers.length > MAX_TIMERS) fields.error(`A region can have up to ${MAX_TIMERS} tick and time triggers, and this makes ${timers.length}.`);
  }

  /** Checks later that a script names something in its own region. */
  private refer(region: string, id: string, kind: Referent, fields: Fields): void {
    if (kind === "new item") this.createdItems.add(id);
    if (kind === "skill") {
      this.later.push(() => {
        if (!findSkill(this.content, region, id)) fields.error(`There is no skill "${id}" here. Define it, or name the library that has it after uses, in the pack.`);
      });
      return;
    }
    this.later.push(() => {
      const { items, residents, locations, scenes, styles } = this.content;
      const [location = "", exit] = id.split(".");
      const exists = {
        item: () => items.has(id),
        "new item": () => items.has(id),
        character: () => residents.has(id),
        thing: () => items.has(id) || residents.has(id),
        location: () => locations.has(id),
        scene: () => scenes.has(id),
        style: () => styles.has(id),
        exit: () => locations.get(location)?.exits.some(({ name }) => name === exit) === true,
      }[kind]();
      if (!id.startsWith(`${region}:`)) fields.error(`"${id}" is in another region, which triggers here cannot reach.`);
      else if (!exists) fields.error(`There is no ${kind.replace("new ", "")} "${id.slice(region.length + 1)}" in this region.`);
    });
  }

  private readStyle(fields: Fields, region: string): void {
    const id = this.newId(fields, region);
    const style: Style = { id: id ?? "" };
    for (const aspect of ["color", "font", "spacing", "effect"] as const) {
      const chosen = fields.choice(aspect, STYLE_CHOICES[aspect]);
      if (chosen) style[aspect] = chosen;
    }
    fields.finish();
    if (id) this.content.styles.set(id, style);
  }

  /** Reads a description and later checks that its styles exist. */
  private description(fields: Fields, region: string): string {
    const text = fields.text("description");
    this.later.push(() => {
      for (const { style } of readMarkup(text, region)) {
        if (style && !this.content.styles.has(style)) {
          fields.error(`The description uses the style "${style.slice(region.length + 1)}", which does not exist.`);
        }
      }
    });
    return text;
  }

  private newId(fields: Fields, region: string): string | undefined {
    const slug = fields.slug();
    if (!slug) return undefined;
    const id = `${region}:${slug}`;
    if (this.usedIds.has(id) || slug === region) {
      fields.error(`The id "${slug}" is already used in this region.`);
      return undefined;
    }
    this.usedIds.add(id);
    return id;
  }

  private report(file: string, line: number, message: string): void {
    this.problems.push({ severity: "error", file, line, message });
  }
}

/** A portal is a pair of exits. Without the way back, a region has not agreed to be entered there. */
export function isLanding({ locations }: Content, place: string, from: string): boolean {
  return place.startsWith(`${from}:`) || locations.get(place)?.exits.some(({ to }) => to.startsWith(`${from}:`)) === true;
}

/** Finds a skill by its short name: the pack's own first, then its libraries'. */
export function findSkill({ skills, uses }: Content, pack: string, name: string): Skill | undefined {
  return [pack, ...(uses.get(pack) ?? [])].map((from) => skills.get(`${from}:${name}`)).find((skill) => skill !== undefined);
}

/** Every skill that a pack can use. */
export function skillsOf({ skills, uses }: Content, pack: string): Skill[] {
  const packs = [pack, ...(uses.get(pack) ?? [])];
  return [...skills.values()].filter(({ id }) => packs.includes(id.split(":")[0]!));
}

export function qualify(id: string, region: string): string {
  return id.includes(":") ? id : `${region}:${id}`;
}

function shiftLines(node: KdlNode, by: number): KdlNode {
  return { ...node, line: node.line + by, children: node.children.map((child) => shiftLines(child, by)) };
}
