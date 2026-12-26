// What each character can do, and how worn down they are.
import { findSkill, skillsOf } from "./content.ts";
import type { Content, Skill } from "./content.ts";
import { averageStats, domainOf, HEALING_MS, isStat, POOL_NAMES, poolSize, SKILL_GAIN, STATS, UNTRAINED } from "./rules.ts";
import type { Domain, Pool, Stats } from "./rules.ts";
import { harmKey, sheetKey } from "./state.ts";
import type { Draft } from "./state.ts";
import { regionOf } from "./whereabouts.ts";

export class Sheets {
  private readonly current: () => Content;
  private readonly draft: Draft;
  private readonly now: () => number;

  constructor(current: () => Content, draft: Draft, now: () => number) {
    this.current = current;
    this.draft = draft;
    this.now = now;
  }

  statsOf(id: string): Stats {
    const resident = this.current().residents.get(id);
    if (resident) return resident.stats;
    const most = this.current().regions.get(regionOf(id))?.arrival?.statsMax ?? 100;
    const stats = averageStats();
    for (const [name, value] of Object.entries(this.sheet(id).stats)) if (isStat(name)) stats[name] = value;
    for (const stat of STATS) stats[stat] = Math.min(stats[stat], most);
    return stats;
  }

  /** The level in a skill known by its short name in the character's region. */
  levelOf(id: string, name: string): number {
    const { residents } = this.current();
    const resident = residents.get(id);
    if (resident) return Object.hasOwn(resident.skills, name) ? resident.skills[name]! : UNTRAINED;
    const skill = findSkill(this.current(), regionOf(id), name);
    return skill ? this.learnedLevel(id, skill) ?? UNTRAINED : UNTRAINED;
  }

  /** What they have learned in a skill, or in one like it from another region, whichever is more. */
  learnedLevel(id: string, skill: Skill): number | undefined {
    const { skills } = this.sheet(id);
    const own = Object.hasOwn(skills, skill.id) ? skills[skill.id] : undefined;
    const brought = this.broughtLevel(id, skill)?.level;
    return own === undefined ? brought : Math.max(own, brought ?? 0);
  }

  /** The best skill of the same family that this region does not have itself, and what it counts for here. */
  broughtLevel(id: string, skill: Skill): { from: Skill; level: number } | undefined {
    const content = this.current();
    const region = regionOf(id);
    const local = new Set(skillsOf(content, region).map((known) => known.id));
    const most = content.regions.get(region)?.arrival?.skillsMax ?? 100;
    const [best] = Object.entries(this.sheet(id).skills)
      .flatMap(([known, level]) => {
        const from = local.has(known) ? undefined : content.skills.get(known);
        return from?.family === skill.family ? [{ from, level: Math.min(level, most) }] : [];
      })
      .sort((a, b) => b.level - a.level);
    return best && best.level > UNTRAINED ? best : undefined;
  }

  ability(id: string, skill: Skill): number {
    return (this.statsOf(id)[skill.stat] + this.levelOf(id, shortName(skill))) / 2;
  }

  /** The skill they would do best to use in a contest. */
  bestSkill(id: string, domain: Domain): Skill | undefined {
    return skillsOf(this.current(), regionOf(id))
      .filter((skill) => skill.attack && domainOf(skill.stat) === domain)
      .sort((a, b) => this.ability(id, b) - this.ability(id, a))[0];
  }

  /** How hard they are to beat in a contest. */
  defence(id: string, domain: Domain): number {
    const best = this.bestSkill(id, domain);
    return (this.statsOf(id)[`${domain}.resistance`] + (best ? this.levelOf(id, shortName(best)) : UNTRAINED)) / 2;
  }

  /** Practice counts for every version of the character. Returns the new level. */
  learn(id: string, skill: Skill): number {
    const self = this.draft.character(id)?.self;
    const sheet = this.sheet(id);
    const level = Math.min(100, (this.learnedLevel(id, skill) ?? UNTRAINED) + SKILL_GAIN);
    if (self !== undefined) this.draft.set(sheetKey(self), { ...sheet, skills: { ...sheet.skills, [skill.id]: level } });
    return level;
  }

  setStats(id: string, stats: Stats): void {
    const self = this.draft.character(id)?.self;
    if (self !== undefined) this.draft.set(sheetKey(self), { ...this.sheet(id), stats });
  }

  sheet(id: string): { kind: "sheet"; stats: Record<string, number>; skills: Record<string, number> } {
    const record = this.draft.get(sheetKey(this.draft.character(id)?.self ?? ""));
    return record?.kind === "sheet" ? record : { kind: "sheet", stats: {}, skills: {} };
  }

  size(id: string, pool: Pool): number {
    return poolSize(this.statsOf(id), pool);
  }

  left(id: string, pool: Pool): number {
    return this.size(id, pool) - this.lost(id, pool);
  }

  /** Takes points from a pool, or gives them back if `by` is negative. */
  hurt(id: string, pool: Pool, by: number): void {
    const lost = Object.fromEntries(POOL_NAMES.map((name) => [name, this.lost(id, name)]));
    lost[pool] = Math.min(this.size(id, pool), Math.max(0, lost[pool]! + by));
    this.draft.set(harmKey(id), { kind: "harm", lost, at: this.now() });
  }

  /** Counts the healing so far, before a contest starts or stops it. */
  settle(id: string): void {
    if (this.draft.get(harmKey(id))) this.hurt(id, "health", 0);
  }

  /** Lost points come back with time, except during a contest. */
  private lost(id: string, pool: Pool): number {
    const record = this.draft.get(harmKey(id));
    if (record?.kind !== "harm") return 0;
    const healed = this.draft.engaged(id) ? 0 : Math.max(0, Math.floor((this.now() - record.at) / HEALING_MS));
    return Math.min(this.size(id, pool), Math.max(0, (record.lost[pool] ?? 0) - healed));
  }
}

export function shortName({ id }: Skill): string {
  return id.slice(id.indexOf(":") + 1);
}
