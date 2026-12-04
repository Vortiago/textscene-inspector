import { describe, expect, it } from 'vitest';
import { CurveTextureMode } from '../../../godot/scene/curveTexture';
import { texture2DSizeAtLoad } from './sizeAtLoad';

describe('texture2DSizeAtLoad', () => {
  it('reports a CurveTexture as one row of its width', () => {
    const texture = {
      form: 'curve',
      texture: { width: 64, mode: CurveTextureMode.RGB },
      curve: null,
    } as const;

    expect(texture2DSizeAtLoad(texture)).toEqual({ x: 64, y: 1 });
  });

  it('reports a CurveXYZTexture as one row of its width', () => {
    expect(texture2DSizeAtLoad({ form: 'curveXYZ', width: 128, curves: [null, null, null] })).toEqual({
      x: 128,
      y: 1,
    });
  });

  it('reports a GradientTexture1D as one row of its width', () => {
    const texture = { form: 'gradient1D', texture: { width: 32, useHdr: false }, gradient: null } as const;

    expect(texture2DSizeAtLoad(texture)).toEqual({ x: 32, y: 1 });
  });
});
