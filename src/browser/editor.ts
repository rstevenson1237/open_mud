import type { Editing, EditorSave } from "../engine/builder.ts";
import type { KdlProblem } from "../engine/kdl.ts";

const byId = <Type extends HTMLElement>(id: string): Type => document.getElementById(id) as Type;

/** The panel for editing one definition, or a region's whole file. */
export class Editor {
  private readonly dialog = byId<HTMLDialogElement>("editor");
  private readonly area = byId<HTMLTextAreaElement>("editor-text");
  private readonly save: (edit: EditorSave) => void;
  private editing: Editing | undefined;
  /** Closing with unsaved work asks once, by changing the button. */
  private isWarned = false;

  constructor(save: (edit: EditorSave) => void) {
    this.save = save;
    byId("editor-save").onclick = () => this.submit();
    byId("editor-close").onclick = () => this.close();
    this.dialog.oncancel = (event) => {
      event.preventDefault();
      this.close();
    };
    this.area.oninput = () => this.calm();
    this.area.onkeydown = (event) => {
      if (event.key === "s" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        this.submit();
      }
    };
  }

  open(editing: Editing): void {
    this.editing = editing;
    this.area.value = editing.text;
    byId("editor-title").textContent = editing.id ? `Edit ${editing.id} in ${editing.region}` : `Edit the whole of ${editing.region}`;
    this.showProblems(editing.problems, editing.problems.length ? "This has mistakes:" : "Players see nothing until you publish.");
    this.calm();
    this.dialog.showModal();
    this.area.setSelectionRange(0, 0);
    this.area.focus();
  }

  saved(text: string, problems: KdlProblem[]): void {
    if (!this.editing) return;
    this.editing = { ...this.editing, text };
    if (problems.length) this.showProblems(problems, "Saved to the draft, but it cannot be published until these are fixed:");
    else this.dialog.close();
  }

  showProblems(problems: KdlProblem[], status: string): void {
    byId("editor-status").textContent = status;
    byId("editor-problems").replaceChildren(...problems.map(({ line, message }) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `Line ${line}: ${message}`;
      button.onclick = () => this.selectLine(line);
      item.append(button);
      return item;
    }));
  }

  private submit(): void {
    if (!this.editing) return;
    const { region, id, text: before } = this.editing;
    const text = this.withOriginalEndings(this.area.value);
    this.save(id === undefined ? { region, before, text } : { region, id, before, text });
  }

  /** Text areas turn every line ending into one kind, so the file's own must be put back. */
  private withOriginalEndings(text: string): string {
    return this.editing?.text.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text;
  }

  private close(): void {
    const isUnsaved = this.editing && this.withOriginalEndings(this.area.value) !== this.editing.text;
    if (!isUnsaved || this.isWarned) return this.dialog.close();
    this.isWarned = true;
    byId("editor-close").textContent = "Close without saving";
    byId("editor-status").textContent = "You have changes that are not saved.";
  }

  private calm(): void {
    this.isWarned = false;
    byId("editor-close").textContent = "Close";
  }

  private selectLine(line: number): void {
    const lines = this.area.value.split("\n");
    const start = lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
    this.area.focus();
    this.area.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  }
}
