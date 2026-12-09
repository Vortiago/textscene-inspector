import type { Rect2 } from '../../../godot/math/rect2.js';
import { parseOptionalRect2 } from '../../../parser/valueParsers.js';

/** `rect` as text, at the default of back_buffer_copy.h:46 when absent. */
export function parseBackBufferCopyRect(text: string | undefined): Rect2 {
  const rect = parseOptionalRect2(text);
  return rect
    ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
    : { x: -100, y: -100, w: 200, h: 200 };
}

/** back_buffer_copy.cpp:49-55. */
export function backBufferCopyEditRect(raw: Readonly<Record<string, string>>): Rect2 {
  return parseBackBufferCopyRect(raw.rect);
}
