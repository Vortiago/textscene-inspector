import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseShapeCast2D } from './parser';

const parse = (properties: Record<string, string>) => parseShapeCast2D(heading('ShapeCast2D'), properties);

describe('parseShapeCast2D', () => {
  it('parses the shape beside what every cast has (happy path)', () => {
    expect(parse({ shape: 'SubResource("Circle")', enabled: 'false' })).toMatchObject({
      shape: 'SubResource("Circle")',
      enabled: false,
      target_position: { x: 0, y: 50 },
    });
  });

  it('has no shape until the scene gives one (edge case)', () => {
    expect(parse({}).shape).toBeUndefined();
  });

  it('keeps the default target for one it cannot read (error path)', () => {
    expect(parse({ target_position: 'Vector2(1)' }).target_position).toEqual({ x: 0, y: 50 });
  });
});
