/**
 * Every Shape3D the gizmo draws gets the lines of its Godot `get_debug_mesh_lines()`, not a three.js
 * mesh and not a 1x1x1 box. The expected vertices are the Godot 4.6.3 `get_debug_mesh()` readings
 * that `shapeDebugLines.test.ts` pins too.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { CollisionGizmo } from './CollisionGizmo';
import type { Shape3DClass, Shape3DResource } from '../../../../resources/shapes/shape3d';
import { linePositions } from '../../../../r3f/testing/GizmoScene';
import { settlePendingLoads } from '../../../../r3f/testing/settleLoads';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createPendingProbe } from '../../../../resources/testing/pendingProbe';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { godotDebugLinesFor, undirectedEdges } from '../../shared/godotDebugLines.testkit';

/** Mounts the gizmo, lets its lazy hull chunk land, and returns the lines drawn, none when it draws none. */
async function drawn(shape: Shape3DResource) {
  const { loader } = createFakeResourceLoader();
  const probe = createPendingProbe();
  const gizmo = (
    <ResourceLoaderProvider loader={loader}>
      <probe.Probe />
      <CollisionGizmo shape={shape} color={new THREE.Color(0x00ff88)} opacity={1} />
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(gizmo);
  await settlePendingLoads(probe);
  await renderer.update(gizmo);
  const hasLines = renderer.scene.findAllByType('LineSegments').length > 0;
  const positions = hasLines ? linePositions(renderer) : new Float32Array(0);
  return { positions, meshCount: renderer.scene.findAllByType('Mesh').length };
}

describe.each<Shape3DClass>([
  'BoxShape3D',
  'SphereShape3D',
  'CylinderShape3D',
  'CapsuleShape3D',
  'WorldBoundaryShape3D',
  'HeightMapShape3D',
  'SeparationRayShape3D',
])('<CollisionGizmo> %s', (type) => {
  it.each(godotDebugLinesFor(type))('draws every vertex Godot draws for $name', async ({ shape, lines }) => {
    const { positions, meshCount } = await drawn(shape);
    expect(positions).toHaveLength(lines.length);
    lines.forEach((value, index) => expect(positions[index]).toBeCloseTo(value, 4));
    expect(meshCount).toBe(0);
  });
});

describe.each<Shape3DClass>(['ConcavePolygonShape3D', 'ConvexPolygonShape3D'])(
  '<CollisionGizmo> %s',
  (type) => {
    it.each(godotDebugLinesFor(type))('draws every edge Godot draws for $name', async ({ shape, lines }) => {
      const { positions, meshCount } = await drawn(shape);
      expect(undirectedEdges(positions)).toEqual(undirectedEdges(lines));
      expect(meshCount).toBe(0);
    });
  }
);
