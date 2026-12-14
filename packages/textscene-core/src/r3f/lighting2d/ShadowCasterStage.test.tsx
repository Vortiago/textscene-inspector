/**
 * The occluders' world snapshot follows the world matrices, which are not React values, and stays
 * referentially stable while nothing moves: a light memoises its shadow map on it, so a new
 * array per frame rebuilds every map 60 times a second.
 */

import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { ShadowCasterStage, useLightShadowCasters } from './ShadowCasterStage';
import { createShadowCasterRegistry, useShadowCaster } from './shadowCasterRegistry';
import { type OccluderCullMode } from './shadowCasterEdges';
import type { WorldShadowCaster } from './shadowCasterRegistry';
import { OccluderPolygon2DCullMode } from '../../godot/scene/lightOccluder2d';
import { CanvasFrameDriver } from '../testing/CanvasFrameDriver';

/** Publishes one caster and reports every snapshot the stage handed it. */
function Probe({
  object,
  seen,
  edges,
  cullMode = OccluderPolygon2DCullMode.DISABLED,
  occluderLightMask = 1,
}: {
  object: THREE.Object3D;
  seen: (readonly WorldShadowCaster[])[];
  edges: Float32Array;
  cullMode?: OccluderCullMode;
  occluderLightMask?: number;
}) {
  useShadowCaster({ edges, cullMode, occluderLightMask, object, sdf: null });
  seen.push(useLightShadowCasters(true, 1));
  return null;
}

async function mountStage(object: THREE.Object3D, edges: Float32Array = new Float32Array([0, 0, 10, 0])) {
  const seen: (readonly WorldShadowCaster[])[] = [];
  const registry = createShadowCasterRegistry();
  const renderer = await ReactThreeTestRenderer.create(
    <CanvasFrameDriver>
      <ShadowCasterStage registry={registry}>
        <Probe object={object} seen={seen} edges={edges} />
      </ShadowCasterStage>
    </CanvasFrameDriver>
  );
  return { renderer, seen, registry };
}

/** Edges that count coordinate reads: only the flatten reads them, so no read means no flatten. */
function countedEdges(values: number[]): { edges: Float32Array; reads: () => number } {
  let reads = 0;
  const target = new Float32Array(values);
  const edges = new Proxy(target, {
    get(array, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1;
      // The typed array's own getters (`length`) need the real array as `this`.
      const value: unknown = Reflect.get(array, key, array);
      return typeof value === 'function' ? value.bind(array) : value;
    },
  });
  return { edges, reads: () => reads };
}

/**
 * `advanceFrames` invokes the frame callbacks but leaves React's own work
 * queued, so the state a snapshot publishes only reaches the tree inside `act`.
 */
async function frames(renderer: Awaited<ReturnType<typeof mountStage>>['renderer'], count = 1) {
  await ReactThreeTestRenderer.act(async () => {
    await renderer.advanceFrames(count, 16);
  });
}

describe('ShadowCasterStage', () => {
  it('keeps the registry for SDF but skips flattening until shadows are restored', async () => {
    const object = new THREE.Group();
    const { edges, reads } = countedEdges([0, 0, 10, 0]);
    const registry = createShadowCasterRegistry();
    const seen: (readonly WorldShadowCaster[])[] = [];
    const view = (shadows: boolean) => (
      <ViewShowProvider quality={{ shadows }}>
        <CanvasFrameDriver>
          <ShadowCasterStage registry={registry}>
            <Probe object={object} seen={seen} edges={edges} />
          </ShadowCasterStage>
        </CanvasFrameDriver>
      </ViewShowProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(view(false));
    object.position.x = 25;
    await frames(renderer);
    expect(registry.casters()).toHaveLength(1);
    expect(seen.at(-1)).toHaveLength(0);
    expect(reads()).toBe(0);
    await renderer.update(view(true));
    expect(Array.from(seen.at(-1)![0]!.segments)).toEqual([25, 0, 35, 0]);
  });

  it('publishes the world flatten during mount, before any frame runs', async () => {
    // A still capture barely advances the loop, so waiting for a frame leaves the first one
    // shadowless. The local matrices are committed by layout time, which is all
    // `updateWorldMatrix` needs.
    const object = new THREE.Group();
    object.position.set(100, -50, 0);
    const { seen } = await mountStage(object);
    const casters = seen.at(-1)!;
    expect(casters).toHaveLength(1);
    // Local (0,0)–(10,0) placed at (100,-50): the flatten drops the z and pairs
    // the points as `[ax,ay, bx,by]`.
    expect(Array.from(casters[0]!.segments)).toEqual([100, -50, 110, -50]);
  });

  it('hands back the SAME array while nothing moves', async () => {
    const { renderer, seen } = await mountStage(new THREE.Group());
    await frames(renderer);
    const first = seen.at(-1);
    await frames(renderer, 3);
    expect(seen.at(-1)).toBe(first);
  });

  it('skips the flatten on a frame where nothing moved, and runs it again after a move', async () => {
    const counted = countedEdges([0, 0, 10, 0]);
    const object = new THREE.Group();
    const { renderer, seen } = await mountStage(object, counted.edges);
    await frames(renderer);
    const readsWhileStill = counted.reads();
    expect(readsWhileStill).toBeGreaterThan(0);

    await frames(renderer, 5);
    expect(counted.reads()).toBe(readsWhileStill);

    object.position.set(3, 0, 0);
    await frames(renderer);
    expect(counted.reads()).toBeGreaterThan(readsWhileStill);
    expect(Array.from(seen.at(-1)![0]!.segments)).toEqual([3, 0, 13, 0]);
  });

  it('republishes once the occluder is moved by something React never saw', async () => {
    const object = new THREE.Group();
    const { renderer, seen } = await mountStage(object);
    await frames(renderer);
    const before = seen.at(-1)!;

    object.position.set(7, 0, 0);
    await frames(renderer, 2);
    const after = seen.at(-1)!;
    expect(after).not.toBe(before);
    expect(Array.from(after[0]!.segments)).toEqual([7, 0, 17, 0]);
  });

  it('drops an occluder hidden by an ancestor', async () => {
    const root = new THREE.Group();
    const object = new THREE.Group();
    root.add(object);
    const { renderer, seen } = await mountStage(object);
    await frames(renderer);
    expect(seen.at(-1)).toHaveLength(1);

    root.visible = false;
    await frames(renderer, 2);
    expect(seen.at(-1)).toEqual([]);
  });

  it('hands back the SAME empty array while every occluder stays hidden (edge case)', async () => {
    const object = new THREE.Group();
    object.visible = false;
    const { renderer, seen } = await mountStage(object);
    await frames(renderer);
    const first = seen.at(-1);
    object.position.set(5, 0, 0);
    await frames(renderer, 2);
    expect(first).toEqual([]);
    expect(seen.at(-1)).toBe(first);
  });
});

describe('the snapshot the stage compares', () => {
  const EDGES = new Float32Array([0, 0, 10, 0]);

  /** The snapshots before and after one change to the occluder's props, a frame apart. */
  async function aroundChange(change: Partial<Parameters<typeof Probe>[0]>) {
    const object = new THREE.Group();
    const { renderer, seen, registry } = await mountStage(object, EDGES);
    await frames(renderer);
    const before = seen.at(-1)!;
    await renderer.update(
      <CanvasFrameDriver>
        <ShadowCasterStage registry={registry}>
          <Probe object={object} seen={seen} edges={EDGES} {...change} />
        </ShadowCasterStage>
      </CanvasFrameDriver>
    );
    await frames(renderer);
    return { before, after: seen.at(-1)! };
  }

  it('republishes on a changed cull mode, which flips which edges cast', async () => {
    const { before, after } = await aroundChange({ cullMode: OccluderPolygon2DCullMode.CLOCKWISE });
    expect(after).not.toBe(before);
    expect(after[0]!.cullMode).toBe(OccluderPolygon2DCullMode.CLOCKWISE);
  });

  it('republishes on a changed occluder_light_mask, which flips which lights see it', async () => {
    const { before, after } = await aroundChange({ occluderLightMask: 3 });
    expect(after).not.toBe(before);
    expect(after[0]!.occluderLightMask).toBe(3);
  });

  it('republishes when the polygon gains a point', async () => {
    const { before, after } = await aroundChange({
      edges: new Float32Array([0, 0, 10, 0, 10, -5]),
    });
    expect(after).not.toBe(before);
    expect(Array.from(after[0]!.segments)).toEqual([0, 0, 10, 0, 10, 5]);
  });

  it('republishes on moved bounds under unchanged world segments, which changes the cull (edge case)', async () => {
    // A local polygon turned back by the transform's quarter turn keeps its world segments.
    const turned = new THREE.Group();
    turned.rotation.z = Math.PI / 2;
    const { before, after } = await aroundChange({
      object: turned,
      edges: new Float32Array([0, 0, 0, 10]),
    });
    expect(after).not.toBe(before);
    expect(Array.from(after[0]!.segments).map((value) => Math.round(value) + 0)).toEqual([0, 0, 10, 0]);
    expect(after[0]!.bounds).not.toEqual(before[0]!.bounds);
  });
});
