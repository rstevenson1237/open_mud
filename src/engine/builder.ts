// The commands that create and change content. They work on a region's draft,
// and nothing a player sees changes until it is published.
import { PlayerError } from "./command.ts";
import type { Command } from "./command.ts";
import { VOID } from "./content.ts";
import type { Problem } from "./content.ts";
import { compareLines } from "./diff.ts";
import { SLUG } from "./fields.ts";
import { readKdl } from "./kdl.ts";
import type { KdlNode, KdlProblem, KdlValue } from "./kdl.ts";
import { findNamed } from "./names.ts";
import type { Named } from "./names.ts";
import type { Shelf } from "./shelf.ts";
import { addDefinition, changeDefinition, definitionText, readNodes, removeDefinition, replaceDefinition, unreadableParts } from "./source.ts";

export const MAX_PACK_LENGTH = 200_000;
const MAX_LINES_SHOWN = 60;

/** Something for the player's own screen to do. */
export type ClientAction =
  | ({ type: "edit" } & Editing)
  /** The editor closes when no problems are left. */
  | { type: "saved"; text: string; problems: KdlProblem[] }
  | { type: "not saved"; problems: KdlProblem[] }
  | { type: "download"; name: string; text: string }
  | { type: "choose file" };

export interface Editing {
  region: string;
  /** One definition, or the whole file when missing. */
  id?: string;
  text: string;
  problems: KdlProblem[];
}

export interface EditorSave {
  region: string;
  id?: string;
  /** The text the editor began from, to notice changes made meanwhile. */
  before: string;
  text: string;
}

export interface Workplace {
  shelf: Shelf;
  user: string;
  /** Administrators may build anywhere. */
  isRoot: boolean;
  /** The region the user is in. */
  region: string;
  /** The location the user is in, which the void does not have. */
  location: string | undefined;
  savedAt: string;
  tell(text: string): void;
  tellCode(text: string): void;
  act(action: ClientAction): void;
  /** Puts newly live content into play. */
  goLive(region: string): void;
}

export class Builder {
  private readonly at: Workplace;

  constructor(workplace: Workplace) {
    this.at = workplace;
  }

  create(kind: string, id: string, fields: KdlNode[]): void {
    if (!SLUG.test(id)) throw new PlayerError("An id is made of lowercase letters, digits and hyphens, and begins with a letter, such as old-mill.");
    if (!["region", "location", "item", "character", "scene", "skill", "recipe", "style"].includes(kind)) throw new PlayerError(`"${kind}" is not a kind of content. You can create a region, location, item, character, scene, skill, recipe or style.`);
    if (kind === "region") return this.createRegion(id, fields);
    const region = this.mustBuildIn(this.at.region);
    const defaults: KdlNode[] = [];
    if (kind === "scene") defaults.push(field("topic", titleOf(id).toLowerCase()));
    else if (kind === "recipe" || kind === "skill") defaults.push(field("name", titleOf(id)));
    else if (kind !== "style") defaults.push(field("name", titleOf(id)), field("description", "Nobody has described this yet."));
    if ((kind === "item" || kind === "character") && this.at.location) defaults.push(field("in", localId(this.at.location, region)));
    this.save(region, addDefinition(this.at.shelf.workingText(region), definition(kind, id, withDefaults(fields, defaults))));
    this.tellSaved(region, `Created the ${kind} ${id}`);
  }

  /** Makes a location, with an exit to it from here and one back. */
  dig(exit: string, id: string, fields: KdlNode[]): void {
    const here = this.at.location;
    if (!here) throw new PlayerError("Go to a location first. New exits begin there.");
    if (!SLUG.test(exit)) throw new PlayerError("Name the exit with lowercase letters, digits and hyphens, such as north.");
    const region = this.mustBuildIn(this.at.region);
    const from = localId(here, region);
    const back = OPPOSITES[exit] ?? "back";
    const defaults = [field("name", titleOf(id)), field("description", "Nobody has described this yet."), exitTo(back, from)];
    if (!SLUG.test(id)) throw new PlayerError("Give the new location an id, such as old-mill.");
    const text = this.at.shelf.workingText(region);
    if (exitsOf(text, from).includes(exit)) throw new PlayerError(`There is already an exit called ${exit} in the draft.`);
    const added = addDefinition(text, definition("location", id, withDefaults(fields, defaults)));
    this.save(region, changeDefinition(added, from, [exitTo(exit, id)]));
    this.tellSaved(region, `Dug ${exit} to ${id}, with a way ${back}`);
  }

  change(wanted: string, fields: KdlNode[]): void {
    if (!fields.length) throw new PlayerError('Say what to change, such as: change old-mill { name "The Mill" }');
    const { region, id } = this.find(wanted);
    this.save(region, changeDefinition(this.at.shelf.workingText(region), id, fields));
    this.tellSaved(region, `Changed ${id}`);
  }

  remove(wanted: string): void {
    const { region, id } = this.find(wanted);
    if (id === region) throw new PlayerError("A region cannot be removed this way. To close it, change its visibility to unlisted.");
    this.save(region, removeDefinition(this.at.shelf.workingText(region), id));
    this.tellSaved(region, `Removed ${id}`);
  }

  show(wanted = this.at.location ?? this.at.region): void {
    const { region, id } = this.find(wanted);
    this.at.tellCode(definitionText(this.at.shelf.workingText(region), id));
  }

  edit(wanted = this.at.location ?? this.at.region): void {
    if (wanted === "file") {
      const region = this.mustBuildIn(this.at.region);
      const text = this.at.shelf.workingText(region);
      return this.at.act({ type: "edit", region, text, problems: this.problemsFor(region) });
    }
    const { region, id } = this.find(wanted);
    const text = definitionText(this.at.shelf.workingText(region), id);
    this.at.act({ type: "edit", region, id, text, problems: this.problemsFor(region, id) });
  }

  saveEdit({ region, id, before, text }: EditorSave): void {
    this.mustBuildIn(region);
    const file = this.at.shelf.workingText(region);
    const current = id === undefined ? file : definitionText(file, id);
    if (current !== before) {
      const message = "This was changed somewhere else while you were editing. Copy your text, close the editor and open it again.";
      return this.at.act({ type: "not saved", problems: [{ line: 1, message }] });
    }
    const problems = id === undefined ? unreadableParts(text) : syntaxProblems(text);
    if (problems.length) return this.at.act({ type: "not saved", problems });
    try {
      this.save(region, id === undefined ? text : replaceDefinition(file, id, text));
    } catch (error) {
      if (!(error instanceof PlayerError)) throw error;
      return this.at.act({ type: "not saved", problems: [{ line: 1, message: error.message }] });
    }
    this.at.act({ type: "saved", text: id === undefined ? text : text.trim(), problems: this.problemsFor(region, id) });
    this.tellSaved(region, `Saved ${id ?? `the whole of ${region}`}`);
  }

  check(wanted?: string): void {
    const region = this.regionFor(wanted);
    const problems = this.at.shelf.problemsIn(region);
    if (!problems.length) return this.at.tell(`${region} has no mistakes.`);
    this.at.tellCode(listProblems(problems));
  }

  changes(wanted?: string): void {
    const region = this.regionFor(wanted);
    const { shelf } = this.at;
    const draft = shelf.draftText(region);
    if (draft === undefined) return this.at.tell(`${region} has no draft. What is live is the latest.`);
    const lines = compareLines(shelf.liveText(region) ?? "", draft).map(({ sign, line, text }) => `${sign} ${String(line).padStart(4)}  ${text}`);
    const extra = lines.length - MAX_LINES_SHOWN;
    this.at.tellCode([...lines.slice(0, MAX_LINES_SHOWN), ...(extra > 0 ? [`… and ${extra} more lines`] : [])].join("\n"));
  }

  publish(wanted?: string): void {
    const region = this.regionFor(wanted);
    const { shelf, isRoot } = this.at;
    const text = shelf.draftText(region);
    if (text !== undefined) {
      const { content, problems } = shelf.load({ name: `${region}.md`, text });
      const errors = problems.filter(({ file, severity }) => file === `${region}.md` && severity === "error");
      if (errors.length) throw new PlayerError(`${region} cannot be published yet.\n${listProblems(errors)}`);
      if (!isRoot && content.regions.get(region)?.visibility === "public") {
        throw new PlayerError("Only an administrator can make a region public. Use unlisted or private.");
      }
    }
    const version = shelf.publish(region, this.at.user, this.at.savedAt);
    this.at.goLive(region);
    this.at.tell(`Published ${region}, version ${version}. Type undo ${region} to go back.`);
  }

  discard(wanted?: string): void {
    const region = this.regionFor(wanted);
    if (this.at.shelf.draftText(region) === undefined) throw new PlayerError(`${region} has no draft.`);
    this.at.shelf.discard(region);
    this.at.tell(`Threw away the draft of ${region}.`);
  }

  history(wanted?: string): void {
    const region = this.regionFor(wanted);
    const { shelf } = this.at;
    const { live } = shelf.record(region);
    const lines = shelf.versions(region).map(([number, { by, savedAt }]) => [number, `${savedAt.slice(0, 16).replace("T", " ")} UTC by ${by}`] as [number, string]);
    if (shelf.isShipped(region)) lines.push([0, "as the site ships it"]);
    if (!lines.length) return this.at.tell(`${region} has never been published.`);
    this.at.tellCode(lines.map(([number, note]) => `${number === live ? "live" : "    "}  ${String(number).padStart(3)}  ${note}`).join("\n"));
  }

  undo(wanted?: string, to?: number): void {
    const region = this.regionFor(wanted);
    const version = this.at.shelf.goBack(region, to);
    this.at.goLive(region);
    this.at.tell(`${region} is back to ${version ? `version ${version}` : "how the site ships it"}. Players keep their progress.`);
  }

  export(wanted?: string): void {
    const region = this.regionFor(wanted);
    this.at.act({ type: "download", name: `${region}.md`, text: this.at.shelf.workingText(region) });
    const isDraft = this.at.shelf.draftText(region) !== undefined;
    this.at.tell(`Saved ${region}.md${isDraft ? ", including changes you have not published" : ""}.`);
  }

  /** Reads a whole pack into a draft, or carries out a file of create, change and remove. */
  import(name: string, uploaded: string): void {
    if (uploaded.length > MAX_PACK_LENGTH) throw new PlayerError(`That file is too long. Keep a pack under ${MAX_PACK_LENGTH} characters.`);
    const isPlainKdl = name.toLowerCase().endsWith(".kdl");
    const text = isPlainKdl ? `\`\`\`kdl\n${uploaded.trim()}\n\`\`\`\n` : uploaded;
    const unreadable = unreadableParts(text);
    if (unreadable.length) {
      const lines = unreadable.map((problem) => ({ ...problem, line: problem.line - (isPlainKdl ? 1 : 0) }));
      throw new PlayerError(`${name} could not be read, so nothing changed.\n${listProblems(lines)}`);
    }
    const nodes = readNodes(text);
    const [first] = nodes;
    if (first?.name === "pack") return this.importPack(String(first.args[0] ?? ""), text);
    if (!first) throw new PlayerError(`${name} has no KDL in it. Put content in blocks marked kdl.`);
    for (const node of nodes) this.carryOut(node);
  }

  private importPack(id: string, text: string): void {
    const { shelf, isRoot, user } = this.at;
    if (!SLUG.test(id)) throw new PlayerError("The file's pack needs an id, such as: pack emberfall version=\"0.1.0\" format=1");
    if (shelf.has(id)) {
      this.mustBuildIn(id);
      if (shelf.draftText(id) !== undefined && shelf.draftText(id) !== text) {
        throw new PlayerError(`${id} has an unpublished draft. Publish or discard it, then import again.`);
      }
      this.save(id, text);
    } else {
      if (!isRoot) throw new PlayerError("Only an administrator can add a region.");
      shelf.add(id, user, text);
    }
    if (shelf.draftText(id) === undefined) return this.at.tell(`The file is the same as what is live in ${id}, so nothing changed.`);
    const changed = compareLines(shelf.liveText(id) ?? "", text).length;
    this.at.tell(`Read ${id} into a draft. ${changed} lines differ from what is live. Type changes ${id} to see them, then publish ${id} or discard ${id}.`);
    const problems = shelf.problemsIn(id);
    if (problems.length) this.at.tellCode(listProblems(problems));
  }

  private carryOut(node: KdlNode): void {
    const [first, second] = node.args.map(String);
    if (node.name === "create" && first && second) return this.create(first, second, node.children);
    if (node.name === "change" && first) return this.change(first, node.children);
    if (node.name === "remove" && first) return this.remove(first);
    throw new PlayerError(`Line ${node.line}: a file holds either one pack, or a list of create, change and remove. Nothing changed.`);
  }

  private createRegion(id: string, fields: KdlNode[]): void {
    const { shelf, isRoot, user } = this.at;
    if (!isRoot) throw new PlayerError("Only an administrator can add a region. You can build in your home.");
    if (shelf.has(id)) throw new PlayerError(`The region ${id} already exists.`);
    const name = titleOf(id);
    const region = definition("region", id, withDefaults(fields, [
      field("name", name), field("description", "Nobody has described this yet."), field("visibility", "unlisted"), field("entrance", "arrival"),
    ]));
    const entrance = definition("location", "arrival", [
      field("name", "Arrival"), field("description", "Nobody has described this yet."), exitTo("void", VOID),
    ]);
    const start = `# ${name}\n\n\`\`\`kdl\npack ${id} version="0.1.0" format=1\n\`\`\`\n`;
    shelf.add(id, user, addDefinition(addDefinition(start, region), entrance));
    this.at.tell(`Created the region ${id} as a draft. Type publish ${id}, then go ${id} from the void.`);
  }

  private save(region: string, text: string): void {
    if (text.length > MAX_PACK_LENGTH) throw new PlayerError(`${region} would be too long. Keep a pack under ${MAX_PACK_LENGTH} characters.`);
    this.at.shelf.saveDraft(region, text);
  }

  private tellSaved(region: string, what: string): void {
    const count = this.at.shelf.problemsIn(region).length;
    const next = count
      ? `The draft has ${count === 1 ? "a mistake" : `${count} mistakes`}: type check.`
      : "Type publish to make it live.";
    this.at.tell(`${what} (draft of ${region}). ${next}`);
  }

  /** Finds a definition by id, by region:id, or by name in the current region. */
  private find(wanted: string): { region: string; id: string } {
    const [before = "", after] = wanted.split("@")[0]!.split(":");
    if (after !== undefined) return { region: this.mustBuildIn(before), id: after };
    if (this.at.shelf.has(before) && before !== this.at.region) return { region: this.mustBuildIn(before), id: before };
    const region = this.mustBuildIn(this.at.region);
    return { region, id: localId(findNamed(wanted, this.names()).id, region) };
  }

  /** Everything written in the current region, drafts included. */
  names(): Named[] {
    const { region, shelf } = this.at;
    return readNodes(shelf.workingText(region)).slice(1).map((node): Named => {
      const id = String(node.args[0]);
      return { id: `${region}:${id}`, name: textOf(node, "name") ?? id, aliases: wordsOf(node, "alias") };
    });
  }

  /** The region meant, if the user may build there. */
  regionFor(wanted = this.at.region): string {
    return this.mustBuildIn(wanted);
  }

  private mustBuildIn(region: string): string {
    const { shelf, isRoot, user } = this.at;
    if (!shelf.has(region)) throw new PlayerError(`There is no region called "${region}".`);
    if (!isRoot && shelf.record(region).owner !== user) throw new PlayerError("You cannot build here. Type home to go somewhere you can.");
    return region;
  }

  /** Mistakes in the draft, with lines counted from the top of the text being edited. */
  private problemsFor(region: string, id?: string): KdlProblem[] {
    const problems = this.at.shelf.problemsIn(region);
    if (id === undefined) return problems;
    const file = this.at.shelf.workingText(region);
    const text = definitionText(file, id);
    const firstLine = file.slice(0, file.indexOf(text)).split("\n").length;
    const length = text.split("\n").length;
    return problems.map((problem) => ({ ...problem, line: problem.line - firstLine + 1 })).filter(({ line }) => line >= 1 && line <= length);
  }
}

/** Runs a building command, or says that the command is not one. */
export function build(builder: Builder, { verb, args: [first, second = ""], fields, number }: Command): boolean {
  switch (verb) {
    case "create": builder.create(first ?? "", second, fields); break;
    case "dig": builder.dig(first ?? "", second, fields); break;
    case "change": builder.change(first ?? "", fields); break;
    case "remove": builder.remove(first ?? ""); break;
    case "show": builder.show(first); break;
    case "edit": builder.edit(first); break;
    case "check": builder.check(first); break;
    case "changes": builder.changes(first); break;
    case "publish": builder.publish(first); break;
    case "discard": builder.discard(first); break;
    case "history": builder.history(first); break;
    case "undo": builder.undo(first, number); break;
    case "export": builder.export(first); break;
    default: return false;
  }
  return true;
}

const OPPOSITES: Record<string, string> = {
  north: "south", south: "north", east: "west", west: "east", up: "down", down: "up", in: "out", out: "in",
};

function node(name: string, args: KdlValue[], children: KdlNode[] = [], props: [string, KdlValue][] = []): KdlNode {
  return { name, args, props: new Map(props), children, line: 1, start: 0, end: 0 };
}

const field = (name: string, value: KdlValue): KdlNode => node(name, [value]);
const exitTo = (name: string, to: string): KdlNode => node("exit", [name], [], [["to", to]]);
const definition = (kind: string, id: string, fields: KdlNode[]): KdlNode => node(kind, [id], fields);

/** The author's fields, after any defaults they left out. An exit is only ever added. */
function withDefaults(fields: KdlNode[], defaults: KdlNode[]): KdlNode[] {
  return [...defaults.filter(({ name }) => name === "exit" || !fields.some((given) => given.name === name)), ...fields];
}

function titleOf(id: string): string {
  return id.split("-").filter(Boolean).map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" ");
}

function localId(id: string, region: string): string {
  return id.startsWith(`${region}:`) ? id.slice(region.length + 1) : id;
}

function textOf(from: KdlNode, name: string): string | undefined {
  const value = from.children.find((child) => child.name === name)?.args[0];
  return typeof value === "string" ? value : undefined;
}

function wordsOf(from: KdlNode, name: string): string[] {
  return from.children.find((child) => child.name === name)?.args.map(String) ?? [];
}

function exitsOf(file: string, location: string): string[] {
  const found = readNodes(file).find(({ name, args }) => name === "location" && args[0] === location);
  return found?.children.filter(({ name }) => name === "exit").map(({ args }) => String(args[0])) ?? [];
}

function syntaxProblems(text: string): KdlProblem[] {
  const result = readKdl(text);
  return "problems" in result ? result.problems : [];
}

function listProblems(problems: (KdlProblem & Partial<Problem>)[]): string {
  const shown = problems.slice(0, 10).map(({ line, message }) => `line ${line}: ${message}`);
  return [...shown, ...(problems.length > 10 ? [`… and ${problems.length - 10} more`] : [])].join("\n");
}
