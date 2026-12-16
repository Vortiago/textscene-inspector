import { describe, expect, it } from 'vitest';
import { castTargetLine } from './castTarget';

describe('castTargetLine', () => {
  it('writes the two ends the Godot vertex pair holds', () => {
    expect(castTargetLine({ x: 0, y: -3, z: 2 })).toEqual(new Float32Array([0, 0, 0, 0, -3, 2]));
  });

  it('gives null at the zero target, so the gizmo mounts no line object', () => {
    expect(castTargetLine({ x: 0, y: 0, z: 0 })).toBeNull();
  });
});
