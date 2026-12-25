import type { Message } from "../engine/engine.ts";
import type { Style } from "../engine/content.ts";
import type { Part } from "../engine/markup.ts";

const MAX_ENTRIES = 500;

/** Shows messages. Everything is added as text, never as HTML. */
export class Output {
  private readonly log: HTMLElement;
  private readonly fillPrompt: (command: string) => void;
  private styles = new Map<string, Style>();

  constructor(log: HTMLElement, fillPrompt: (command: string) => void) {
    this.log = log;
    this.fillPrompt = fillPrompt;
  }

  useStyles(styles: Style[]): void {
    this.styles = new Map(styles.map((style) => [style.id, style]));
  }

  clear(): void {
    this.log.replaceChildren();
  }

  showTyped(line: string): void {
    this.add([entry("typed", `> ${line}`)]);
  }

  show(messages: Omit<Message, "to">[]): void {
    this.add(messages.flatMap((message) => this.draw(message)));
  }

  private add(entries: HTMLElement[]): void {
    this.log.append(...entries);
    while (this.log.childElementCount > MAX_ENTRIES) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  private draw({ kind, parts, alt }: Omit<Message, "to">): HTMLElement[] {
    if (kind === "art") {
      const art = document.createElement("pre");
      art.className = "entry art";
      art.ariaHidden = "true";
      art.textContent = parts.map(({ text }) => text).join("");
      return [art, entry("art-description", alt ?? "")];
    }
    const drawn = entry(kind, "", kind === "code" ? "pre" : "p");
    drawn.append(...parts.map((part) => this.drawPart(part)));
    return [drawn];
  }

  private drawPart({ text, strong, soft, style, command }: Part): Node {
    if (command) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.title = `Type: ${command}`;
      button.onclick = () => this.fillPrompt(command);
      return button;
    }
    const look = style === undefined ? undefined : this.styles.get(style);
    if (!strong && !soft && !look) return document.createTextNode(text);
    const element = document.createElement(strong ? "strong" : soft ? "em" : "span");
    element.textContent = text;
    for (const aspect of ["color", "font", "spacing", "effect"] as const) {
      const choice = look?.[aspect];
      if (choice) element.classList.add(`${aspect}-${choice}`);
    }
    return element;
  }
}

function entry(kind: string, text = "", tag: "p" | "pre" = "p"): HTMLElement {
  const element = document.createElement(tag);
  element.className = `entry ${kind}`;
  element.textContent = text;
  return element;
}
