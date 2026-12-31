import { describe, expect, it } from 'vitest';
import { heading } from '../../../parser/testing/parserKit';
import { parseVisualInstance3D } from '../visualinstance3d/parser';
import { parseRootMotionView } from './parser';

const HEADING = heading('RootMotionView', { name: 'View' });
const parse = (properties: Record<string, string>) => parseRootMotionView(HEADING, properties);

describe('parseRootMotionView', () => {
  it('reads the look of the grid', () => {
    const { radius, cell_size, color } = parse({
      radius: '4',
      cell_size: '0.5',
      color: 'Color(1, 0.25, 0, 0.5)',
    });
    expect({ radius, cell_size, color }).toEqual({
      radius: 4,
      cell_size: 0.5,
      color: { r: 1, g: 0.25, b: 0, a: 0.5 },
    });
  });

  it.each([
    ['nothing authored', {}],
    ['malformed values (error case)', { radius: 'wide', cell_size: 'x', color: 'Color(bad)' }],
  ])("keeps Godot's look for %s", (_case, properties) => {
    const { radius, cell_size, color } = parse(properties);
    expect({ radius, cell_size, color }).toEqual({
      radius: 10,
      cell_size: 1,
      color: { r: 0.5, g: 0.5, b: 1, a: 1 },
    });
  });

  it('stores the colour in single precision', () => {
    expect(parse({ color: 'Color(0.1, 0, 0, 1)' }).color.r).toBe(Math.fround(0.1));
  });

  it('keeps the VisualInstance3D fields', () => {
    const properties = { layers: '2', transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)' };
    const { radius: _radius, cell_size: _cellSize, color: _color, ...base } = parse(properties);
    expect(base).toEqual(parseVisualInstance3D(HEADING, properties));
  });
});
