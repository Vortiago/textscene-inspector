/** One parsed SpriteFrames animation: ordered frames plus playback timing. */
export interface SpriteFramesAnimation<Frame = unknown> {
  name: string;
  /** `null` for a blank frame, which keeps its slot (sprite_frames.cpp:184, :222). */
  frames: (Frame | null)[];
  /** Per-frame duration multipliers, parallel to `frames` (Godot default 1.0). */
  durations: number[];
  /** Playback rate in frames/second (`speed`; Godot default 5). */
  fps: number;
  /** Whether the animation loops (Godot default true). */
  loop: boolean;
}

/** A decoded SpriteFrames resource with its animations by name. */
export interface SpriteFramesData<Frame = unknown> {
  /** Animation name to its parsed frames and timing. */
  animations: Map<string, SpriteFramesAnimation<Frame>>;
  /** False for the constructor's default animation, and for a list that holds none. */
  hasAuthoredAnimations: boolean;
}
