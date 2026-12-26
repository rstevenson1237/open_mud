// Reads the values inside one KDL node, and reports what is missing or wrong.
import type { Art, Problem } from "./content.ts";
import type { KdlNode, KdlValue } from "./kdl.ts";

export const SLUG = /^[a-z][a-z0-9-]*$/;

/** Reads one node's values, and reports whatever is missing, wrong or unknown. */
export class Fields {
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
  optionalProperty(name: string, type: "number"): number | undefined;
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
  finish({ hasBody = false } = {}): void {
    for (const child of hasBody ? [] : this.node.children) {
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

  warn(message: string, line = this.node.line): void {
    this.problems.push({ severity: "warning", file: this.file, line, message });
  }
}
