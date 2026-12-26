// What happens to belongings when somebody walks from one region into another.
// Nothing is ever copied: each item either comes along, waits behind, or rests
// while a local item stands in for it.
import type { Item } from "./content.ts";
import type { Stage } from "./stage.ts";
import { copyKey, crossingKey, itemKey, NOWHERE } from "./state.ts";
import { regionOf } from "./whereabouts.ts";
import type { Player } from "./whereabouts.ts";

export class Crossings {
  private readonly stage: Stage;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Takes belongings through a portal, by the rules of the region beyond. Returns what the traveller should know. */
  carry(from: Player, to: Player): string[] {
    const { where } = this.stage;
    const news: string[] = [];
    const refused: string[] = [];
    const all = where.items();
    for (const item of where.itemsAt(from.id)) {
      const original = this.stage.draft.originalBehind(item.id);
      const real = all.find(({ id }) => id === original) ?? item;
      const rule = this.ruleFor(real, to.region);
      if (rule && rule.to === undefined) {
        refused.push(item.name);
        continue;
      }
      if (real !== item) this.stage.draft.forgetStandIn(item.id);
      const name = rule?.to === undefined ? this.bring(real, to) : this.replace(real, rule.to, to);
      if (name !== item.name) news.push(`Here, your ${item.name} is ${withArticle(name)}.`);
    }
    if (refused.length) news.push(`${listOf(refused)} cannot come here, and will wait for you in ${this.nameOf(from.region)}.`);
    return news;
  }

  leaveBehind(from: Player): string[] {
    const { length } = this.stage.where.itemsAt(from.id);
    return length ? [`What you were carrying waits for you in ${this.nameOf(from.region)}.`] : [];
  }

  /** Puts an original back in its own region if the item standing in for it no longer exists. */
  recover(): void {
    const { draft, where, content } = this.stage;
    const known = new Set(where.items().map(({ id }) => id));
    for (const [standIn, original] of draft.crossings()) {
      if (known.has(standIn)) continue;
      draft.forgetStandIn(standIn);
      draft.set(itemKey(original), { kind: "item", at: content().regions.get(regionOf(original))?.entrance ?? NOWHERE });
    }
  }

  /** Things that belong to a region can always come home. */
  private ruleFor({ id, tags }: Item, region: string): { to?: string } | undefined {
    if (regionOf(id) === region) return undefined;
    return this.stage.content().regions.get(region)?.arrival?.rules.find(({ tag }) => tag === undefined || tags.includes(tag));
  }

  private bring({ id, name }: Item, to: Player): string {
    this.stage.draft.set(itemKey(id), { kind: "item", at: to.id });
    return name;
  }

  /** The local item keeps the name and quality that a maker gave the original. */
  private replace({ id: original }: Item, local: string, to: Player): string {
    const { draft, where } = this.stage;
    const id = `${local}@${draft.newCode()}`;
    const made = draft.get(copyKey(original));
    const { name, quality } = made?.kind === "copy" ? made : {};
    draft.set(copyKey(id), { kind: "copy", of: local, ...(quality && { quality }), ...(name !== undefined && { name }) });
    draft.set(crossingKey(id), { kind: "crossing", original });
    draft.set(itemKey(id), { kind: "item", at: to.id });
    draft.set(itemKey(original), { kind: "item", at: NOWHERE });
    return where.itemsAt(to.id).find((item) => item.id === id)?.name ?? "something else";
  }

  private nameOf(region: string): string {
    return this.stage.content().regions.get(region)?.name ?? region;
  }
}

function withArticle(name: string): string {
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}

function listOf(names: string[]): string {
  const [last, ...rest] = [...names].reverse();
  return rest.length ? `Your ${rest.reverse().join(", ")} and ${last}` : `Your ${last}`;
}
