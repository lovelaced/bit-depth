// The contract between the soundtrack and the visuals.
// The score is plain data, cheap to build, and importable without synthesizing any sound.

export interface ScoreEvent {
  /** Start time in seconds. Always sample-exact: t * 48000 is an integer. */
  t: number;
  /** Length in seconds (0 for one-shots). */
  dur: number;
  /** MIDI note, or 0 for unpitched. */
  note: number;
  /** 0..1 */
  vel: number;
  /** Lane-specific extra, e.g. filter openness 0..1 for acid. */
  value: number;
  accent?: boolean;
  slide?: boolean;
}

export type LaneName =
  | 'kick'
  | 'snare'
  | 'hat'
  | 'metal'
  | 'acid'
  | 'sub'
  | 'lead'
  | 'chord'
  | 'fx'
  | 'beep'; // pulses of the 1-bit arrangement, bars 172-175

export interface Lane {
  name: LaneName;
  events: readonly ScoreEvent[];
  /** Index of the last event at or before t, or -1. */
  index(t: number): number;
  /** The last event at or before t. */
  last(t: number): ScoreEvent | undefined;
  /** The first event after t. */
  next(t: number): ScoreEvent | undefined;
  /** Seconds since the last event started (Infinity if none). */
  since(t: number): number;
  /** Number of events at or before t. */
  count(t: number): number;
  /** exp(-since/decay) * velocity. 0 before the first event. */
  env(t: number, decay: number): number;
}

export interface Score {
  lanes: Record<LaneName, Lane>;
}
