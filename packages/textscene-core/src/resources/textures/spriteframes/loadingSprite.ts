import { DEFAULT_ANIMATION_NAME } from '../../../godot/scene/animation.js';
import { heldResource } from '../../../godot/scene/resourceLiteral.js';
import { parseOptionalFloat } from '../../../parser/valueParsers.js';
import { unquoteLiteral } from '../../../parser/utils.js';
import type { SpriteFramesAnimation } from './types.js';

export type Animations = ReadonlyMap<string, SpriteFramesAnimation>;

/**
 * The name `set_sprite_frames` leaves on a sprite that held `name` (animated_sprite_2d.cpp:318-326).
 * @canonical The animation an AnimatedSprite2D or AnimatedSprite3D holds once a SpriteFrames is set
 */
export function animationAfterFrames(animations: ReadonlyMap<string, unknown>, name: string): string {
  return animations.has(name) ? name : (animations.keys().next().value ?? '');
}

/** The part of an animation that a sprite reads before it plays. */
interface Clip {
  readonly frames: readonly unknown[];
}

/** An AnimatedSprite2D or AnimatedSprite3D as its setters leave it, write by write, before it plays. */
export class LoadingSprite<HeldClip extends Clip = SpriteFramesAnimation> {
  animation = DEFAULT_ANIMATION_NAME;
  frame = 0;
  progress = 0;
  /** Written only by setSpriteFrames, with the resource the frames came from. */
  private frames: ReadonlyMap<string, HeldClip> | null = null;
  private framesRef: string | undefined;

  /** An undefined `ref` is a null SpriteFrames (animated_sprite_2d.cpp:305-331, sprite_3d.cpp:1208). */
  setSpriteFrames(ref: string | undefined, frames: ReadonlyMap<string, HeldClip> | null): void {
    if (ref === this.framesRef) return;
    this.framesRef = ref;
    this.stop();
    this.frames = ref === undefined ? null : frames;
    if (this.frames) this.setAnimation(animationAfterFrames(this.frames, this.animation));
  }

  /** Loading plays nothing, so every branch resets to the first frame (animated_sprite_2d.cpp:553-581). */
  setAnimation(name: string): void {
    if (name === this.animation) return;
    this.animation = this.frames ? name : '';
    this.stop();
  }

  /** `set_frame` at no playing speed (animated_sprite_2d.cpp:343-345). */
  setFrame(frame: number): void {
    this.setFrameAndProgress(Math.trunc(frame), 0);
  }

  setFrameProgress(progress: number): void {
    this.progress = progress;
  }

  /** `set_frame_and_progress` (animated_sprite_2d.cpp:359-376). */
  setFrameAndProgress(frame: number, progress: number): void {
    if (!this.frames) return;
    const current = this.frames.get(this.animation);
    const endFrame = current ? Math.max(0, current.frames.length - 1) : 0;
    if (frame < 0) this.frame = 0;
    else if (current && frame > endFrame) this.frame = endFrame;
    else this.frame = frame;
    this.progress = progress;
  }

  /** `_stop_internal(true)` (animated_sprite_2d.cpp:524-532). */
  private stop(): void {
    this.setFrameAndProgress(0, 0);
  }

  /** The current animation, undefined where the frames lack it or none are held. */
  clip(): HeldClip | undefined {
    return this.frames?.get(this.animation);
  }
}

/** How a replay reads one write's value: a file's text, or a call's Variant. */
export interface SpriteWriteReading<Value> {
  /** The SpriteFrames a `sprite_frames` value names, undefined for null. */
  resourceRef(value: Value): string | undefined;
  name(value: Value): string;
  number(value: Value, fallback: number): number;
}

/**
 * The sprite the writes leave, in the order the setters run, each SpriteFrames from `framesAt`.
 * @canonical Replay the sprite_frames, animation and frame writes of an animated sprite
 */
export function replayedSprite<Value, HeldClip extends Clip>(
  writes: Iterable<readonly [property: string, value: Value]>,
  reading: SpriteWriteReading<Value>,
  framesAt: (ref: string) => ReadonlyMap<string, HeldClip> | null
): LoadingSprite<HeldClip> {
  const sprite = new LoadingSprite<HeldClip>();
  for (const [property, value] of writes) {
    if (property === 'sprite_frames') {
      const ref = reading.resourceRef(value);
      sprite.setSpriteFrames(ref, ref === undefined ? null : framesAt(ref));
    } else if (property === 'animation') sprite.setAnimation(reading.name(value));
    else if (property === 'frame') sprite.setFrame(reading.number(value, sprite.frame));
    else if (property === 'frame_progress') sprite.setFrameProgress(reading.number(value, sprite.progress));
  }
  return sprite;
}

const TEXT_READING: SpriteWriteReading<string> = {
  resourceRef: heldResource,
  name: unquoteLiteral,
  number: (text, fallback) => parseOptionalFloat(text) ?? fallback,
};

/**
 * The sprite the texts leave, each SpriteFrames from `framesAt` by its reference text.
 * @canonical Replay the sprite_frames, animation and frame texts of an animated sprite
 */
export function loadedSprite<HeldClip extends Clip>(
  texts: Iterable<readonly [property: string, text: string]>,
  framesAt: (ref: string) => ReadonlyMap<string, HeldClip> | null
): LoadingSprite<HeldClip> {
  return replayedSprite(texts, TEXT_READING, framesAt);
}
