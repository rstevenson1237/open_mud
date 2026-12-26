// The numbers behind stats, skills, dice and pools. Every contest uses them,
// whether it is a fight, a riddle or an argument.

export const DOMAINS = ["physical", "mental", "social"] as const;
export type Domain = (typeof DOMAINS)[number];
const ASPECTS = ["power", "finesse", "resistance"] as const;

/** Such as physical.power. Every character has all nine. */
export type Stat = `${Domain}.${(typeof ASPECTS)[number]}`;
export type Stats = Record<Stat, number>;
export const STATS: readonly Stat[] = DOMAINS.flatMap((domain) => ASPECTS.map((aspect): Stat => `${domain}.${aspect}`));

/** The pool that each kind of contest wears down. */
export const POOLS = { physical: "health", mental: "focus", social: "composure" } as const;
export type Pool = (typeof POOLS)[Domain];
export const POOL_NAMES: readonly Pool[] = DOMAINS.map((domain) => POOLS[domain]);

/** Shared by every genre, so that skills can be matched from one region to another. */
export const FAMILIES: Record<Domain, readonly string[]> = {
  physical: ["melee", "ranged", "athletics", "stealth"],
  mental: ["lore", "craft", "perception", "navigation"],
  social: ["persuasion", "deception", "performance", "leadership"],
};

export const AVERAGE_STAT = 40;
/** What anyone can do in a skill they have never practised. */
export const UNTRAINED = 20;
export const LEAST_STAT = 10;
export const MOST_STAT_AT_START = 70;
export const SKILL_GAIN = 2;
/** World time for one lost point to come back, outside a contest. */
export const HEALING_MS = 20_000;
export const DEFENCE_BONUS = 20;

/** A miss by up to this much still succeeds, at a cost. */
const NEAR_MISS = 15;
const FINE_MARGIN = 30;

export function averageStats(): Stats {
  return Object.fromEntries(STATS.map((stat) => [stat, AVERAGE_STAT])) as Stats;
}

export const isStat = (name: string): name is Stat => (STATS as readonly string[]).includes(name);
export const isPool = (name: string): name is Pool => (POOL_NAMES as readonly string[]).includes(name);

export function domainOf(name: string): Domain | undefined {
  return DOMAINS.find((domain) => name === domain || name.startsWith(`${domain}.`));
}

export interface Roll {
  result: "success" | "cost" | "failure";
  /** How far under the chance the roll came. */
  margin: number;
  /** Better than most successes. */
  isFine: boolean;
  /** Only an uncertain outcome teaches anything. */
  teaches: boolean;
}

/** `luck` is from 0 up to 1. */
export function roll(ability: number, difficulty: number, luck: number): Roll {
  const odds = 50 + (ability - difficulty) / 2;
  const chance = Math.min(95, Math.max(5, odds));
  const margin = chance - (Math.floor(luck * 100) + 1);
  const result = margin >= 0 ? "success" : margin >= -NEAR_MISS ? "cost" : "failure";
  return { result, margin, isFine: margin >= FINE_MARGIN, teaches: odds >= 15 && odds <= 85 };
}

export function harmFrom({ result, margin }: Roll): number {
  if (result === "failure") return 0;
  return result === "cost" ? 2 : 4 + Math.floor(margin / 10);
}

export function poolSize(stats: Stats, pool: Pool): number {
  const domain = DOMAINS.find((known) => POOLS[known] === pool)!;
  return 20 + Math.floor(stats[`${domain}.resistance`] / 5);
}
