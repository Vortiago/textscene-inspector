import { describe, expect, it } from 'vitest';
import { isImportStepName } from './importSteps';

describe('isImportStepName', () => {
  it('knows the mesh LOD step', () => {
    expect(isImportStepName('mesh-lods')).toBe(true);
  });

  it('leaves the worker jobs out', () => {
    expect(isImportStepName('occluder-bvh')).toBe(false);
  });

  it('reads no inherited name', () => {
    expect(isImportStepName('toString')).toBe(false);
  });
});
