// Turns Markdown packs into checked definitions.
import { findKdlBlocks } from "./markdown.ts";
import { readKdl } from "./kdl.ts";
import type { KdlNode, KdlValue } from "./kdl.ts";
import { readMarkup } from "./markup.ts";

export const PACK_FORMAT = 1;
export const VOID = "void";

export interface PackFile {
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
  visibility: "public" | "unlisted";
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
  styles: Map<string, Style>;
}

/** The choices the site can draw. Each theme decides the exact shade. */
export const STYLE_CHOICES = {
  color: ["red", "orange", "gold", "green", "teal", "blue", "violet", "rose", "slate"],
  font: ["carved", "printed", "handwritten", "typed"],
  spacing: ["wide"],
  effect: ["glow", "fade"],
} as const;

const SLUG = /^[a-z][a-z0-9-]*$/;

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
    styles: new Map(),
  };
  readonly problems: Problem[] = [];
  /** Checks that must wait until every file has been read. */
  private readonly later: (() => void)[] = [];
  private readonly packs = new Set<string>();
  /** Ids are unique in a region across every kind of thing except styles. */
  private readonly usedIds = new Set<string>();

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
    if (pack) for (const node of rest) this.readDefinition(node, pack, file.name);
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
    if (this.packs.has(id)) {
      this.report(file, node.line, `Another file already defines the pack "${id}".`);
      return undefined;
    }
    this.packs.add(id);
    return id;
  }

  private readDefinition(node: KdlNode, pack: string, file: string): void {
    const fields = new Fields(node, file, this.problems);
    switch (node.name) {
      case "region": return this.readRegion(fields, pack);
      case "location": return this.readLocation(fields, pack);
      case "item": return this.readItem(fields, pack);
      case "style": return this.readStyle(fields, pack);
      default:
        fields.error(`"${node.name}" is not a kind of content. Use region, location, item or style.`);
    }
  }

  private readRegion(fields: Fields, pack: string): void {
    const id = fields.slug();
    if (id && id !== pack) fields.error(`A pack's region must share its id. Name this region "${pack}".`);
    const name = fields.text("name");
    const description = this.description(fields, pack);
    const genre = fields.optionalText("genre") ?? "";
    const visibility = fields.choice("visibility", ["public", "unlisted"]) ?? "unlisted";
    const entrance = fields.optionalText("entrance");
    const art = fields.art();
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
    const exits = fields.all("exit").map((exit) => this.readExit(exit, fields, region));
    fields.finish();
    const names = exits.flatMap((exit) => exit?.name ?? []);
    const repeated = names.find((exit, index) => names.indexOf(exit) !== index);
    if (repeated) fields.error(`This location has two exits named "${repeated}".`);
    if (!id) return;
    const location: Location = { id, region, name, description, exits: exits.filter((exit) => exit !== undefined) };
    if (art) location.art = art;
    this.content.locations.set(id, location);
    this.later.push(() => {
      if (!this.content.regions.has(region)) fields.error(`The pack "${region}" has locations but no region.`);
    });
  }

  private readExit(node: KdlNode, parent: Fields, region: string): Exit | undefined {
    const fields = parent.nested(node);
    const name = fields.slug();
    const target = fields.property("to", "string");
    const hidden = fields.optionalProperty("hidden", "boolean") ?? false;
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
    const place = fields.text("in");
    const fixed = fields.flag("fixed");
    fields.finish();
    if (!id || !place) return;
    const startsIn = qualify(place, region);
    this.content.items.set(id, { id, region, name, aliases, tags, description, fixed, startsIn });
    this.later.push(() => {
      if (this.content.locations.get(startsIn)?.region !== region) {
        fields.error(`"${place}" is not a location in this region.`);
      }
    });
  }

  private readStyle(fields: Fields, region: string): void {
    const slug = fields.slug();
    const style: Style = { id: `${region}:${slug}` };
    for (const aspect of ["color", "font", "spacing", "effect"] as const) {
      const chosen = fields.choice(aspect, STYLE_CHOICES[aspect]);
      if (chosen) style[aspect] = chosen;
    }
    fields.finish();
    if (!slug) return;
    if (this.content.styles.has(style.id)) return fields.error(`The style "${slug}" is defined twice.`);
    this.content.styles.set(style.id, style);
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
    if (this.usedIds.has(id)) {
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

/** Reads one node's values, and reports whatever is missing, wrong or unknown. */
class Fields {
  private readonly node: KdlNode;
  private readonly file: string;
  private readonly problems: Problem[];
  private readonly used = new Set<string>();

  constructor(node: KdlNode, file: string, problems: Problem[]) {
    this.node = node;
    this.file = file;
    this.problems = problems;
  }

  nested(node: KdlNode): Fields {
    return new Fields(node, this.file, this.problems);
  }

  error(message: string, line = this.node.line): void {
    this.problems.push({ severity: "error", file: this.file, line, message });
  }

  slug(): string | undefined {
    const [value, extra] = this.node.args;
    if (typeof value === "string" && SLUG.test(value) && extra === undefined) return value;
    this.error(`Give this ${this.node.name} one id made of lowercase letters, digits and hyphens, such as: ${this.node.name} old-mill`);
    return undefined;
  }

  property(name: string, type: "string"): string | undefined;
  property(name: string, type: "number"): number | undefined;
  property(name: string, type: "string" | "number"): KdlValue | undefined {
    const value = this.optionalProperty(name, type as "string");
    if (value === undefined && !this.node.props.has(name)) this.error(`Add ${name}= to this ${this.node.name}.`);
    return value;
  }

  optionalProperty(name: string, type: "string"): string | undefined;
  optionalProperty(name: string, type: "boolean"): boolean | undefined;
  optionalProperty(name: string, type: string): KdlValue | undefined {
    this.used.add(`${name}=`);
    const value = this.node.props.get(name);
    if (value === undefined || typeof value === type) return value;
    this.error(`${name}= needs a ${type === "boolean" ? "value of #true or #false" : type}.`);
    return undefined;
  }

  text(name: string): string {
    const value = this.optionalText(name);
    if (value === undefined && !this.child(name)) this.error(`Add a ${name} to this ${this.node.name}.`);
    return value ?? "";
  }

  optionalText(name: string): string | undefined {
    const child = this.child(name);
    if (!child) return undefined;
    const [value, extra] = child.args;
    if (typeof value === "string" && value.trim() && extra === undefined) return value;
    this.error(`${name} needs one piece of text. Put text with spaces in quotes.`, child.line);
    return undefined;
  }

  choice<Choice extends string>(name: string, choices: readonly Choice[]): Choice | undefined {
    const value = this.optionalText(name);
    if (value === undefined) return undefined;
    const chosen = choices.find((choice) => choice === value);
    if (!chosen) this.error(`${name} must be one of: ${choices.join(", ")}.`, this.child(name)?.line);
    return chosen;
  }

  words(name: string): string[] {
    const child = this.child(name);
    if (!child) return [];
    const words = child.args.filter((value) => typeof value === "string");
    if (words.length !== child.args.length) this.error(`${name} needs a list of words.`, child.line);
    return words;
  }

  flag(name: string): boolean {
    const child = this.child(name);
    if (!child) return false;
    const [value = true] = child.args;
    if (typeof value !== "boolean") this.error(`${name} must be #true or #false.`, child.line);
    return value === true;
  }

  art(): Art | undefined {
    const child = this.child("art");
    if (!child) return undefined;
    const [text] = child.args;
    const alt = child.props.get("alt");
    if (typeof text === "string" && typeof alt === "string" && alt.trim()) return { text, alt };
    this.error('art needs its text and a description for people who cannot see it, as alt="...".', child.line);
    return undefined;
  }

  all(name: string): KdlNode[] {
    this.used.add(name);
    return this.node.children.filter((child) => child.name === name);
  }

  /** Warns about anything nobody asked for, which is usually a spelling mistake. */
  finish(): void {
    for (const child of this.node.children) {
      if (!this.used.has(child.name)) this.warn(`This ${this.node.name} has an unknown field "${child.name}".`, child.line);
    }
    for (const name of this.node.props.keys()) {
      if (!this.used.has(`${name}=`)) this.warn(`This ${this.node.name} has an unknown field "${name}=".`, this.node.line);
    }
  }

  private child(name: string): KdlNode | undefined {
    const found = this.all(name);
    if (found.length > 1 && found[1]) this.error(`This ${this.node.name} has more than one ${name}.`, found[1].line);
    return found[0];
  }

  private warn(message: string, line: number): void {
    this.problems.push({ severity: "warning", file: this.file, line, message });
  }
}

export function qualify(id: string, region: string): string {
  return id.includes(":") ? id : `${region}:${id}`;
}

function shiftLines(node: KdlNode, by: number): KdlNode {
  return { ...node, line: node.line + by, children: node.children.map((child) => shiftLines(child, by)) };
}
