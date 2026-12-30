/**
 * A polygon gizmo decodes and builds its geometry once per shape resource, keeps it across a
 * re-render that leaves the shape alone, and disposes it once superseded or unmounted. R3F never
 * disposes a geometry handed over through the `geometry` prop, so without this each rebuild
 * leaves a GPU buffer behind.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { ReactElement } from 'react';
import { CollisionGizmo } from './CollisionGizmo';
import type { Shape3DResource } from '../../../../resources/shapes/shape3d';
import { settlePendingLoads } from '../../../../r3f/testing/settleLoads';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createPendingProbe } from '../../../../resources/testing/pendingProbe';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/**
 * The gizmo imports three's ConvexGeometry lazily, and under CI load that import outlasts a timer
 * tick. The delay makes it late on every run, so each hull test proves it waits for the chunk itself.
 */
vi.mock('three/addons/geometries/ConvexGeometry.js', async (importOriginal) => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  return importOriginal();
});

const { loader } = createFakeResourceLoader();

/** Counts the gizmo's lazy chunk. Every test unmounts, so it counts nothing between tests. */
const probe = createPendingProbe();
const modulesPending = () => probe.work().modules.pending();

/** Written only by `mount`, emptied after each test. */
const mounted: Renderer[] = [];

afterEach(async () => {
  for (const renderer of mounted.splice(0)) await renderer.unmount();
});

const CUBE_POINTS =
  'PackedVector3Array(-0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5)';
const WIDE_CUBE_POINTS = CUBE_POINTS.replace(/0\.5/g, '2');
const ONE_TRIANGLE = 'PackedVector3Array(-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 0, 0.5)';
const OTHER_TRIANGLE = 'PackedVector3Array(-1, 0, -1, 1, 0, -1, 0, 0, 1)';

function convex(points: string): Shape3DResource {
  return { type: 'ConvexPolygonShape3D', data: { points } };
}

function concave(data: string): Shape3DResource {
  return { type: 'ConcavePolygonShape3D', data: { data } };
}

/** A fresh colour per call: a parent re-render hands over a new one each time. */
function gizmo(shape: Shape3DResource, isFilled = true): ReactElement {
  return (
    <ResourceLoaderProvider loader={loader}>
      <probe.Probe />
      <CollisionGizmo shape={shape} color={{ r: 0, g: 1, b: 0.5, a: 1 }} isFilled={isFilled} />
    </ResourceLoaderProvider>
  );
}

async function mount(element: ReactElement): Promise<Renderer> {
  const renderer = await ReactThreeTestRenderer.create(element);
  mounted.push(renderer);
  return renderer;
}

/** Lets the gizmo's lazy chunk land, then re-flushes so the test renderer's snapshot sees the commit. */
async function settle(renderer: Renderer, element: ReactElement): Promise<void> {
  await settlePendingLoads(probe);
  await renderer.update(element);
}

function drawnGeometry(renderer: Renderer): THREE.BufferGeometry | null {
  const lines = renderer.scene.findAll((n) => n.type === 'LineSegments');
  return lines.length === 0 ? null : (lines[0]!.instance as THREE.LineSegments).geometry;
}

function fillGeometry(renderer: Renderer): THREE.BufferGeometry {
  return (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;
}

function requireGeometry(renderer: Renderer): THREE.BufferGeometry {
  const geometry = drawnGeometry(renderer);
  if (!geometry) throw new Error('expected the gizmo to draw line segments');
  return geometry;
}

/** Counts `dispose()` calls on `geometry` from now on. */
function disposals(geometry: THREE.BufferGeometry): () => number {
  let count = 0;
  geometry.addEventListener('dispose', () => {
    count += 1;
  });
  return () => count;
}

describe('<CollisionGizmo> ConcavePolygonShape3D geometry lifecycle', () => {
  it('keeps one geometry across re-renders of the same shape', async () => {
    const shape = concave(ONE_TRIANGLE);
    const renderer = await mount(gizmo(shape));
    const first = requireGeometry(renderer);
    const disposed = disposals(first);

    await renderer.update(gizmo(shape));
    await renderer.update(gizmo(shape));
    expect(drawnGeometry(renderer)).toBe(first);
    expect(disposed()).toBe(0);
  });

  it('disposes the superseded geometry once the shape changes', async () => {
    const renderer = await mount(gizmo(concave(ONE_TRIANGLE)));
    const first = requireGeometry(renderer);
    const disposed = disposals(first);

    await renderer.update(gizmo(concave(OTHER_TRIANGLE)));
    const second = requireGeometry(renderer);
    expect(second).not.toBe(first);
    expect(second.getAttribute('position').count).toBe(6);
    second.computeBoundingBox();
    expect(second.boundingBox!.max.x).toBe(1);
    expect(disposed()).toBe(1);
  });

  it('disposes its geometries on unmount', async () => {
    const renderer = await mount(gizmo(concave(ONE_TRIANGLE)));
    const disposed = [requireGeometry(renderer), fillGeometry(renderer)].map(disposals);
    await renderer.unmount();
    expect(disposed.map((count) => count())).toEqual([1, 1]);
  });

  it('keeps its lines and disposes its fill once the fill is off', async () => {
    const shape = concave(ONE_TRIANGLE);
    const renderer = await mount(gizmo(shape));
    const disposed = [requireGeometry(renderer), fillGeometry(renderer)].map(disposals);
    await renderer.update(gizmo(shape, false));
    expect(disposed.map((count) => count())).toEqual([0, 1]);
  });

  it('draws nothing for fewer than three vertices (edge case)', async () => {
    const renderer = await mount(gizmo(concave('PackedVector3Array(0, 0, 0, 1, 0, 0)')));
    expect(drawnGeometry(renderer)).toBeNull();
  });
});

describe('<CollisionGizmo> ConvexPolygonShape3D hull lifecycle', () => {
  it('counts as a pending module until its hull draws, so a capture waits for it', async () => {
    const shape = convex(CUBE_POINTS);
    const renderer = await mount(gizmo(shape));
    expect([drawnGeometry(renderer), modulesPending()]).toEqual([null, 1]);

    await settle(renderer, gizmo(shape));
    expect(modulesPending()).toBe(0);
    requireGeometry(renderer);
  });

  it('keeps one hull across re-renders of the same shape', async () => {
    const shape = convex(CUBE_POINTS);
    const renderer = await mount(gizmo(shape));
    await settle(renderer, gizmo(shape));
    const hull = requireGeometry(renderer);
    const disposed = disposals(hull);

    await settle(renderer, gizmo(shape));
    expect(drawnGeometry(renderer)).toBe(hull);
    expect(disposed()).toBe(0);
  });

  it('disposes the superseded hull once the points change', async () => {
    const cube = convex(CUBE_POINTS);
    const renderer = await mount(gizmo(cube));
    await settle(renderer, gizmo(cube));
    const first = requireGeometry(renderer);
    const disposed = disposals(first);

    const wider = convex(WIDE_CUBE_POINTS);
    await renderer.update(gizmo(wider));
    await settle(renderer, gizmo(wider));
    const second = requireGeometry(renderer);
    expect(second).not.toBe(first);
    second.computeBoundingBox();
    expect(second.boundingBox!.max.x).toBeCloseTo(2, 6);
    expect(disposed()).toBe(1);
  });

  it('disposes its hull and draws nothing once fewer than two points remain (edge case)', async () => {
    const cube = convex(CUBE_POINTS);
    const renderer = await mount(gizmo(cube));
    await settle(renderer, gizmo(cube));
    const disposed = disposals(requireGeometry(renderer));

    const degenerate = convex('PackedVector3Array(0, 0, 0)');
    await renderer.update(gizmo(degenerate));
    await settle(renderer, gizmo(degenerate));
    expect(drawnGeometry(renderer)).toBeNull();
    expect(disposed()).toBe(1);
  });

  it('disposes its hull on unmount', async () => {
    const cube = convex(CUBE_POINTS);
    const renderer = await mount(gizmo(cube));
    await settle(renderer, gizmo(cube));
    const disposed = disposals(requireGeometry(renderer));
    await renderer.unmount();
    expect(disposed()).toBe(1);
  });
});
