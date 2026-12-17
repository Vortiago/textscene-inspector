import { DEFAULT_ANIMATION_NAME } from '../../../godot/scene/animation.js';
import { heldResource } from '../../../godot/scene/resourceLiteral.js';
import { parseOptionalFloat, parseOptionalInt } from '../../../parser/valueParsers.js';
import { unquoteLiteral } from '../../../parser/utils.js';
import type { SpriteFramesAnimation } from './types.js';

type Animations = ReadonlyMap<string, SpriteFramesAnimation>;

/**
 * The name `set_sprite_frames` leaves on a sprite that held `name` (animated_sprite_2d.cpp:318-326).
 * @canonical The animation an AnimatedSprite2D or AnimatedSprite3D holds once a SpriteFrames is set
 */
export function animationAfterFrames(animations: ReadonlyMap<string, unknown>, name: string): string {
  return animations.has(name) ? name : (animations.keys().next().value ?? '');
}

/** An AnimatedSprite2D or AnimatedSprite3D as its setters leave it, write by write, before it plays. */
export class LoadingSprite {
  animation = DEFAULT_ANIMATION_NAME;
  frame = 0;
  progress = 0;
  /** Written only by setSpriteFrames, with the resource the frames came from. */
  private frames: Animations | null = null;
  private framesRef: string | undefined;

  /** An undefined `ref` is a null SpriteFrames (animated_sprite_2d.cpp:305-331, sprite_3d.cpp:1208). */
  setSpriteFrames(ref: string | undefined, frames: Animations | null): void {
    if (ref === this.framesRef) return;
    this.framesRef = ref;
    this.stop();
    this.frames = ref === undefined ? null : frames;
    if (this.frames) this.setAnimation(animationAfterFrames(this.frames, this.animation));
  }

  /** Loading plays nothing, so every branch that keeps frames resets to the first (`:553-581`). */
  setAnimation(name: string): void {
    if (name === this.animation) return;
    this.animation = this.frames ? name : '';
    this.stop();
  }

  /** `set_frame` at no playing speed (:343-345). */
  setFrame(frame: number): void {
    this.setFrameAndProgress(frame, 0);
  }

  setFrameProgress(progress: number): void {
    this.progress = progress;
  }

  /** `set_frame_and_progress` (:359-376). */
  setFrameAndProgress(frame: number, progress: number): void {
    if (!this.frames) return;
    const current = this.frames.get(this.animation);
    const endFrame = current ? Math.max(0, current.frames.length - 1) : 0;
    if (frame < 0) this.frame = 0;
    else if (current && frame > endFrame) this.frame = endFrame;
    else this.frame = frame;
    this.progress = progress;
  }

  /** `_stop_internal(true)` (:524-532). */
  private stop(): void {
    this.setFrameAndProgress(0, 0);
  }

  /** The current animation, undefined where the frames lack it or none are held. */
  clip(): SpriteFramesAnimation | undefined {
    return this.frames?.get(this.animation);
  }
}

/**
 * The sprite the texts leave, each held SpriteFrames resolved to `animations`.
 * @canonical Replay the sprite_frames, animation and frame texts of an animated sprite
 */
export function loadedSprite(
  texts: Iterable<readonly [property: string, text: string]>,
  animations: Animations | null
): LoadingSprite {
  const sprite = new LoadingSprite();
  for (const [property, text] of texts) {
    if (property === 'sprite_frames') sprite.setSpriteFrames(heldResource(text), animations);
    else if (property === 'animation') sprite.setAnimation(unquoteLiteral(text));
    else if (property === 'frame') sprite.setFrame(parseOptionalInt(text) ?? sprite.frame);
    else if (property === 'frame_progress')
      sprite.setFrameProgress(parseOptionalFloat(text) ?? sprite.progress);
  }
  return sprite;
}
