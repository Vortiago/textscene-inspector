import type { Rect2 } from '../../../godot/math/rect2.js';
import { rect2Or } from '../../../parser/valueParsers.js';

/** `rect` as text, at the default of back_buffer_copy.h:46 when absent. */
export function parseBackBufferCopyRect(text: string | undefined): Rect2 {
  return rect2Or(text, { x: -100, y: -100, w: 200, h: 200 }, 'rect');
}
