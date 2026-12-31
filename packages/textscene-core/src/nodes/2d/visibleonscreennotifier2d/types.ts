import type { Rect2 } from '../../../godot/math/rect2';
import type { Node2DProperties } from '../../base/node2d/types';

export interface VisibleOnScreenNotifier2DProperties extends Node2DProperties {
  /** The area the notifier watches, in its local space. Its size can be negative. */
  rect: Rect2;
  show_rect: boolean;
}
