// Searching and crafting. Both take effort, so they happen on the next beat.
import { PlayerError } from "./command.ts";
import { findSkill } from "./content.ts";
import type { Item, Need, Recipe, Skill } from "./content.ts";
import { plain } from "./markup.ts";
import { cleanSpeech } from "./names.ts";
import type { Reactions } from "./reactions.ts";
import { roll } from "./rules.ts";
import type { Stage } from "./stage.ts";
import { copyKey, itemKey, NOWHERE } from "./state.ts";
import type { Copy, Effort } from "./state.ts";
import { originalOf } from "./whereabouts.ts";
import type { Player } from "./whereabouts.ts";

const MAX_NAME = 40;
const MAX_DESCRIPTION = 300;

export class Efforts {
  private readonly stage: Stage;
  private readonly reactions: Reactions;

  constructor(stage: Stage, reactions: Reactions) {
    this.stage = stage;
    this.reactions = reactions;
  }

  carryOut(effort: Effort, player: Player): void {
    if (effort.type === "search") this.search(player);
    else this.craft(effort, player);
  }

  /** Tries for everything hidden here at once. Failing says nothing about what there is. */
  private search(player: Player): void {
    const { sheets, draft, content, random, where } = this.stage;
    if (sheets.left(player.id, "focus") <= 0) throw new PlayerError("You are too tired to search. Your focus comes back with rest.");
    const place = where.placeOf(player.user);
    const { done } = draft.memory(player.id);
    const hidden = (content().locations.get(place)?.discoveries ?? []).filter(({ key }) => !done.includes(key));
    let found = 0;
    for (const discovery of hidden) {
      const skill = findSkill(content(), discovery.region, discovery.skill);
      if (!skill) continue;
      const { result } = roll(sheets.ability(player.id, skill), discovery.difficulty, random());
      if (result === "failure") continue;
      if (!this.reactions.runScript({ ...discovery, actor: player }, discovery.body)) continue;
      found += 1;
      draft.remember(player.id, { done: [...draft.memory(player.id).done, discovery.key] });
      if (result === "cost") sheets.hurt(player.id, "focus", 2);
      this.improve(player, skill);
    }
    if (found) return;
    sheets.hurt(player.id, "focus", 1);
    this.stage.tell([player.user], "text", plain("You search, and find nothing new."));
  }

  // Crafting

  recipesFor(region: string): Recipe[] {
    return [...this.stage.content().recipes.values()].filter((recipe) => recipe.region === region);
  }

  /** Checks a craft before it is queued, so that a mistake is heard at once. */
  prepare(recipe: Recipe, player: Player, name: string | undefined, description: string | undefined): Effort {
    this.materials(recipe, player);
    if ((name ?? description) !== undefined && !recipe.isOpen) throw new PlayerError(`You cannot choose the name of a ${recipe.name}.`);
    const effort: Effort = { type: "craft", recipe: recipe.id };
    if (name !== undefined) effort.name = this.cleanWords(name, MAX_NAME, "name");
    if (description !== undefined) effort.description = this.cleanWords(description, MAX_DESCRIPTION, "description");
    return effort;
  }

  /** What is still missing, in words. */
  missing(recipe: Recipe, player: Player): string[] {
    return this.gather(recipe, player).missing;
  }

  private craft(effort: Extract<Effort, { type: "craft" }>, player: Player): void {
    const { stage } = this;
    const recipe = stage.content().recipes.get(effort.recipe);
    const skill = recipe && findSkill(stage.content(), recipe.region, recipe.skill);
    if (!recipe || !skill) throw new PlayerError("Nobody remembers how that is made any more.");
    const materials = this.materials(recipe, player);
    const place = stage.where.placeOf(player.user);
    const happening = { event: "craft" as const, item: recipe.makes, actor: player, place, owners: [place, ...stage.where.residentsAt(place).map(({ id }) => id)] };
    if (stage.react("before", happening).stopped) return;

    const { result, isFine, teaches } = roll(stage.sheets.ability(player.id, skill), recipe.difficulty, stage.random());
    if (result === "failure") {
      this.useUp(materials[0]!);
      stage.tell([player.user], "action", plain(`It goes wrong, and you spoil the ${materials[0]!.name}.`));
      if (teaches) this.improve(player, skill);
      return;
    }
    materials.forEach((item) => this.useUp(item));
    const quality = result === "cost" ? "rough" : isFine ? "fine" : undefined;
    const made = this.make(recipe, player, { ...(quality && { quality }), ...(effort.name && { name: effort.name }), ...(effort.description && { description: effort.description }) });
    stage.tell([player.user], "action", plain(`You make: ${made}.`));
    stage.tell(stage.where.usersAt(place).filter((user) => user !== player.user), "action", plain(`${player.name} makes something: ${made}.`));
    if (teaches) this.improve(player, skill);
    stage.react("when", happening);
  }

  private make({ makes }: Recipe, player: Player, details: Omit<Copy, "kind" | "of">): string {
    const { draft, where } = this.stage;
    const id = `${makes}@${draft.newCode()}`;
    draft.set(copyKey(id), { kind: "copy", of: makes, ...details });
    draft.set(itemKey(id), { kind: "item", at: player.id });
    return where.itemsAt(player.id).find((item) => item.id === id)?.name ?? "something";
  }

  private materials(recipe: Recipe, player: Player): Item[] {
    const { used, missing } = this.gather(recipe, player);
    if (missing.length) throw new PlayerError(`To make a ${recipe.name} you still need ${missing.join(" and ")}.`);
    return used;
  }

  private gather({ needs, station }: Recipe, player: Player): { used: Item[]; missing: string[] } {
    const { where } = this.stage;
    const carried = where.itemsAt(player.id);
    const used: Item[] = [];
    const missing: string[] = [];
    // Exact items are set aside first, so that a wider need does not take them.
    for (const need of [...needs].sort((a, b) => Number(a.item === undefined) - Number(b.item === undefined))) {
      const found = carried.filter((item) => !used.includes(item) && meets(item, need)).slice(0, need.count);
      used.push(...found);
      if (found.length < need.count) missing.push(this.describeNeed(need, need.count - found.length));
    }
    const nearby = [...where.itemsAt(where.placeOf(player.user)), ...carried];
    if (station && !nearby.some((item) => meets(item, station))) missing.push(`${this.describeNeed(station, 1)} nearby`);
    return { used, missing };
  }

  private describeNeed({ item, tag }: Need, count: number): string {
    const what = item === undefined ? `something with the tag ${tag}` : (this.stage.content().items.get(item)?.name ?? item);
    return count > 1 ? `${count} × ${what}` : what;
  }

  private useUp({ id }: Item): void {
    const { draft } = this.stage;
    if (!id.includes("@")) return draft.set(itemKey(id), { kind: "item", at: NOWHERE });
    draft.remove(copyKey(id));
    draft.remove(itemKey(id));
  }

  private improve(player: Player, skill: Skill): void {
    this.stage.tell([player.user], "notice", plain(`Your ${skill.name} improves to ${this.stage.sheets.learn(player.id, skill)}.`));
  }

  private cleanWords(typed: string, most: number, what: string): string {
    const words = cleanSpeech(typed);
    if (!words || words.length > most) throw new PlayerError(`Give a ${what} of up to ${most} characters.`);
    return words;
  }
}

function meets(item: Item, { item: wanted, tag }: Need): boolean {
  return wanted === undefined ? item.tags.includes(tag ?? "") : originalOf(item.id) === wanted;
}

