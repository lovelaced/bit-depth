import { hash } from '../../engine/math.ts';

/** Deterministic stream of numbers, for building geometry only. */
export class Rand {
  private n: number;
  constructor(seed: number) {
    this.n = seed * 100003;
  }
  next(): number {
    return hash(this.n++);
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  sign(): number {
    return this.range(-1, 1);
  }
  int(n: number): number {
    return Math.min(n - 1, Math.floor(this.next() * n));
  }
}
