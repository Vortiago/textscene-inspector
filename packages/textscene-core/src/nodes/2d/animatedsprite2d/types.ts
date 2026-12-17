/** AnimatedSprite2D plays a SpriteFrames animation (extends Node2D). */

import type { Node2DProperties } from '../../base/node2d/types';
import type { Vector2 } from '../../../godot/math/vector';

export interface AnimatedSprite2DProperties extends Node2DProperties {
  /** A `SubResource("id")` or `ExtResource("id")` reference to the SpriteFrames. */
  sprite_frames?: string;
  /** Current animation name (the `&"name"` StringName, unwrapped). */
  animation?: string;
  /** Current frame index within the animation (default 0). */
  frame: number;
  /** Scales the frame rate of every animation. A negative scale plays backwards. */
  speed_scale: number;
  centered: boolean;
  offset: Vector2;
  flip_h: boolean;
  flip_v: boolean;
  // `modulate` is inherited from Node2DProperties.
}
