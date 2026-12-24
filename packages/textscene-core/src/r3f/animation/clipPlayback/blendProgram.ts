/** One clip of a blend program. A player's program holds one clip. */
export interface ProgramClip {
  readonly clip: string;
  readonly weight: number;
  /** The clip's own speed, below the transport's `playbackSpeed`. Negative plays it backwards. */
  readonly timeScale: number;
}

/**
 * The first of equal weights, and null for an empty program.
 *
 * @canonical The heaviest clip of a blend program, whose time the Animation tab shows
 * @perFrame
 */
export function leadClip<Clip extends { readonly weight: number }>(program: readonly Clip[]): Clip | null {
  let lead: Clip | null = null;
  for (let i = 0; i < program.length; i++)
    if (lead === null || program[i]!.weight > lead.weight) lead = program[i]!;
  return lead;
}

/** @perFrame */
export function clipIn(program: readonly ProgramClip[], name: string): ProgramClip | null {
  for (let i = 0; i < program.length; i++) if (program[i]!.clip === name) return program[i]!;
  return null;
}
