import "@fontsource/cinzel/latin-400.css";
import "@fontsource/im-fell-english/latin-400.css";
import "@fontsource/caveat/latin-400.css";
import "./style.css";
import type { Surroundings } from "../engine/engine.ts";
import type { FromHost } from "../engine/host.ts";
import { complete } from "./completion.ts";
import type { ClientAction } from "../engine/builder.ts";
import { connect } from "./connection.ts";
import { Editor } from "./editor.ts";
import { Output } from "./output.ts";
import { applySettings, loadSettings, saveSettings } from "./settings.ts";

const byId = <Type extends HTMLElement>(id: string): Type => document.getElementById(id) as Type;

const prompt = byId<HTMLTextAreaElement>("prompt");
const stopped = byId<HTMLDialogElement>("stopped");
const settingsDialog = byId<HTMLDialogElement>("settings-dialog");
const restoreDialog = byId<HTMLDialogElement>("restore-dialog");
const settingsForm = byId<HTMLFormElement>("settings-form");
const backupFile = byId<HTMLInputElement>("backup-file");
const importDialog = byId<HTMLDialogElement>("import-dialog");
const importFile = byId<HTMLInputElement>("import-file");

const output = new Output(byId("log"), fillPrompt);
const settings = loadSettings();
const typed: string[] = [];
let typedPosition = 0;
let surroundings: Pick<Surroundings, "verbs" | "names"> = { verbs: [], names: [] };
let askedToPersist = false;

applySettings(settings);
showBackupDate();
const connection = connect(new URL(location.href), receive);
const editor = new Editor((edit) => connection.send({ type: "save edit", edit }));
byId("backup-tools").hidden = !connection.isSolo;

function receive(message: FromHost): void {
  switch (message.type) {
    case "styles":
      return output.useStyles(message.styles);
    case "output":
      return output.show(message.messages);
    case "action":
      return carryOut(message.action);
    case "surroundings":
      surroundings = message.surroundings;
      byId("place").textContent = message.surroundings.place;
      byId("character").textContent = message.surroundings.character ?? "Ghost";
      return;
    case "backup":
      return downloadBackup(message.text);
    case "restored":
      return output.show([{ kind: "notice", parts: [{ text: "Your backup has been restored." }] }]);
    case "stopped":
      return showStopped(message);
  }
}

function carryOut(action: ClientAction): void {
  switch (action.type) {
    case "edit":
      return editor.open(action);
    case "saved":
      return editor.saved(action.text, action.problems);
    case "not saved":
      return editor.showProblems(action.problems, "Not saved. Fix these first:");
    case "download":
      return download(action.name, action.text, "text/markdown");
    case "choose file":
      return importDialog.showModal();
  }
}

// The prompt

byId("prompt-form").onsubmit = (event) => {
  event.preventDefault();
  const line = prompt.value;
  if (!line.trim()) return;
  keepBrowserFromClearingSaves();
  output.showTyped(line);
  typed.push(line);
  typedPosition = typed.length;
  setPrompt("");
  connection.send({ type: "command", line });
};

prompt.onkeydown = (event) => {
  if (event.key === "Tab" && !event.shiftKey) {
    // With nothing to complete, Tab moves on as usual.
    const completed = complete(prompt.value, surroundings);
    if (completed === undefined) return;
    event.preventDefault();
    setPrompt(completed);
  } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    byId<HTMLFormElement>("prompt-form").requestSubmit();
  } else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !isEditingLines()) {
    event.preventDefault();
    typedPosition = Math.min(typed.length, Math.max(0, typedPosition + (event.key === "ArrowUp" ? -1 : 1)));
    setPrompt(typed[typedPosition] ?? "");
  }
};

prompt.oninput = fitPrompt;

/** In a command of several lines, the arrow keys move between them. */
function isEditingLines(): boolean {
  return prompt.value.includes("\n") && prompt.value !== typed[typedPosition];
}

function setPrompt(text: string): void {
  prompt.value = text;
  fitPrompt();
}

function fitPrompt(): void {
  prompt.rows = Math.min(8, prompt.value.split("\n").length);
}

function fillPrompt(command: string): void {
  setPrompt(command);
  prompt.focus();
}

// Settings

byId("open-settings").onclick = () => {
  for (const name of ["colors", "fonts", "effects", "reader"] as const) field(name).checked = settings[name];
  byId<HTMLSelectElement>("theme").value = settings.theme;
  settingsDialog.showModal();
};

settingsForm.onchange = () => {
  for (const name of ["colors", "fonts", "effects", "reader"] as const) settings[name] = field(name).checked;
  settings.theme = byId<HTMLSelectElement>("theme").value as typeof settings.theme;
  applySettings(settings);
  saveSettings(settings);
};

function field(name: string): HTMLInputElement {
  return byId<HTMLInputElement>(name);
}

// Backups

byId("back-up").onclick = () => connection.send({ type: "backup" });
byId("restore").onclick = () => restoreDialog.showModal();
byId("confirm-restore").onclick = () => backupFile.click();

backupFile.onchange = async () => {
  const file = backupFile.files?.[0];
  restoreDialog.close();
  if (file) connection.send({ type: "restore", text: await file.text() });
  backupFile.value = "";
};

function downloadBackup(text: string): void {
  const now = new Date();
  download(`open-mud-${now.toISOString().slice(0, 10)}.json`, text, "application/json");
  settings.lastBackup = now.toISOString();
  saveSettings(settings);
  showBackupDate();
}

function showBackupDate(): void {
  byId("last-backup").textContent = settings.lastBackup
    ? `Last backup: ${new Date(settings.lastBackup).toLocaleDateString()}`
    : "No backup yet";
}

// Files

byId("choose-import").onclick = () => importFile.click();

importFile.onchange = async () => {
  const file = importFile.files?.[0];
  importDialog.close();
  if (file) connection.send({ type: "import", name: file.name, text: await file.text() });
  importFile.value = "";
};

function download(name: string, text: string, type: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Asked after a first command, because browsers favour sites people use. */
function keepBrowserFromClearingSaves(): void {
  if (askedToPersist || !connection.isSolo) return;
  askedToPersist = true;
  navigator.storage?.persist?.().catch(() => undefined);
}

// Stopping

function showStopped({ reason, detail }: Extract<FromHost, { type: "stopped" }>): void {
  const explanations = {
    "taken over": "This world is now open in another tab. Everything up to your last command is saved.",
    busy: "This world is already open in another tab.",
    failed: `The world could not be opened. ${detail ?? ""}`,
  };
  byId("stopped-reason").textContent = explanations[reason];
  byId("take-over").hidden = reason === "failed";
  if (!stopped.open) stopped.showModal();
}

stopped.oncancel = (event) => event.preventDefault();
byId("take-over").onclick = () => {
  stopped.close();
  output.clear();
  connection.takeOver();
  prompt.focus();
};
