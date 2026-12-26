// Turns Markdown packs into checked definitions.
import { findKdlBlocks } from "./markdown.ts";
import { Fields } from "./fields.ts";
import { readKdl } from "./kdl.ts";
import type { KdlNode } from "./kdl.ts";
import { readMarkup } from "./markup.ts";
import { readScene, readTriggers } from "./script.ts";
import type { OwnerKind, Referent, Scene, Setting, Trigger } from "./script.ts";

export const PACK_FORMAT = 1;
export const VOID = "void";
/** Triggers in one region that may run by themselves. */
const MAX_TIMERS = 50;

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
    if (!this.content.regions.has(pack)) this.report(file.name, first.line, `Add this pack's region, as: region ${pack} { }`);
  }

  checkReferences(): void {
    for (const check of this.later) check();
  }

  private readPack(node: KdlNode, file: string): string | undefined {
    const fields = new Fields(node, file, this.problems);
    const id = fields.slug();
    fields.property("version", "string");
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
      case "style": return this.readStyle(fields, pack);
      default:
        fields.error(`"${node.name}" is not a kind of content. Use region, location, item, character, scene or style.`);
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
    const art = fields.art();
    this.readTriggers(fields, pack, "region", pack);
    fields.finish();
    if (id !== pack) return;
    if (this.content.regions.has(id)) return fields.error(`The region "${id}" is defined twice.`);

    const region: Region = { id, name, description, genre, visibility };
    if (art) region.art = art;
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

  private readLocation(fields: Fields, region: string): void {
    const id = this.newId(fields, region);
    if (region === VOID) fields.error("The void has no locations. Move this to another region.");
    const name = fields.text("name");
    const description = this.description(fields, region);
    const art = fields.art();
    const exits = fields.all("exit").map((exit) => this.readExit(exit, fields, region, id));
    this.readTriggers(fields, id, "location", region);
    fields.finish();
    const names = exits.flatMap((exit) => exit?.name ?? []);
    const repeated = names.find((exit, index) => names.indexOf(exit) !== index);
    if (repeated) fields.error(`This location has two exits named "${repeated}".`);
    if (!id) return;
    const location: Location = { id, region, name, description, exits: exits.filter((exit) => exit !== undefined) };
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
    this.readTriggers(fields, id, "character", region);
    fields.finish();
    if (!id || !place) return;
    this.content.residents.set(id, { id, region, name, aliases, tags, description, startsIn: this.placeIn(place, fields, region) });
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

export function qualify(id: string, region: string): string {
  return id.includes(":") ? id : `${region}:${id}`;
}

function shiftLines(node: KdlNode, by: number): KdlNode {
  return { ...node, line: node.line + by, children: node.children.map((child) => shiftLines(child, by)) };
}
