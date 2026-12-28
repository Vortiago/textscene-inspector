import { describe, expect, it } from 'vitest';
import { oneBackendBuilds } from '../generatedShader.testkit.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { shadowCasterOf } from '../pipeline/shadowCasters.js';
import { emitTemplateStage, programResources } from '../template/emitTemplate.js';
import { parseTemplateStage } from '../template/parseTemplate.js';
import { preprocess } from '../template/preprocess.js';
import { defineWhile } from '../template/specialisation.js';
import { stageLinesOf } from '../template/stages.js';
import { BoundNodeMaterial } from '../uniforms/boundMaterial.js';
import { materialCodeKey } from '../uniforms/programKey.js';
import { specialiseCluster } from './sceneElements.js';
import { frameOf } from './sceneFeatures.testkit.js';
import { specialiseSpatial } from './spatialBindings.js';
import { BARE } from './textureUnitFit.testkit.js';
import { disposeSpatial, transpileSpatial } from './transpileSpatial.js';

const DEPTH = `
layout(location = 0) out vec4 color;
layout(constant_id = 0) const bool colour_only = false;
#ifdef USE_SCALE
layout(constant_id = 1) const uint scale = 3u;
void main() { color = vec4(float(scale)); }
#else
void main() { color = vec4(0.0); }
#endif
`;

describe('specialisations of a pass with fixed light loops', () => {
  it.each([
    ['on the first draw', true],
    ['after a define changes', false],
  ] as const)('keys and emits a constant first declared %s', (_when, enabled) => {
    const resources = programResources();
    const { uniforms } = resources;
    uniforms.specialisation('use_scale', 'bool', enabled);
    const specialisations = uniforms.specialisationsExcept(new Set(['colour_only']));
    const source = { file: 'depth.glsl', text: DEPTH };
    const material = new BoundNodeMaterial({ parameters: [], source, specialisations });
    material.codeKey = materialCodeKey(source.text, null, [], 'depth');
    material.stageWith((draw) => {
      const defines = defineWhile(specialisations, 'use_scale', 'USE_SCALE');
      const lines = stageLinesOf(defines + DEPTH, source.file);
      const stage = parseTemplateStage('fragment', preprocess(lines));
      const output = { name: 'color', type: 'vec4' };
      draw.fragmentNode = emitTemplateStage(stage, new Map(), output, resources).result;
    });
    expect(specialisations.has('scale')).toBe(enabled);
    uniforms.specialisations.get('use_scale')!.value = true;
    const build = oneBackendBuilds();
    expect(build(material).fragment).toMatch(/vec4\(\s*3\.0\s*\)/);
    const version = material.version;
    const key = material.customProgramCacheKey();
    uniforms.specialisations.get('colour_only')!.value = true;
    expect(material.version).toBe(version);
    expect(material.customProgramCacheKey()).toBe(key);
    const scale = uniforms.specialisations.get('scale')!;
    scale.value = 64;
    expect(material.version).toBe(version + 1);
    expect(material.customProgramCacheKey()).not.toBe(key);
    expect(build(material).fragment).toMatch(/vec4\(\s*64\.0\s*\)/);
    material.dispose();
    expect(scale.readers.size).toBe(0);
  });

  it('keeps shared constants on Mobile, normal and roughness, and paraboloid shadow draws', () => {
    const source = 'shader_type spatial; void vertex() { VERTEX.x *= 2.0; }';
    const forward = transpileSpatial(source);
    const mobile = transpileSpatial(source, { renderingMethod: 'mobile' });
    const fixed = [
      mobile.material,
      normalRoughnessDrawOf(forward.material)!.material,
      shadowCasterOf(forward.material, { atlasColour: 'bytes', paraboloidSide: 1, usesPancake: false })!,
    ];
    const programs = () =>
      fixed.map((material) => ({ version: material.version, key: material.customProgramCacheKey() }));
    const before = programs();
    const colourVersion = forward.material.version;
    const render = { ...BARE, holdsAtMostOneSun: true, heldLights: { omni: false, spot: false } };
    for (const spatial of [forward, mobile]) {
      specialiseSpatial(spatial, render);
      specialiseCluster(spatial, frameOf({ fitsClusterMasks: true }));
    }
    expect(forward.material.version).toBe(colourVersion + 3);
    expect(programs()).toEqual(before);
    for (const spatial of [forward, mobile])
      specialiseSpatial(spatial, { ...render, drawsDirectionalSoftShadows: true });
    programs().forEach(({ version, key }, index) => {
      expect(version).toBe(before[index]!.version + 1);
      expect(key).not.toBe(before[index]!.key);
    });
    disposeSpatial(forward);
    disposeSpatial(mobile);
  });
});
