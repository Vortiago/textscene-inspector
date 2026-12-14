import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClusterElement } from '../../godot/rendering/clusterElement.js';
import type { DecalSource } from './decalOrder.js';
import type { PositionalLight } from './positionalLights.js';
import type { ReflectionProbes } from './reflectionProbes.js';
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

function probeAt(z: number, size: number): ReflectionProbes {
  return {
    probes: [
      {
        transform: new THREE.Matrix4().makeTranslation(1, 0, z),
        size: new THREE.Vector3(size, size, size),
        originOffset: new THREE.Vector3(),
        intensity: 1,
        blendDistance: 1,
        ambientMode: 0,
        ambient: new THREE.Color(),
        cullMask: 0xfffff,
        isInterior: false,
        boxProjection: true,
        atlasLayer: 0,
        capturedExposure: 1,
      },
    ],
    atlas: new THREE.Texture(),
    borderSize: 1,
    renderExposure: null,
  };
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
  const builds = vi.mocked(buildCluster).mock.calls;
  return { bind, clustersBuilt: () => builds.length, boxes: () => builds.at(-1)![1] };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('bindSceneElements', () => {
  it('reuses the ordered boxes across camera moves', async () => {
    const { bind, boxes } = await freshElements();
    const frame = frameOf({
      positionalLights: [omniScaledBy(1)],
      reflectionProbes: probeAt(-5, 4),
      decals: decalsAt(-6),
    });
    bind(frame);
    const before = boxes();
    const probe = before[1];

    frame.camera.matrixWorld.makeTranslation(1, 0, 0);
    bind(frame);

    expect(boxes()).toBe(before);
    expect(boxes()[1]).toBe(probe);
    expect(boxes().map((box) => box.type)).toEqual([
      ClusterElement.OMNI_LIGHT,
      ClusterElement.REFLECTION_PROBE,
      ClusterElement.DECAL,
    ]);
  });

  it('updates a probe box when the new render moves and resizes the probe', async () => {
    const { bind, boxes } = await freshElements();
    bind(frameOf({ reflectionProbes: probeAt(-5, 4) }));
    const before = boxes()[0]!;
    const moved = probeAt(-8, 6);

    bind(frameOf({ reflectionProbes: moved }));

    expect(boxes()[0]).toBe(before);
    expect(before.halfSize.toArray()).toEqual([3, 3, 3]);
    expect(before.transform).toEqual(moved.probes[0]!.transform);
    expect(before.transform).not.toBe(moved.probes[0]!.transform);
  });

  it('drops stale boxes when the last probe and decal leave', async () => {
    const { bind, boxes } = await freshElements();
    bind(frameOf({ reflectionProbes: probeAt(-5, 4), decals: decalsAt(-6) }));

    bind(frameOf({ positionalLights: [omniScaledBy(1)] }));

    expect(boxes().map((box) => box.type)).toEqual([ClusterElement.OMNI_LIGHT]);
  });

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

  it('reuses storage across two views, clearing even marks outside the smaller view', async () => {
    await freshElements();
    const { showSceneElements } = await import('./sceneElements.js');
    const { buildCluster } = await import('./cluster/cluster.js');
    const buffers = new Map();
    const large = frameOf({
      width: 513,
      height: 289,
      positionalLights: [omniScaledBy(1)],
      decals: decalsAt(-8),
    });
    const small = frameOf({ width: 97, height: 65, positionalLights: [omniScaledBy(0.25)] });
    const full = showSceneElements(buffers, large).words;
    const initial = full.slice();
    const part = showSceneElements(buffers, small).words;
    const clipped = part.slice();
    expect(initial.subarray(clipped.length).some(Boolean)).toBe(true);
    expect(clipped.some(Boolean)).toBe(true);
    expect(part.buffer === full.buffer).toBe(true);
    const empty = frameOf({ width: 65, height: 33 });
    expect(showSceneElements(buffers, empty).words.some(Boolean)).toBe(false);
    const cleared = showSceneElements(buffers, frameOf({ width: large.width, height: large.height }));
    expect(cleared.words.every((word) => word === 0)).toBe(true);
    expect(cleared.typeSize).toBe(buildCluster(large, []).typeSize);
    for (const frame of [large, small, large, small]) {
      const current = showSceneElements(buffers, frame);
      const wide = frame === large;
      expect(current.words === (wide ? full : part)).toBe(true);
      expect(current.words).toEqual(wide ? initial : clipped);
    }
  });

  it('keeps empty rows through size changes and reserves more space when a viewport grows', async () => {
    await freshElements();
    const { showSceneElements } = await import('./sceneElements.js');
    const { FrameRows } = await import('../template/frameRows.js');
    const writes = vi.spyOn(FrameRows.prototype, 'write');
    try {
      const draw = (width: number, height: number) =>
        showSceneElements(new Map(), frameOf({ width, height }));
      const large = draw(319, 237);
      const part = draw(127, 61);
      expect([part.width, part.height]).toEqual([4, 2]);
      expect(draw(237, 319).typeSize).toBe(large.typeSize);
      expect(draw(319, 237).words === large.words).toBe(true);
      expect(draw(641, 478).words.length).toBeGreaterThan(large.words.length);
      expect(writes.mock.calls.filter(([name]) => name === 'cluster_buffer')).toHaveLength(2);
    } finally {
      writes.mockRestore();
    }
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
