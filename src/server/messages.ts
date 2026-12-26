import type { EditorSave } from "../engine/builder.ts";
import type { Host, ToHost } from "../engine/host.ts";

/** Players may play and build. Backups cover everyone, so they stay on the server. */
export type FromPlayer = Extract<ToHost, { type: "command" | "import" | "save edit" }>;

export function carryOut(host: Host, user: string, message: FromPlayer): Promise<void> {
  switch (message.type) {
    case "command": return host.command(user, message.line);
    case "import": return host.importFile(user, message.name, message.text);
    case "save edit": return host.saveEdit(user, message.edit);
  }
}

/** Checks a message from outside before anything relies on its shape. */
export function readMessage(data: string): FromPlayer | undefined {
  const isText = (...values: unknown[]): boolean => values.every((value) => typeof value === "string");
  try {
    const { type, line, name, text, edit } = Object(JSON.parse(data)) as Record<string, unknown>;
    if (type === "command" && isText(line)) return { type, line: line as string };
    if (type === "import" && isText(name, text)) return { type, name: name as string, text: text as string };
    if (type === "save edit") {
      const { region, id, before, text: edited } = Object(edit) as Record<string, unknown>;
      if (!isText(region, before, edited) || !(id === undefined || isText(id))) return undefined;
      const clean: EditorSave = { region: region as string, before: before as string, text: edited as string };
      return { type, edit: id === undefined ? clean : { ...clean, id: id as string } };
    }
  } catch {
    // Not JSON, so not a message.
  }
  return undefined;
}
