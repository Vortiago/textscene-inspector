import type { MirroredPlayback } from './playbackMirror.js';

export interface PlaybackState {
  /** The animation `play` assigned, which the player draws while it plays or holds. */
  readonly animation: string;
  readonly isPlaying: boolean;
  /** The clip time in seconds where a view sets the playhead when `seeks` moves. */
  readonly playhead: number;
  /** The clip time of the pose `AnimationPlayer::stop(true)` keeps drawn, null where none is kept. */
  readonly keptPose: number | null;
  /** Moves with each call that sets the playhead, so a view sets it to `playhead`. */
  readonly seeks: number;
  /** The `seeks` of the last call that draws a pose. The calls after it left that pose where it was drawn. */
  readonly poseSeek: number;
  /** The `custom_speed` of the last `play`, on top of the node's `speed_scale`. Negative plays backwards. */
  readonly speed: number;
  /** `playback.current.from` of an AnimationPlayer: a play set it, and a stop cleared it. */
  readonly hasCurrent: boolean;
}

/** A playback a call leaves, before the scene counts its seek. */
export type PlaybackMove = Omit<PlaybackState, 'seeks' | 'poseSeek'>;

interface DrawnTime {
  readonly seeks: number;
  readonly time: number;
}

/** Written only by `nextSeek`: shared, so a player kept across texts, scenes or transports sees each seek. */
let lastSeek = 0;

/** A seek number no scene call or view transport has used. */
export function nextSeek(): number {
  return ++lastSeek;
}

/** What the calls leave on each player. The view moves the playhead, so the scene keeps no clock. */
export class ScenePlayback {
  /** By live path. Written only by `seek`, `update`, `keepPose`, `ended`, `mirror` and `reset`. */
  private readonly players = new Map<string, PlaybackState>();
  /** Written only by `drew` and `reset`: the clip time of each player, and the playback it is of. */
  private readonly drawn = new Map<string, DrawnTime>();
  /** Written only by `drew`, `straighten` and `reset`: the players a ping-pong end turned. */
  private readonly turned = new Set<string>();
  /** Written only by `mirror` and `reset`: this side's seek for the last seek the drawing scene sent. */
  private readonly mirroredSeeks = new Map<string, { drawing: number; own: number }>();

  constructor(private readonly onMoved: (livePath: string) => void) {}

  /** A new text frees every node. */
  reset(): void {
    this.players.clear();
    this.drawn.clear();
    this.turned.clear();
    this.mirroredSeeks.clear();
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
    const seeks = nextSeek();
    this.set(livePath, { ...move, seeks, poseSeek: seeks });
  }

  /** A call that leaves the playhead where the view draws it, such as a new speed. */
  update(livePath: string, state: PlaybackState): void {
    this.set(livePath, state);
  }

  /** A seek that writes no track: a view draws its pose only where it stands elsewhere. */
  keepPose(livePath: string, move: PlaybackMove): void {
    this.set(livePath, { ...move, seeks: nextSeek(), poseSeek: this.of(livePath)?.poseSeek ?? 0 });
  }

  /** Whether a ping-pong end turned the playback, which then runs against its speed. */
  isTurned(livePath: string): boolean {
    return this.turned.has(livePath);
  }

  /** A play or a stop runs at its own speed again (animation_player.cpp:509, :802). */
  straighten(livePath: string): void {
    this.turned.delete(livePath);
  }

  /** A view drew `time` of the playback `seeks` names. A view draws each frame, so no observer hears it. */
  drew(livePath: string, drawn: DrawnTime, isTurned: boolean): void {
    this.drawn.set(livePath, drawn);
    if (isTurned) this.turned.add(livePath);
    else this.turned.delete(livePath);
  }

  /** A view drew the end of a clip that does not loop, which stops the playback `seeks` names there. */
  ended(livePath: string, seeks: number): void {
    const before = this.players.get(livePath);
    if (!before?.isPlaying || before.seeks !== seeks) return;
    this.set(livePath, { ...before, isPlaying: false, playhead: this.position(livePath) ?? before.playhead });
  }

  /** Takes the playback the drawing scene holds. Its seeks are another thread's, so each gets one of ours. */
  mirror(livePath: string, { state, position, isTurned }: MirroredPlayback): void {
    const known = this.mirroredSeeks.get(livePath);
    const seeks = known?.drawing === state.seeks ? known.own : nextSeek();
    const hasPose = known !== undefined && known.drawing >= state.poseSeek;
    const poseSeek = hasPose ? this.of(livePath)!.poseSeek : seeks;
    this.mirroredSeeks.set(livePath, { drawing: state.seeks, own: seeks });
    this.players.set(livePath, { ...state, seeks, poseSeek });
    this.drew(livePath, { seeks, time: position }, isTurned);
  }

  private set(livePath: string, state: PlaybackState): void {
    this.players.set(livePath, state);
    this.onMoved(livePath);
  }
}
