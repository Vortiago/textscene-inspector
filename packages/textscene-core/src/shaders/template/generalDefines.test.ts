import { describe, expect, it } from 'vitest';
import { generalDefinesOf } from './generalDefines.js';

const FORCED = { isVertexShadingForced: true, hasSpecularOcclusion: false };
const SCENE_TEMPLATES = [
  'forward_clustered/scene_forward_clustered.glsl',
  'forward_mobile/scene_forward_mobile.glsl',
  'gles3/scene.glsl',
];

describe('generalDefinesOf', () => {
  it.each(SCENE_TEMPLATES)('puts the project shading settings in the general defines of %s', (file) => {
    expect(generalDefinesOf(file, FORCED)).toContain('#define USE_VERTEX_LIGHTING\n');
    expect(generalDefinesOf(file, FORCED)).toContain('#define SPECULAR_OCCLUSION_DISABLED\n');
  });

  it.each(SCENE_TEMPLATES)('leaves both out of %s at the default project settings', (file) => {
    expect(generalDefinesOf(file)).not.toMatch(/USE_VERTEX_LIGHTING|SPECULAR_OCCLUSION_DISABLED/);
  });

  it('gives a template outside the scene the same defines in every project', () => {
    expect(generalDefinesOf('environment/sky.glsl', FORCED)).toBe(generalDefinesOf('environment/sky.glsl'));
  });

  it('reads the sky radiance of the fog process as the scene does, an octmap array', () => {
    expect(generalDefinesOf('environment/volumetric_fog_process.glsl')).toContain(
      '#define USE_RADIANCE_OCTMAP_ARRAY\n'
    );
  });
});
