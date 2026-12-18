import { describe, expect, it } from 'vitest';
import { projectOcclusionCulling } from './projectSettingsParser';

describe('projectOcclusionCulling', () => {
  it('is off when nothing sets it (scene_tree.cpp:2100)', () => {
    expect(projectOcclusionCulling(null).isEnabled).toBe(false);
  });

  it('reads rendering/occlusion_culling/use_occlusion_culling', () => {
    const settings = { 'rendering/occlusion_culling/use_occlusion_culling': 'true' };
    expect(projectOcclusionCulling(settings).isEnabled).toBe(true);
  });

  it('gives each thread 512 rays and jitters the rays when nothing sets them (rendering_server.cpp:3807)', () => {
    expect(projectOcclusionCulling(null)).toMatchObject({ raysPerThread: 512, isJittered: true });
  });

  it('reads the rays per thread and the jitter', () => {
    const settings = {
      'rendering/occlusion_culling/occlusion_rays_per_thread': '64',
      'rendering/occlusion_culling/jitter_projection': 'false',
    };
    expect(projectOcclusionCulling(settings)).toMatchObject({ raysPerThread: 64, isJittered: false });
  });
});
