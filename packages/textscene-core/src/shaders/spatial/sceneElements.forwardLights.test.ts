import { NodeFrame } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { VolumetricFogProcess } from '../fog/volumetric/volumetricFogProcess.js';
import { oneBackendBuilds, sampledTextures } from '../generatedShader.testkit.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { separateSpecularDrawOf } from '../pipeline/separateSpecularDraws.js';
import { shadowCasterOf } from '../pipeline/shadowCasters.js';
import { RowBlock } from '../template/rowBlock.js';
import { ClusterLayout } from '../template/clusterTemplate.js';
import { FrameRowStore } from '../template/rowStore.js';
import { lightAt } from './positionalLights.testkit.js';
import { bindSceneElements, showSceneElements, specialiseCluster } from './sceneElements.js';
import { frameOf, SUN, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { beforeEachDraw, specialiseSpatial, writeSpatialBindings } from './spatialBindings.js';
import { BARE, LIT_BUILDS_TIMEOUT_MS } from './textureUnitFit.testkit.js';
import { disposeSpatial, transpileSpatial } from './transpileSpatial.js';

const LIT = 'shader_type spatial;\nvoid fragment() { ALBEDO = vec3(0.6); }';
const EMPTY = { ...BARE, heldLights: { omni: false, spot: false } };

// Each cluster walk clears the bit it visits. This test enables only the light lists.
function maskWalks(stage: string): number {
  return stage.match(/&\s*\(*\s*~\s*\(\s*1u\s*<</g)?.length ?? 0;
}

describe('the Forward+ cluster layout', () => {
  const lights = Array.from({ length: 33 }, () => lightAt(0, 0, -5));
  const small = frameOf({ fitsClusterMasks: true, positionalLights: lights.slice(0, 32) });

  it.each([false, true])('reads the layout from a late draw with an earlier light hook = %s', (early) => {
    const spatial = transpileSpatial(LIT);
    const frame = new NodeFrame();
    frame.camera = small.camera;
    frame.material = spatial.material;
    let current = small;
    if (early) spatial.material.onBeforeProgram = () => specialiseSpatial(spatial, BARE);
    beforeEachDraw(spatial, () => writeSpatialBindings(spatial, current));
    const key = () => spatial.material.customProgramCacheKey();
    const first = key();
    const version = spatial.material.version;
    const lists = { ...small, positionalLights: lights };
    for (const view of [small, lists, small]) {
      current = view;
      frame.renderId++;
      spatial.drawHooks.run(frame);
      const words = spatial.uniforms.get('implementation_data_block.data.max_cluster_element_count_div_32')!;
      const count = 'value' in words && words.value;
      if (view === small) expect(count).toBe(0);
      else expect(count).toBeGreaterThan(0);
      expect(key()).toBe(first);
      expect(spatial.material.version).toBe(version);
    }
    disposeSpatial(spatial);
  });

  it.each(['vertex', 'fragment'] as const)(
    'walks both lists without fetching and clipping ranges in the packed %s stage',
    (stage) => {
      const source = stage === 'vertex' ? 'shader_type spatial; render_mode vertex_lighting;' : LIT;
      const spatial = transpileSpatial(source);
      const build = oneBackendBuilds();
      const readsRanges = () => {
        const shader = build(spatial.material)[stage];
        expect(maskWalks(shader)).toBe(2);
        // Three can share a single fetch function between all four reads in the full layout.
        return /cluster_get_(?:item_range|range_clip_mask)\s*\(/.test(shader);
      };
      expect(readsRanges()).toBe(true);
      specialiseCluster(spatial, small);
      expect(readsRanges()).toBe(false);
      bindSceneElements(spatial, { ...small, positionalLights: lights });
      expect(readsRanges()).toBe(true);
      disposeSpatial(spatial);
    },
    LIT_BUILDS_TIMEOUT_MS
  );

  it('keys a shared material for the layout of the next draw, including a return from another camera', () => {
    const spatial = transpileSpatial(LIT);
    const key = () => spatial.material.customProgramCacheKey();
    const full = key();
    const other = frameOf({ fitsClusterMasks: false, positionalLights: lights });
    specialiseCluster(spatial, small);
    const compact = key();
    expect(compact).not.toBe(full);
    const version = spatial.material.version;
    bindSceneElements(spatial, small);
    bindSceneElements(spatial, { ...small, positionalLights: [] });
    expect(spatial.material.version).toBe(version);
    specialiseCluster(spatial, other);
    expect(key()).toBe(full);
    bindSceneElements(spatial, other);
    expect(key()).toBe(full);
    bindSceneElements(spatial, small);
    expect(key()).toBe(compact);
    specialiseCluster(spatial);
    expect(key()).toBe(full);
    disposeSpatial(spatial);
  });

  it.each([true, false])(
    'shares rows across fog, clear and external volume views with masks allowed = %s',
    (fitsClusterMasks) => {
      const fog = new VolumetricFogProcess();
      const spatial = transpileSpatial(LIT);
      const view = { ...small, width: 64, height: 64, fitsClusterMasks };
      const frame = { ...view, volumetricFog: fog.volume };
      const clear = { ...view, camera: view.camera.clone() };
      const external = { ...view, volumetricFog: VOLUMETRIC_FOG };
      const key = () => spatial.material.customProgramCacheKey();
      const fullKey = key();
      specialiseCluster(spatial, small);
      const packedKey = key();
      expect(packedKey).not.toBe(fullKey);
      const rows = new FrameRowStore();
      const buffers = new Map([['cluster_buffer', new RowBlock([], 'std430', () => undefined, rows)]]);
      const density = () => showSceneElements(buffers, frame);
      const shared = density();
      expect(shared.packed).toBe(fitsClusterMasks);
      expect(shared.words.some(Boolean)).toBe(true);
      const expected = shared.packed ? packedKey : fullKey;
      const version = rows.node.value.version;
      const readsFogRows = () =>
        sampledTextures(spatial.material, 'fragment', 'texelFetch').some(
          (node) => node.value === rows.node.value
        );
      expect(readsFogRows()).toBe(false);
      specialiseCluster(spatial, frame);
      const selected = spatial.material.version;
      for (const draw of [frame, clear, external, frame]) {
        specialiseCluster(spatial, draw);
        expect(key()).toBe(expected);
        bindSceneElements(spatial, draw);
        expect(key()).toBe(expected);
        expect(spatial.material.version).toBe(selected);
        expect(readsFogRows()).toBe(true);
        expect(rows.node.value.version).toBe(version);
        expect(density() === shared).toBe(true);
      }
      disposeSpatial(spatial);
      fog.dispose();
    },
    LIT_BUILDS_TIMEOUT_MS
  );

  it('keeps full rows for a reader without masks and switches back in the same view', () => {
    const spatial = transpileSpatial(LIT);
    const first = showSceneElements(spatial.buffers, small);
    expect(first.packed).toBe(true);
    const words = first.words.slice();
    expect(words.some(Boolean)).toBe(true);
    expect(showSceneElements(spatial.buffers, small, ClusterLayout.LISTS).packed).toBe(false);
    const restored = showSceneElements(spatial.buffers, small);
    expect(restored.packed).toBe(true);
    expect(restored.words).toEqual(words);
    expect(showSceneElements(spatial.buffers, { ...small, fitsClusterMasks: false }).packed).toBe(false);
    disposeSpatial(spatial);
  });
});

describe('Forward+ directional loops', () => {
  const oneSun = { ...BARE, holdsAtMostOneSun: true, directionalLights: [SUN] };

  function directionalBounds(fragment: string) {
    // The same index exits at a literal limit and at the runtime count, before selecting a shadow byte.
    const checks = /\b(\w+)\s*<\s*(\d+)u\b[^;]*\bbreak\s*;[^;]*?\b\1\s*>=\s*\w+[^;]*\bbreak\s*;/g;
    return Array.from(fragment.matchAll(checks), (match) => Number(match[2]));
  }

  it(
    'bounds both count-checked loops in the generated colour shader',
    () => {
      const spatial = transpileSpatial(LIT);
      const build = oneBackendBuilds();
      const bounds = () => directionalBounds(build(spatial.material).fragment);
      expect(bounds()).toEqual([8, 8]);
      specialiseSpatial(spatial, oneSun);
      expect(bounds()).toEqual([1, 1]);
      specialiseSpatial(spatial, { ...oneSun, directionalLights: [SUN, SUN] });
      expect(bounds()).toEqual([8, 8]);
      disposeSpatial(spatial);
    },
    LIT_BUILDS_TIMEOUT_MS
  );

  it('restores the full program on incomplete information', () => {
    const spatial = transpileSpatial(LIT);
    const key = () => spatial.material.customProgramCacheKey();
    const full = key();
    specialiseSpatial(spatial, oneSun);
    expect(key()).not.toBe(full);
    specialiseSpatial(spatial, { ...BARE, directionalLights: [SUN] });
    expect(key()).toBe(full);
    disposeSpatial(spatial);
  });

  it('keeps one program per bound across changes to the visible light count', () => {
    const spatial = transpileSpatial(LIT);
    for (const holdsAtMostOneSun of [true, false]) {
      specialiseSpatial(spatial, { ...BARE, holdsAtMostOneSun });
      const version = spatial.material.version;
      for (const count of holdsAtMostOneSun ? [1, 0] : [2, 4, 5, 8, 1, 0]) {
        const directionalLights = Array.from({ length: count }, () => SUN);
        specialiseSpatial(spatial, { ...BARE, holdsAtMostOneSun, directionalLights });
        expect(spatial.material.version).toBe(version);
      }
    }
    disposeSpatial(spatial);
  });

  it.each([
    ['vertex lighting', 'vertex_lighting'],
    ['unshaded', 'unshaded'],
  ])('keeps the %s program', (_label, mode) => {
    const spatial = transpileSpatial('shader_type spatial;\nrender_mode ' + mode + ';\nvoid fragment() {}');
    const key = spatial.material.customProgramCacheKey();
    specialiseSpatial(spatial, oneSun);
    expect(spatial.material.customProgramCacheKey()).toBe(key);
    disposeSpatial(spatial);
  });

  it('changes the separate specular program without rebuilding the shadow caster', () => {
    const spatial = transpileSpatial(
      'shader_type spatial;\nvoid vertex() { VERTEX.x *= 2.0; }\nvoid fragment() { SSS_STRENGTH = 0.5; }'
    );
    const caster = shadowCasterOf(spatial.material, {
      atlasColour: 'bytes',
      paraboloidSide: 0,
      usesPancake: true,
    })!;
    const specular = separateSpecularDrawOf(spatial.material)!.material;
    const casterKey = caster.customProgramCacheKey();
    const version = caster.version;
    const specularKey = specular.customProgramCacheKey();
    specialiseSpatial(spatial, oneSun);
    expect(specular.customProgramCacheKey()).not.toBe(specularKey);
    expect(caster.version).toBe(version);
    expect(caster.customProgramCacheKey()).toBe(casterKey);
    disposeSpatial(spatial);
  });

  it('keeps the normal and roughness prepass when the colour limit changes', () => {
    const spatial = transpileSpatial(LIT);
    const prepass = normalRoughnessDrawOf(spatial.material)!.material;
    const key = prepass.customProgramCacheKey();
    specialiseSpatial(spatial, oneSun);
    expect(prepass.customProgramCacheKey()).toBe(key);
    disposeSpatial(spatial);
  });

  it.each(['mobile', 'gl_compatibility'])('keeps the %s program', (renderingMethod) => {
    const spatial = transpileSpatial(LIT, { renderingMethod });
    specialiseSpatial(spatial, { ...BARE, directionalLights: [SUN] });
    const key = spatial.material.customProgramCacheKey();
    specialiseSpatial(spatial, oneSun);
    expect(spatial.material.customProgramCacheKey()).toBe(key);
    disposeSpatial(spatial);
  });
});

describe('Forward+ positional lighting', () => {
  it.each(['vertex', 'fragment'] as const)(
    'keeps both %s walks until the scene rules out both light types',
    (stage) => {
      const source = stage === 'vertex' ? 'shader_type spatial; render_mode vertex_lighting;' : LIT;
      const spatial = transpileSpatial(source);
      const build = oneBackendBuilds();
      const walks = () => maskWalks(build(spatial.material)[stage]);
      expect(walks()).toBe(2);
      specialiseSpatial(spatial, EMPTY);
      expect(walks()).toBe(0);
      specialiseSpatial(spatial, { ...BARE, heldLights: { omni: false, spot: true } });
      expect(walks()).toBe(2);
      disposeSpatial(spatial);
    },
    LIT_BUILDS_TIMEOUT_MS
  );

  it(
    'retains the area walk on its own and beside positional lights',
    () => {
      const spatial = transpileSpatial(LIT);
      const build = oneBackendBuilds();
      specialiseSpatial(spatial, { ...EMPTY, drawsAreaLights: true });
      expect(maskWalks(build(spatial.material).fragment)).toBe(1);
      specialiseSpatial(spatial, { ...BARE, drawsAreaLights: true });
      expect(maskWalks(build(spatial.material).fragment)).toBe(3);
      disposeSpatial(spatial);
    },
    LIT_BUILDS_TIMEOUT_MS
  );

  it('reuses one full program for any held light and for an unknown scene', () => {
    const spatial = transpileSpatial(LIT);
    const key = () => spatial.material.customProgramCacheKey();
    const full = key();
    specialiseSpatial(spatial, EMPTY);
    expect(key()).not.toBe(full);
    specialiseSpatial(spatial, BARE);
    expect(key()).toBe(full);
    const version = spatial.material.version;
    for (const heldLights of [
      { omni: true, spot: false },
      { omni: true, spot: true },
      { omni: false, spot: true },
    ])
      specialiseSpatial(spatial, { ...BARE, heldLights });
    expect(spatial.material.version).toBe(version);
    disposeSpatial(spatial);
  });
});
