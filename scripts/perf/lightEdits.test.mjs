import { describe, expect, it } from 'vitest';
import { lightEdits } from './lightEdits.mjs';

describe('the WebGL edit workload', () => {
  it('exercises the same number of writes on every default run', () => {
    const { fixture, edits } = lightEdits([]);
    expect(fixture).toBe('unit-spatial-shader-omni-spot.tscn');
    expect(edits.map((edit) => edit.property)).toEqual([
      'light_energy',
      'spot_angle',
      'light_size',
      'light_cull_mask',
      'visible',
    ]);
  });

  it('takes scene paths and the same Variant text as ref:diff', () => {
    expect(
      lightEdits([
        'scenes/fixtures/unit-box-mesh.tscn',
        '--set',
        'Room/Box:position=Vector3(1, 0, 0)',
        '--set',
        'Room/Box:name="a=b"',
      ])
    ).toEqual({
      fixture: 'unit-box-mesh.tscn',
      edits: [
        { path: 'Room/Box', property: 'position', text: 'Vector3(1, 0, 0)' },
        { path: 'Room/Box', property: 'name', text: '"a=b"' },
      ],
    });
  });

  it.each([['x.tscn'], ['x.tscn', '--set'], ['x.tscn', '--set', 'bad'], ['x.tscn', '--view', 'light']])(
    'requires a scene and a complete write for each custom edit (%s)',
    (...args) => expect(() => lightEdits(args)).toThrow(/--set/)
  );
});
