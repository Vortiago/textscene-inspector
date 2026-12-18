import { describe, expect, it } from 'vitest';
import { projectMeshLodThreshold, projectLodScaling3dScale } from './projectSettingsParser';

describe('projectMeshLodThreshold', () => {
  it('reads rendering/mesh_lod/lod_change/threshold_pixels', () => {
    expect(projectMeshLodThreshold({ 'rendering/mesh_lod/lod_change/threshold_pixels': '4.5' })).toBe(4.5);
  });

  it('is 1 when nothing sets it (scene_tree.cpp:2103)', () => {
    expect(projectMeshLodThreshold(null)).toBe(1);
  });

  it('is 1 for a malformed value', () => {
    expect(projectMeshLodThreshold({ 'rendering/mesh_lod/lod_change/threshold_pixels': 'many' })).toBe(1);
  });
});

describe('projectLodScaling3dScale', () => {
  it('reads rendering/scaling_3d/scale', () => {
    expect(projectLodScaling3dScale({ 'rendering/scaling_3d/scale': '0.5' })).toBe(0.5);
  });

  it('is 1 when nothing sets it', () => {
    expect(projectLodScaling3dScale(null)).toBe(1);
  });

  it('is 1 under the Compatibility renderer, whose LOD pick reads no 3D scale (rasterizer_scene_gles3.cpp:2345)', () => {
    const settings = {
      'rendering/scaling_3d/scale': '0.5',
      'rendering/renderer/rendering_method': 'gl_compatibility',
    };

    expect(projectLodScaling3dScale(settings)).toBe(1);
  });
});
