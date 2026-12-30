import type { Rect2 } from '../../../godot/math/rect2.js';
import { BACK_BUFFER_COPY_DEFAULT_RECT } from '../../../godot/scene/canvasNodes.js';
import { rect2Or } from '../../../parser/valueParsers.js';

export function parseBackBufferCopyRect(text: string | undefined): Rect2 {
  return rect2Or(text, BACK_BUFFER_COPY_DEFAULT_RECT, 'rect');
}
