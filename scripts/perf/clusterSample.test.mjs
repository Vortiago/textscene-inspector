import * as THREE from 'three';
import { expect, it } from 'vitest';
import * as elements from '../../packages/textscene-core/src/godot/rendering/clusterElement.ts';
import {
  buildCluster,
  buildClusterMasks,
} from '../../packages/textscene-core/src/shaders/spatial/cluster/cluster.ts';
import { FrameRows } from '../../packages/textscene-core/src/shaders/template/frameRows.ts';
import { centreOmniMask, observeCluster } from './clusterSample.mjs';

const view = { camera: new THREE.PerspectiveCamera(90, 1, 0.05, 32), width: 96, height: 96 };
const { OMNI_LIGHT, SPOT_LIGHT, DECAL, REFLECTION_PROBE } = elements.ClusterElement;
function box(type, z = -8) {
  return {
    type,
    transform: new THREE.Matrix4().makeTranslation(0, 0, z),
    halfSize: new THREE.Vector3(1, 1, 1),
  };
}

function record(cluster, changes = []) {
  const rows = new FrameRows(['cluster_buffer']);
  rows.write('cluster_buffer', cluster.words);
  const observer = observeCluster({ cluster, texture: rows.texture, firstRow: 0 }, elements);
  observer.sample();
  for (const next of changes) {
    rows.write('cluster_buffer', next.words);
    observer.sample();
  }
  return observer.summary();
}

it('samples the same centre light bits at depth in both layouts, including the high bit', () => {
  const boxes = [...Array.from({ length: 31 }, () => box(OMNI_LIGHT, 8)), box(OMNI_LIGHT), box(SPOT_LIGHT)];
  for (const cluster of [buildCluster(view, boxes), buildClusterMasks(view, boxes)]) {
    expect(centreOmniMask(cluster, elements, 8)).toBe(0x80000000);
    expect(centreOmniMask(cluster, elements, 0)).toBe(0);
  }
});

it('compares the four clipped lists across layouts including holes, a full mask and bit 31', () => {
  const boxes = [
    ...Array.from({ length: 32 }, () => box(OMNI_LIGHT)),
    ...Array.from({ length: 32 }, (_, i) => box(SPOT_LIGHT, i === 31 ? -8 : 8)),
    box(DECAL),
    box(DECAL, 8),
    box(DECAL),
    box(REFLECTION_PROBE, -20),
    box(REFLECTION_PROBE, -8),
  ];
  const full = record(buildCluster(view, boxes));
  const masks = record(buildClusterMasks(view, boxes));
  expect(masks.clusterMasksSha256).toBe(full.clusterMasksSha256);
  expect(masks.activeClusterBytes).toBeLessThan(full.activeClusterBytes);
  expect(masks.heldFrameRowsBytes).toBeGreaterThanOrEqual(masks.activeClusterBytes);
  expect(masks.frameRowWrites).toBe(0);
});

it('sees an intermediate texture change even when the builder and final frame agree', () => {
  const original = buildClusterMasks(view, [box(DECAL)]);
  const edited = buildClusterMasks(view, [box(REFLECTION_PROBE)]);
  const steady = record(original, [original, original]);
  const moving = record(original, [edited, original]);
  expect(moving.clusterMasksSha256).not.toBe(steady.clusterMasksSha256);
  expect(moving.frameRowWrites).toBe(2);
  expect(steady.frameRowWrites).toBe(0);
});

it('refuses to discard a second word when a sparse workload exceeds its bound', () => {
  const boxes = Array.from({ length: 33 }, () => box(SPOT_LIGHT));
  expect(() => record(buildCluster(view, boxes))).toThrow(/32 rows/);
});
