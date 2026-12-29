import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseCast2D } from './parseCast2D';

const parse = (properties: Record<string, string>) => parseCast2D(heading('RayCast2D'), properties);

describe('parseCast2D', () => {
  it('parses the target, the enabled flag and the transform (happy path)', () => {
    const properties = parse({
      target_position: 'Vector2(-60, 30.5)',
      enabled: 'false',
      position: 'Vector2(4, 5)',
    });

    expect(properties).toMatchObject({
      target_position: { x: -60, y: 30.5 },
      enabled: false,
      position: { x: 4, y: 5 },
    });
  });

  it('starts enabled with a target 50 px down (edge case)', () => {
    expect(parse({})).toMatchObject({ target_position: { x: 0, y: 50 }, enabled: true });
  });

  it('keeps the default for a target it cannot read (error path)', () => {
    expect(parse({ target_position: 'Vector2(bad)' }).target_position).toEqual({ x: 0, y: 50 });
  });
});
