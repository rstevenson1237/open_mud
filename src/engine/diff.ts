export interface LineChange {
  sign: "+" | "-";
  /** The line's number in the text it belongs to. */
  line: number;
  text: string;
}

/** Past this many comparisons, the changed stretch is shown as wholly replaced. */
const MAX_COMPARISONS = 4_000_000;

/** The lines to take away and add to turn one text into another. */
export function compareLines(before: string, after: string): LineChange[] {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const oldLines = a.slice(start, endA);
  const newLines = b.slice(start, endB);
  const kept = oldLines.length * newLines.length > MAX_COMPARISONS ? [] : longestShared(oldLines, newLines);
  const changes: LineChange[] = [];
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...kept, [oldLines.length, newLines.length] as const]) {
    for (; i < nextI; i += 1) changes.push({ sign: "-", line: start + i + 1, text: oldLines[i] ?? "" });
    for (; j < nextJ; j += 1) changes.push({ sign: "+", line: start + j + 1, text: newLines[j] ?? "" });
    i += 1;
    j += 1;
  }
  return changes;
}

/** Positions of the longest run of lines, in order, that both lists share. */
function longestShared(a: string[], b: string[]): (readonly [number, number])[] {
  const width = b.length + 1;
  const lengths = new Uint32Array((a.length + 1) * width);
  const at = (i: number, j: number): number => lengths[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const shared: (readonly [number, number])[] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) shared.push([i++, j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  return shared;
}
