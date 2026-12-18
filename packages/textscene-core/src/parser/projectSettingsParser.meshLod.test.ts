import { describe, expect, it } from 'vitest';
import { projectMeshLodThreshold, projectScaling3dScale } from './projectSettingsParser';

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

describe('projectScaling3dScale', () => {
  it('reads rendering/scaling_3d/scale', () => {
    expect(projectScaling3dScale({ 'rendering/scaling_3d/scale': '0.5' })).toBe(0.5);
  });

  it('is 1 when nothing sets it', () => {
    expect(projectScaling3dScale(null)).toBe(1);
  });
});
