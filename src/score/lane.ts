import type { Lane, LaneName, ScoreEvent } from './types.ts';

export function makeLane(name: LaneName, unsorted: ScoreEvent[]): Lane {
  const events = [...unsorted].sort((a, b) => a.t - b.t);
  const times = Float64Array.from(events, (e) => e.t);
  const EPS = 1e-7;
  const index = (t: number): number => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t + EPS) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  };
  return {
    name,
    events,
    index,
    last: (t) => events[index(t)],
    next: (t) => events[index(t) + 1],
    since: (t) => {
      const i = index(t);
      return i < 0 ? Infinity : Math.max(0, t - times[i]);
    },
    count: (t) => index(t) + 1,
    env: (t, decay) => {
      const i = index(t);
      return i < 0 ? 0 : Math.exp(-Math.max(0, t - times[i]) / decay) * events[i].vel;
    },
  };
}
