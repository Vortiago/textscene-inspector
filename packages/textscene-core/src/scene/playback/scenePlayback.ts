/** Where a view sets the playhead: the start, the end a clip that does not loop ran to, or held. */
export type Playhead = 'start' | 'held' | 'end';

export interface PlaybackState {
  /** The animation `play` assigned, which the player draws while it plays or holds. */
  readonly animation: string;
  readonly isPlaying: boolean;
  readonly playhead: Playhead;
  /** `AnimationPlayer::stop(true)` returns the playhead to the start and keeps the pose drawn. */
  readonly isPoseKept: boolean;
  /** Moves with each call that sets the playhead, so a view sets it where `playhead` says. */
  readonly seeks: number;
  /** The `custom_speed` of the last `play`, on top of the node's `speed_scale`. */
  readonly speed: number;
}

/** What the calls leave on each player. The view moves the playhead, so the scene keeps no clock. */
export class ScenePlayback {
  /** Written only by the calls, `ended` and `reset`: each player's playback, by live path. */
  private readonly players = new Map<string, PlaybackState>();

  constructor(private readonly onMoved: (livePath: string) => void) {}

  /** A new text frees every node. */
  reset(): void {
    this.players.clear();
  }

  /** Null before any call reached the player at `livePath`. */
  of(livePath: string): PlaybackState | null {
    return this.players.get(livePath) ?? null;
  }

  /** `play`: a playing animation plays on, an ended one starts again, a new one starts at its start. */
  play(livePath: string, animation: string, speed: number): void {
    const before = this.players.get(livePath);
    const isSame = before?.animation === animation && before.playhead !== 'end';
    if (isSame && before.isPlaying) {
      if (before.speed !== speed) this.move(livePath, { ...before, speed });
      return;
    }
    this.move(livePath, {
      animation,
      isPlaying: true,
      playhead: isSame ? before.playhead : 'start',
      isPoseKept: false,
      seeks: (before?.seeks ?? 0) + 1,
      speed,
    });
  }

  /** `pause`: the playhead holds where the view drew it. */
  pause(livePath: string, animation: string): void {
    const before = this.players.get(livePath);
    this.move(livePath, {
      animation: before?.animation ?? animation,
      isPlaying: false,
      playhead: before?.playhead === 'end' ? 'end' : 'held',
      isPoseKept: false,
      seeks: (before?.seeks ?? 0) + 1,
      speed: before?.speed ?? 1,
    });
  }

  /** `stop`: the playhead returns to the start, and the pose follows it unless `isPoseKept`. */
  stop(livePath: string, animation: string, isPoseKept: boolean): void {
    const before = this.players.get(livePath);
    this.move(livePath, {
      animation: before?.animation ?? animation,
      isPlaying: false,
      playhead: 'start',
      isPoseKept,
      seeks: (before?.seeks ?? 0) + 1,
      speed: 1,
    });
  }

  /** A view drew the end of a clip that does not loop, which stops the playback `seeks` names. */
  ended(livePath: string, seeks: number): void {
    const before = this.players.get(livePath);
    if (!before?.isPlaying || before.seeks !== seeks) return;
    this.move(livePath, { ...before, isPlaying: false, playhead: 'end' });
  }

  private move(livePath: string, state: PlaybackState): void {
    this.players.set(livePath, state);
    this.onMoved(livePath);
  }
}
