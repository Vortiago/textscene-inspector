import type { EnumValue } from '../../../godot/classdb/enumNames';
import type { BackBufferCopyMode } from '../../../godot/scene/canvasNodes';
import type { Rect2 } from '../../../godot/math/rect2';
import type { Node2DProperties } from '../../base/node2d/types';

export interface BackBufferCopyProperties extends Node2DProperties {
  copy_mode: EnumValue<typeof BackBufferCopyMode>;
  /** The rect the rect mode copies, which Godot reads as target pixels, not transformed. */
  rect: Rect2;
}
