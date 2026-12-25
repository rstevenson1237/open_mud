// The small, safe markup that authors use in descriptions.
// Anything it does not recognise stays as plain text.

export interface Part {
  text: string;
  strong?: true;
  soft?: true;
  /** Full id of a style defined in a pack. */
  style?: string;
  /** A command that selecting this text places in the prompt. */
  command?: string;
}

const MARKUP =
  /\*\*(?<strong>[^*\n]+)\*\*|\*(?<soft>[^*\n]+)\*|\[(?<styled>[^\]\n]+)\]\{\.(?<style>[a-z][a-z0-9-]*)\}|\[(?<label>[^\]\n]+)\]\(cmd:"(?<command>[^"\n]+)"\)/g;

export function readMarkup(source: string, region: string): Part[] {
  const parts: Part[] = [];
  let position = 0;
  for (const match of source.matchAll(MARKUP)) {
    if (match.index > position) parts.push({ text: source.slice(position, match.index) });
    parts.push(toPart(match.groups ?? {}, region));
    position = match.index + match[0].length;
  }
  if (position < source.length) parts.push({ text: source.slice(position) });
  return parts;
}

function toPart(found: Record<string, string | undefined>, region: string): Part {
  if (found.strong) return { text: found.strong, strong: true };
  if (found.soft) return { text: found.soft, soft: true };
  if (found.styled) return { text: found.styled, style: `${region}:${found.style}` };
  return { text: found.label ?? "", command: found.command ?? "" };
}

export function plain(text: string): Part[] {
  return [{ text }];
}
