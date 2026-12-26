/** Lets each key do something a few times at once, and then at a steady rate. */
export class Allowance {
  private readonly most: number;
  private readonly refillMs: number;
  private readonly used = new Map<string, { count: number; at: number }>();
  private readonly now: () => number;

  /** One use comes back every `refillMs`. */
  constructor(most: number, refillMs: number, now: () => number = Date.now) {
    this.most = most;
    this.refillMs = refillMs;
    this.now = now;
  }

  /** Counts one use, or returns false if there is none left. */
  spend(key: string): boolean {
    const count = this.countOf(key);
    if (count + 1 > this.most) return false;
    this.used.set(key, { count: count + 1, at: this.now() });
    return true;
  }

  forget(key: string): void {
    this.used.delete(key);
  }

  /** Drops keys that are back to their full allowance. */
  tidy(): void {
    for (const key of this.used.keys()) if (this.countOf(key) === 0) this.used.delete(key);
  }

  private countOf(key: string): number {
    const entry = this.used.get(key);
    return entry ? Math.max(0, entry.count - (this.now() - entry.at) / this.refillMs) : 0;
  }
}
