/** BackBufferCopy: a Node2D that copies a rect of the canvas, or all of it, into the back buffer. */

import type { Rect2 } from '../../../godot/math/rect2';
import type { Node2DProperties } from '../../base/node2d/types';

export interface BackBufferCopyProperties extends Node2DProperties {
  /** `BackBufferCopy::CopyMode`: disabled, a rect, or the whole viewport. */
  copy_mode: number;
  /** The rect the rect mode copies, which Godot reads as target pixels, not transformed. */
  rect: Rect2;
}
