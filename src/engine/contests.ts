// Fights, contests of wits and arguments. They share one set of rules, and
// everyone's moves in a region resolve together on each beat.
import { findSkill } from "./content.ts";
import type { Skill } from "./content.ts";
import { plain } from "./markup.ts";
import { DEFENCE_BONUS, harmFrom, POOLS, roll, UNTRAINED } from "./rules.ts";
import type { Domain, Roll } from "./rules.ts";
import { requestBeat } from "./beats.ts";
import type { Stage } from "./stage.ts";
import { engagedKey } from "./state.ts";
import type { Engaged } from "./state.ts";
import { regionOf } from "./whereabouts.ts";
import type { Player } from "./whereabouts.ts";

const USUAL_ATTACK: Record<Domain, string> = { physical: "strikes at", mental: "tries to outwit", social: "presses" };
const BEATEN: Record<Domain, string> = { physical: "falls, beaten", mental: "has no answer left", social: "gives way" };

interface Move {
  id: string;
  foe: string;
  domain: Domain;
  skill: Skill | undefined;
  roll: Roll | undefined;
}

export class Contests {
  private readonly stage: Stage;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Sets one character against another. The other fights back, unless already busy. */
  engage(id: string, foe: string, domain: Domain, skill?: string): void {
    const { draft, sheets } = this.stage;
    const region = regionOf(id);
    for (const [one, other] of [[id, foe], [foe, id]] as const) {
      const isBusy = draft.engaged(one) !== undefined;
      if (isBusy && one === foe) continue;
      if (!isBusy) sheets.settle(one);
      const side: Engaged = { kind: "engaged", region, foe: other, domain, isDefending: false, isChosen: one === id };
      if (one === id && skill !== undefined) side.skill = skill;
      const tested = draft.engaged(one)?.tested;
      if (tested !== undefined) side.tested = tested;
      draft.set(engagedKey(one), side);
    }
    requestBeat(this.stage, region);
    this.stage.notice({ event: "conflict", by: id, to: foe, place: this.placeOf(id) });
  }

  /** Chooses the next move of somebody already in a contest. */
  choose(id: string, move: { domain: Domain; skill?: string | undefined; isDefending: boolean }): void {
    const { skill: _, ...side } = this.stage.draft.engaged(id)!;
    this.stage.draft.set(engagedKey(id), { ...side, domain: move.domain, isDefending: move.isDefending, isChosen: true, ...(move.skill !== undefined && { skill: move.skill }) });
  }

  concede(player: Player): void {
    const side = this.stage.draft.engaged(player.id);
    if (!side) return;
    this.showAt(this.placeOf(player.id), `${player.name} concedes.`, player.id, side.foe);
    this.end(player.id);
    this.tellWinner(side.foe, player, side.domain);
  }

  /** Resolves one beat: every roll is made before any of them counts. */
  resolve(region: string): void {
    const { draft, sheets, where } = this.stage;
    for (const [id, { foe }] of draft.engagedIn(region)) {
      if (!draft.engaged(id) || (this.canGoOn(id, foe) && draft.engaged(foe))) continue;
      const place = where.locationOf(id);
      this.end(id);
      if (place !== undefined) this.showAt(place, "The contest breaks off.", id, foe);
    }

    const moves = draft.engagedIn(region).map(([id, side]) => this.plan(id, side));
    for (const move of moves) this.carryOut(move);
    for (const { id, foe, domain, roll: result } of moves) {
      if (result && harmFrom(result)) this.reportHarm(id, foe, domain);
    }
    for (const { id, foe, domain } of moves) {
      if (draft.engaged(foe) && sheets.left(foe, POOLS[domain]) <= 0) this.defeat(foe, id, domain);
    }
    for (const [id, side] of draft.engagedIn(region)) {
      draft.set(engagedKey(id), { ...side, isChosen: false });
      this.describeState(id, side);
    }
  }

  private plan(id: string, { foe, domain, skill: chosen, isDefending }: Engaged): Move {
    const { sheets, draft, content, random } = this.stage;
    const skill = (chosen === undefined ? undefined : findSkill(content(), regionOf(id), chosen)) ?? sheets.bestSkill(id, domain);
    if (isDefending) return { id, foe, domain, skill, roll: undefined };
    const ability = skill ? sheets.ability(id, skill) : (sheets.statsOf(id)[`${domain}.power`] + UNTRAINED) / 2;
    const difficulty = sheets.defence(foe, domain) + (draft.engaged(foe)?.isDefending ? DEFENCE_BONUS : 0);
    return { id, foe, domain, skill, roll: roll(ability, difficulty, random()) };
  }

  private carryOut({ id, foe, domain, skill, roll: result }: Move): void {
    const { draft, sheets } = this.stage;
    const [name, foeName] = [this.nameOf(id), this.nameOf(foe)];
    const place = this.placeOf(id);
    if (!result) return this.showAt(place, `${name} is on guard.`, id, foe);
    const attempt = `${name} ${skill?.attack ?? USUAL_ATTACK[domain]} ${foeName}`;
    const harm = harmFrom(result);
    if (result.result === "failure") this.showAt(place, `${attempt} and fails.`, id, foe);
    else this.showAt(place, `${attempt}${result.result === "cost" ? " and only just succeeds" : ""}. ${foeName} loses ${harm} ${POOLS[domain]}.`, id, foe);
    sheets.hurt(foe, POOLS[domain], harm);
    const side = draft.engaged(id);
    if (side && skill && result.teaches) draft.set(engagedKey(id), { ...side, tested: skill.id });
  }

  private reportHarm(by: string, to: string, domain: Domain): void {
    const actor = this.playerOf(by);
    if (this.isResident(to) && actor) this.stage.react("when", { event: "harm", owners: [to], actor, domain });
    this.stage.notice({ event: "harm", by, to, place: this.placeOf(to) });
  }

  private defeat(loser: string, winner: string, domain: Domain): void {
    const { stage } = this;
    const place = this.placeOf(loser);
    this.showAt(place, `${this.nameOf(loser)} ${BEATEN[domain]}.`, loser, winner);
    this.end(loser);
    const beaten = this.playerOf(loser);
    if (!beaten) {
      const actor = this.playerOf(winner);
      if (actor) stage.react("when", { event: "defeat", owners: [loser, place], actor, domain });
      return;
    }
    stage.sheets.hurt(loser, POOLS[domain], -Math.ceil(stage.sheets.size(loser, POOLS[domain]) / 2));
    this.tellWinner(winner, beaten, domain);
    if (domain !== "physical") return;
    const region = stage.content().regions.get(regionOf(place));
    const setback = region?.setback ?? region?.entrance;
    if (setback === undefined || stage.where.placeOf(beaten.user) !== place) return;
    stage.tell([beaten.user], "notice", plain("You come round somewhere else, sore but whole."));
    stage.travel(beaten.user, setback, "is carried away");
  }

  private tellWinner(winner: string, actor: Player, domain: Domain): void {
    if (this.isResident(winner)) this.stage.react("when", { event: "victory", owners: [winner], actor, domain });
  }

  /** Takes someone out of a contest. Whoever faced them turns to anyone else who is facing them. */
  private end(loser: string): void {
    const { draft } = this.stage;
    const region = regionOf(loser);
    this.release(loser);
    for (const [id, side] of draft.engagedIn(region).filter(([, { foe }]) => foe === loser)) {
      const rival = draft.engagedIn(region).find(([, { foe }]) => foe === id);
      if (rival) draft.set(engagedKey(id), { ...side, foe: rival[0] });
      else this.release(id);
    }
  }

  private release(id: string): void {
    const { draft, sheets, content } = this.stage;
    const tested = content().skills.get(draft.engaged(id)?.tested ?? "");
    sheets.settle(id);
    draft.remove(engagedKey(id));
    const player = this.playerOf(id);
    if (player && tested) this.stage.tell([player.user], "notice", plain(`Your ${tested.name} improves to ${sheets.learn(id, tested)}.`));
  }

  private describeState(id: string, { foe, domain }: Engaged): void {
    const player = this.playerOf(id);
    if (!player) return;
    const { sheets, draft } = this.stage;
    const theirs = POOLS[domain];
    // The two sides may be fighting on different ground.
    const pool = POOLS[draft.engaged(foe)?.domain ?? domain];
    const share = sheets.left(foe, theirs) / sheets.size(foe, theirs);
    const state = share > 0.75 ? "steady" : share > 0.4 ? "shaken" : "nearly gone";
    this.stage.tell([player.user], "text", plain(`Your ${pool} is ${sheets.left(id, pool)} of ${sheets.size(id, pool)}. ${this.nameOf(foe)}'s ${theirs} is ${state}.`));
  }

  private canGoOn(id: string, foe: string): boolean {
    const place = this.stage.where.locationOf(id);
    return place !== undefined && place === this.stage.where.locationOf(foe)
      && [id, foe].every((one) => this.isResident(one) || this.playerOf(one) !== undefined);
  }

  /** The player with this character, if they are here to play it. */
  private playerOf(id: string): Player | undefined {
    const { draft, where } = this.stage;
    const user = draft.character(id)?.user;
    if (user === undefined || !where.isPresent(user)) return undefined;
    const player = where.player(user);
    return player?.id === id ? player : undefined;
  }

  private isResident(id: string): boolean {
    return this.stage.content().residents.has(id);
  }

  private nameOf(id: string): string {
    return this.stage.where.nameOf(id);
  }

  private placeOf(id: string): string {
    return this.stage.where.locationOf(id) ?? regionOf(id);
  }

  /** Shows something to everyone who may notice the characters it involves. */
  private showAt(place: string, text: string, ...involved: string[]): void {
    const { where, draft, tell } = this.stage;
    const users = involved.flatMap((id) => draft.character(id)?.user ?? []);
    tell(where.witnesses(place, users), "action", plain(text), users[0]);
  }
}
