import { describe, expect, it } from 'vitest';
import { nodeReference } from '../../resources/reading/scopedReference';
import { NO_RESOURCES, type SceneResources } from '../SceneResourcesContext';
import { GODOT_DEFAULT_SOURCE, type SurfaceShaderSource } from '../spatialShader/surfaceShader';
import { materialDrawOrder } from './materialDrawOrder';

const withRanks: SceneResources = {
  ...NO_RESOURCES,
  materialRanks: new Map([['::Red', { shaderRank: 2, materialRank: 3 }]]),
};

const standard = (properties: Record<string, string> = {}): SurfaceShaderSource => ({
  baseMaterial: { materialClass: 'StandardMaterial3D', address: null, properties, resources: {} },
});

describe('materialDrawOrder', () => {
  it('reads the ranks the scene gives the material and the priority the material writes', () => {
    const red = nodeReference('SubResource("Red")', withRanks);

    expect(materialDrawOrder(red, standard({ render_priority: '-4' }))).toEqual({
      priority: -4,
      shaderRank: 2,
      materialRank: 3,
    });
  });

  it('has no rank for a material the scene does not rank', () => {
    const other = nodeReference('SubResource("Other")', withRanks);

    expect(materialDrawOrder(other, standard())).toEqual({ priority: 0, shaderRank: 0, materialRank: 0 });
  });

  it('has no rank for a scene with no walk', () => {
    const red = nodeReference('SubResource("Red")', NO_RESOURCES);

    expect(materialDrawOrder(red, standard()).materialRank).toBe(0);
  });

  it('has no rank and priority 0 for a surface with no material', () => {
    expect(materialDrawOrder(undefined, GODOT_DEFAULT_SOURCE)).toEqual({
      priority: 0,
      shaderRank: 0,
      materialRank: 0,
    });
  });
});
