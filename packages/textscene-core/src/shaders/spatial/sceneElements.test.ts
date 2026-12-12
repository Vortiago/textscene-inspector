import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecalSource } from './decalOrder.js';
import type { PositionalLight } from './positionalLights.js';
import type { ShownDecals } from './decals.js';
import type { SpatialScene } from './spatialBindings.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

vi.mock('./cluster/cluster.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('./cluster/cluster.js')>();
  return { ...original, buildCluster: vi.fn(original.buildCluster) };
});

const SIZE = 640;

/** A spatial that holds no buffer, uniform or texture, so a bind only moves the frame's elements. */
const BARE_SPATIAL = {
  buffers: new Map(),
  uniforms: new Map(),
  textures: new Map(),
} as unknown as TranspiledSpatial;

function frameOf(overrides: Partial<SpatialScene> = {}): SpatialScene {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.updateMatrixWorld();
  return {
    camera,
    width: SIZE,
    height: SIZE,
    time: 0,
    ambientLight: new THREE.Color(),
    hasEnvironment: false,
    emissiveExposure: 1,
    directionalLights: [],
    ...overrides,
  };
}

function decalAt(z: number): DecalSource {
  return {
    matrixWorld: new THREE.Matrix4().makeTranslation(0, 0, z),
    look: {
      size: { x: 2, y: 4, z: 2 },
      modulate: { r: 1, g: 1, b: 1, a: 1 },
      albedo_mix: 1,
      emission_energy: 1,
      normal_fade: 0,
      upper_fade: 0.3,
      lower_fade: 0.3,
      cull_mask: 0xfffff,
      distance_fade_enabled: false,
      distance_fade_begin: 40,
      distance_fade_length: 10,
      sorting_offset: 0,
    },
    mapRect: (map) => (map === 'albedo' ? { x: 0, y: 0, width: 1, height: 1 } : null),
  };
}

function decalsAt(...depths: number[]): ShownDecals {
  return { sources: depths.map(decalAt), atlas: new THREE.Texture(), linearAtlas: new THREE.Texture() };
}

function omniScaledBy(scale: number): PositionalLight {
  return {
    isSpot: false,
    transform: new THREE.Matrix4().makeTranslation(0, 0, -8).scale(new THREE.Vector3(scale, scale, scale)),
    energy: 1,
    color: new THREE.Color(1, 1, 1),
    range: 5,
    attenuation: 1,
    spotAngle: 45,
    spotAttenuation: 1,
    size: 0,
    specular: 0.5,
    cullMask: 0xfffff,
    bakeMode: 0,
    volumetricFogEnergy: 1,
  };
}

/** The module under test and the cluster builds it ran, each from a module of its own. */
async function freshElements() {
  vi.resetModules();
  const { buildCluster } = await import('./cluster/cluster.js');
  const { bindSceneElements } = await import('./sceneElements.js');
  const bind = (frame: SpatialScene) => bindSceneElements(BARE_SPATIAL, frame);
  return { bind, clustersBuilt: () => vi.mocked(buildCluster).mock.calls.length };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('bindSceneElements', () => {
  it('keeps the cluster of an empty scene when its camera moves', async () => {
    const { bind, clustersBuilt } = await freshElements();
    bind(frameOf());
    const before = clustersBuilt();
    const moved = frameOf();
    moved.camera.position.x = 5;
    moved.camera.updateMatrixWorld();

    bind(moved);

    expect(clustersBuilt() - before).toBe(0);
  });

  it('builds the cluster of a view with a decal', async () => {
    const { bind, clustersBuilt } = await freshElements();
    const before = clustersBuilt();

    bind(frameOf({ decals: decalsAt(-8) }));

    expect(clustersBuilt() - before).toBe(1);
  });

  it('keeps the cluster of an unchanged view', async () => {
    const { bind, clustersBuilt } = await freshElements();
    const frame = frameOf({ decals: decalsAt(-8) });
    bind(frame);
    const before = clustersBuilt();

    bind(frame);

    expect(clustersBuilt() - before).toBe(0);
  });

  it('keeps the cluster of a new frame that shows the same decals at the same view', async () => {
    const { bind, clustersBuilt } = await freshElements();
    bind(frameOf({ decals: decalsAt(-8) }));
    const before = clustersBuilt();

    bind(frameOf({ decals: decalsAt(-8) }));

    expect(clustersBuilt() - before).toBe(0);
  });

  it('rebuilds for a projection edit even when the old and new scales round to one float', async () => {
    const { bind, clustersBuilt } = await freshElements();
    const frame = frameOf({ positionalLights: [omniScaledBy(1)] });
    bind(frame);
    const before = clustersBuilt();
    frame.camera.zoom += 1e-10;
    frame.camera.updateProjectionMatrix();
    bind(frame);
    expect(clustersBuilt() - before).toBe(1);
  });

  it('rebuilds the cluster when a decal moves', async () => {
    const { bind, clustersBuilt } = await freshElements();
    bind(frameOf({ decals: decalsAt(-8) }));
    const before = clustersBuilt();

    bind(frameOf({ decals: decalsAt(-20) }));

    expect(clustersBuilt() - before).toBe(1);
  });

  it('rebuilds the cluster when a decal joins', async () => {
    const { bind, clustersBuilt } = await freshElements();
    bind(frameOf({ decals: decalsAt(-8) }));
    const before = clustersBuilt();

    bind(frameOf({ decals: decalsAt(-8, -20) }));

    expect(clustersBuilt() - before).toBe(1);
  });

  it('rebuilds the cluster when the last decal leaves, which empties its boxes (edge case)', async () => {
    const { bind, clustersBuilt } = await freshElements();
    bind(frameOf({ decals: decalsAt(-8) }));
    const before = clustersBuilt();

    bind(frameOf());

    expect(clustersBuilt() - before).toBe(1);
  });

  it('uploads edited light rows without rebuilding their unchanged coverage', async () => {
    const { bind, clustersBuilt } = await freshElements();
    const { FrameRows } = await import('../template/frameRows.js');
    const writes = vi.spyOn(FrameRows.prototype, 'write');
    try {
      const light = omniScaledBy(1);
      bind(frameOf({ positionalLights: [light] }));
      const before = clustersBuilt();
      const initial = writes.mock.calls.find(([name]) => name === 'omni_lights')![1].slice();
      writes.mockClear();
      bind(frameOf({ positionalLights: [{ ...light, energy: 2, color: new THREE.Color(1, 0, 0) }] }));
      expect(clustersBuilt()).toBe(before);
      expect(writes.mock.calls.map(([name]) => name)).toEqual(['omni_lights']);
      expect(writes.mock.calls[0]![1]).not.toEqual(initial);
    } finally {
      writes.mockRestore();
    }
  });

  it('moves an unchanged sphere between the omni and wide spot tile lists', async () => {
    const { bind, clustersBuilt } = await freshElements();
    const light = omniScaledBy(1);
    bind(frameOf({ positionalLights: [light] }));
    const before = clustersBuilt();
    bind(frameOf({ positionalLights: [{ ...light, isSpot: true, spotAngle: 75 }] }));
    expect(clustersBuilt() - before).toBe(1);
  });

  it('rebuilds the cluster when only a light node scale changes, which its row does not hold', async () => {
    const { bind, clustersBuilt } = await freshElements();
    bind(frameOf({ positionalLights: [omniScaledBy(0.5)] }));
    const before = clustersBuilt();

    bind(frameOf({ positionalLights: [omniScaledBy(1)] }));

    expect(clustersBuilt() - before).toBe(1);
  });

  it('binds the decal atlas as the projector atlas when no projector view is given', async () => {
    const { bindSceneElements } = await import('./sceneElements.js');
    const projector = { value: new THREE.Texture() };
    const spatial = { ...BARE_SPATIAL, textures: new Map([['light_projector_atlas', projector]]) };
    const decals = decalsAt(-8);

    bindSceneElements(spatial as unknown as TranspiledSpatial, frameOf({ decals }));

    expect(projector.value).toBe(decals.atlas);
  });
});
