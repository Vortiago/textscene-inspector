export interface PlaybackState {
  /** The animation `play` assigned, which the player draws while it plays or holds. */
  readonly animation: string;
  readonly isPlaying: boolean;
  /** The clip time in seconds where a view sets the playhead when `seeks` moves. */
  readonly playhead: number;
  /** `AnimationPlayer::stop(true)` returns the playhead to the start and keeps the pose drawn. */
  readonly isPoseKept: boolean;
  /** Moves with each call that sets the playhead, so a view sets it to `playhead`. */
  readonly seeks: number;
  /** The `custom_speed` of the last `play`, on top of the node's `speed_scale`. Negative plays backwards. */
  readonly speed: number;
  /** `playback.current.from` of an AnimationPlayer: a play set it, and a stop cleared it. */
  readonly hasCurrent: boolean;
}

/** A playback a call leaves, before the scene counts its seek. */
export type PlaybackMove = Omit<PlaybackState, 'seeks'>;

interface DrawnTime {
  readonly seeks: number;
  readonly time: number;
  /** Whether the clip time fell between the last two draws, null before it moved. */
  readonly isMovingBack: boolean | null;
}

/** A draw of another playback, or one that stands still, tells no new direction. */
function directionOf(before: DrawnTime | undefined, seeks: number, time: number): boolean | null {
  if (before?.seeks !== seeks) return null;
  return time === before.time ? before.isMovingBack : time < before.time;
}

/** Written only by `ScenePlayback.seek`: shared, so a player kept across texts or scenes sees each seek. */
let lastSeek = 0;

/** What the calls leave on each player. The view moves the playhead, so the scene keeps no clock. */
export class ScenePlayback {
  /** Written only by `seek`, `update`, `ended` and `reset`: each player's playback, by live path. */
  private readonly players = new Map<string, PlaybackState>();
  /** Written only by `drew` and `reset`: the clip time a view drew last, and the playback it drew. */
  private readonly drawn = new Map<string, DrawnTime>();

  constructor(private readonly onMoved: (livePath: string) => void) {}

  /** A new text frees every node. */
  reset(): void {
    this.players.clear();
    this.drawn.clear();
  }

  /** Null before any call reached the player at `livePath`. */
  of(livePath: string): PlaybackState | null {
    return this.players.get(livePath) ?? null;
  }

  /** Godot's `pos`: where the view drew the current playback, else where its last seek set it. */
  position(livePath: string): number | null {
    const state = this.players.get(livePath);
    if (!state) return null;
    const drawn = this.drawn.get(livePath);
    return drawn?.seeks === state.seeks ? drawn.time : state.playhead;
  }

  /** A call that sets the playhead: the view sets it to `move.playhead`. */
  seek(livePath: string, move: PlaybackMove): void {
    this.set(livePath, { ...move, seeks: ++lastSeek });
  }

  /** A call that leaves the playhead where the view draws it, such as a new speed. */
  update(livePath: string, state: PlaybackState): void {
    this.set(livePath, state);
  }

  /** Whether the view drew the current playback's clip time falling, null before it moved. */
  isDrawnMovingBack(livePath: string): boolean | null {
    const drawn = this.drawn.get(livePath);
    return drawn?.seeks === this.players.get(livePath)?.seeks ? (drawn?.isMovingBack ?? null) : null;
  }

  /** A view drew `time` of the playback `seeks` names. A view draws each frame, so no observer hears it. */
  drew(livePath: string, seeks: number, time: number): void {
    this.drawn.set(livePath, {
      seeks,
      time,
      isMovingBack: directionOf(this.drawn.get(livePath), seeks, time),
    });
  }

  /** A view drew the end of a clip that does not loop, which stops the playback `seeks` names there. */
  ended(livePath: string, seeks: number): void {
    const before = this.players.get(livePath);
    if (!before?.isPlaying || before.seeks !== seeks) return;
    this.set(livePath, { ...before, isPlaying: false, playhead: this.position(livePath) ?? before.playhead });
  }

  private set(livePath: string, state: PlaybackState): void {
    this.players.set(livePath, state);
    this.onMoved(livePath);
  }
}
