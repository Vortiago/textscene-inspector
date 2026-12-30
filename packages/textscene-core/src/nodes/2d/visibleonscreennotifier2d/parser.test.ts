import { describe, expect, it } from 'vitest';
import { heading } from '../../../parser/testing/parserKit';
import { parseNode2D } from '../../base/node2d/parser';
import { parseVisibleOnScreenNotifier2D } from './parser';

const HEADING = heading('VisibleOnScreenNotifier2D', { name: 'Notifier' });
const parse = (properties: Record<string, string>) => parseVisibleOnScreenNotifier2D(HEADING, properties);

describe('parseVisibleOnScreenNotifier2D', () => {
  it('reads rect as written, with a negative size', () => {
    expect(parse({ rect: 'Rect2(1, 2, -15, 4)' }).rect).toEqual({ x: 1, y: 2, w: -15, h: 4 });
  });

  it.each([
    ['no rect', {}],
    ['a malformed rect (error case)', { rect: 'Rect2(bad)' }],
  ])("keeps Godot's 20 px square about the origin for %s", (_case, properties) => {
    expect(parse(properties).rect).toEqual({ x: -10, y: -10, w: 20, h: 20 });
  });

  it.each([
    [true, {}],
    [true, { show_rect: 'true' }],
    [false, { show_rect: 'false' }],
  ])('reads show_rect as %s from %o', (isShown, properties) => {
    expect(parse(properties).show_rect).toBe(isShown);
  });

  it('keeps the Node2D fields', () => {
    const properties = { position: 'Vector2(3, 4)', modulate: 'Color(1, 0, 0, 1)' };
    const { rect: _rect, show_rect: _showRect, ...base } = parse(properties);
    expect(base).toEqual(parseNode2D(HEADING, properties));
  });
});
