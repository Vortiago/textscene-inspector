import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ClusterElement } from '../../../godot/rendering/clusterElement.js';
import { buildCluster, buildClusterMasks, ClusterWords, type ClusterBox, type Cluster } from './cluster.js';

/** A camera at the origin looking down -Z, as Godot's default camera. */
function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(90, 1, 0.05, 32);
  view.updateMatrixWorld();
  return view;
}

const VIEW = { camera: camera(), width: 128, height: 128 };

function box(type: ClusterBox['type'], x: number, y: number, z: number, half = 1): ClusterBox {
  return {
    type,
    transform: new THREE.Matrix4().makeTranslation(x, y, z),
    halfSize: new THREE.Vector3(half, half, half),
  };
}

/** The element bits of tile `x, y` for `type`, as `cluster_buffer` holds them. */
function bitsAt(cluster: Cluster, type: number, x: number, y: number): number {
  return cluster.words[tileOffset(cluster, type, x, y)]!;
}

/** The depth slice word `slice` of tile `x, y` for `type`: lowest index, and highest plus one. */
function sliceAt(cluster: Cluster, type: number, x: number, y: number, slice: number): number {
  return cluster.words[tileOffset(cluster, type, x, y) + cluster.maxElementsDiv32 + slice]!;
}

function tileOffset(cluster: Cluster, type: number, x: number, y: number): number {
  const tiles = cluster.width * cluster.height;
  return (x + cluster.width * y + type * tiles) * (cluster.maxElementsDiv32 + 32);
}

describe('one cluster texel per tile and depth slice', () => {
  const { OMNI_LIGHT, SPOT_LIGHT, DECAL, REFLECTION_PROBE } = ClusterElement;
  const channels = [OMNI_LIGHT, SPOT_LIGHT, DECAL, REFLECTION_PROBE];
  const view = { ...VIEW, width: 32, height: 32 };

  it('falls back for an area light or a 33rd row even when earlier boxes miss the view', () => {
    const hidden = box(OMNI_LIGHT, 0, 0, 8);
    const overflow = [...Array.from({ length: 32 }, () => hidden), box(OMNI_LIGHT, 0, 0, -8)];
    const storage = new ClusterWords();
    const held = buildCluster(view, [], undefined, storage).words;
    for (const boxes of [overflow, [box(ClusterElement.AREA_LIGHT, 0, 0, -8)]]) {
      const result = buildClusterMasks(view, boxes, storage);
      expect(result.packed).toBe(false);
      expect(result.words).toBe(held);
      expect(result.words).toEqual(buildCluster(view, boxes).words);
    }
    expect(buildClusterMasks(view, [], storage).words.every((word) => !word)).toBe(true);
  });

  it('intersects the whole tile mask with the slice range, including holes and bit 31', () => {
    const boxes = Array.from({ length: 32 }, () => box(OMNI_LIGHT, 0, 0, -8));
    boxes[0] = box(OMNI_LIGHT, 0, 0, -20);
    boxes[1] = box(OMNI_LIGHT, 0, 0, 8);
    boxes[3] = box(OMNI_LIGHT, 0, 0, -20);
    boxes[4] = box(OMNI_LIGHT, 0, 0, 8);
    const { words } = buildClusterMasks(view, boxes);
    // Slice 8 starts at 2. Index 3 touches the tile in a different slice. Index 4 misses the tile.
    expect(words[8 * 4]).toBe(0xffffffec);
    expect(words[20 * 4]).toBe(0b1101);
    expect(words[0]).toBe(0);
  });

  it('keeps a full word and the high bit alone, then clears the reused storage', () => {
    const storage = new ClusterWords();
    const tiles = new ClusterWords();
    const boxes = Array.from({ length: 32 }, () => box(SPOT_LIGHT, 0, 0, -8));
    const first = buildClusterMasks(view, boxes, storage, tiles);
    expect(first.words[8 * 4 + 1]).toBe(0xffffffff);
    boxes.fill(box(SPOT_LIGHT, 0, 0, 8), 0, 31);
    const next = buildClusterMasks(view, boxes, storage, tiles);
    expect(next.words).toBe(first.words);
    expect(next.words[8 * 4 + 1]).toBe(0x80000000);
    expect(buildClusterMasks(view, [], storage, tiles).words.every((word) => !word)).toBe(true);
  });

  it.each([camera(), new THREE.OrthographicCamera(-8, 8, 8, -8, 0.05, 32)])(
    'matches every clipped channel under a $type',
    (camera) => {
      const boxes = channels.flatMap((type, channel) =>
        Array.from({ length: 32 - channel }, (_, i) =>
          box(type, (i % 9) - 4, (i % 5) - 2, -(i % 13) - 2 - channel, (i % 4) + 1)
        )
      );
      const view = { camera, width: 97, height: 65 };
      const full = buildCluster(view, boxes);
      const expected = [];
      for (let y = 0; y < full.height; y++)
        for (let x = 0; x < full.width; x++)
          for (let z = 0; z < 32; z++)
            for (const type of channels) {
              const range = sliceAt(full, type, x, y, z);
              const bits = bitsAt(full, type, x, y);
              let mask = 0;
              for (let i = range & 0xffff; i < range >>> 16; i++) mask |= bits & (1 << i);
              expected.push(mask >>> 0);
            }
      expect(buildClusterMasks(view, boxes).words).toEqual(new Uint32Array(expected));
    }
  );
});

describe('the cluster buffer of a view', () => {
  it("holds tiles of 32 pixels, five element types with 4.7.2's area lights, and 512 elements of each by default", () => {
    const cluster = buildCluster(VIEW, []);

    expect([cluster.shift, cluster.width, cluster.height, cluster.maxElementsDiv32]).toEqual([5, 4, 4, 16]);
    expect(cluster.typeSize).toBe(4 * 4 * (16 + 32));
    expect(cluster.words).toHaveLength(4 * 4 * 5 * 48);
    expect(cluster.words.every((word) => word === 0)).toBe(true);
  });

  it('reuses matching storage and clears all marks when the last light disappears', () => {
    const first = buildCluster(VIEW, [box(ClusterElement.OMNI_LIGHT, 0, 0, -8)]);
    expect(first.words.some(Boolean)).toBe(true);
    const empty = buildCluster(VIEW, [], undefined, first.words);
    expect(empty.words).toBe(first.words);
    expect(empty.words.some(Boolean)).toBe(false);
  });

  it('allocates on resize and keeps standalone results independent', () => {
    const first = buildCluster(VIEW, []);
    const next = buildCluster(VIEW, []);
    expect(next.words).not.toBe(first.words);
    const larger = buildCluster({ ...VIEW, height: 256 }, [], undefined, first.words);
    expect(larger.words.length).toBe(first.words.length * 2);
  });

  it('keeps the first and last indices of a sparse depth slice across bit words', () => {
    const offscreen = box(ClusterElement.DECAL, 50, 0, -8);
    const visible = box(ClusterElement.DECAL, 0, 0, -8);
    const boxes = Array<ClusterBox>(65).fill(offscreen);
    boxes[3] = boxes[31] = boxes[64] = visible;
    const cluster = buildCluster(VIEW, boxes);
    expect(sliceAt(cluster, ClusterElement.DECAL, 1, 1, 7)).toBe(3 | (65 << 16));
  });

  it('marks a box ahead of the camera in the tiles it covers and no other', () => {
    // Half size 1 at depth 8 under a 90 degree view spans 1/8 of each half: 48 to 80 px.
    const cluster = buildCluster(VIEW, [box(ClusterElement.DECAL, 0, 0, -8)]);

    expect(bitsAt(cluster, ClusterElement.DECAL, 1, 1)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 2, 2)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 0, 0)).toBe(0);
    expect(bitsAt(cluster, ClusterElement.DECAL, 3, 3)).toBe(0);
    expect(bitsAt(cluster, ClusterElement.REFLECTION_PROBE, 1, 1)).toBe(0);
  });

  it('marks the depth slices from the nearest to the farthest corner, with the index range', () => {
    // Depths 7 to 9 of 32: slices 7 to 9 (cluster_render.glsl, floor(depth / z_far * 32)).
    const cluster = buildCluster(VIEW, [box(ClusterElement.REFLECTION_PROBE, 0, 0, -8)]);

    const range = 0 | (1 << 16);
    expect(sliceAt(cluster, ClusterElement.REFLECTION_PROBE, 1, 1, 6)).toBe(0);
    expect(sliceAt(cluster, ClusterElement.REFLECTION_PROBE, 1, 1, 7)).toBe(range);
    expect(sliceAt(cluster, ClusterElement.REFLECTION_PROBE, 1, 1, 9)).toBe(range);
    expect(sliceAt(cluster, ClusterElement.REFLECTION_PROBE, 1, 1, 10)).toBe(0);
  });

  it('numbers each element within its type in the order given', () => {
    const cluster = buildCluster(VIEW, [
      box(ClusterElement.DECAL, 0, 0, -8),
      box(ClusterElement.REFLECTION_PROBE, 0, 0, -8),
      box(ClusterElement.DECAL, 0, 0, -8),
    ]);

    expect(bitsAt(cluster, ClusterElement.DECAL, 1, 1)).toBe(0b11);
    expect(bitsAt(cluster, ClusterElement.REFLECTION_PROBE, 1, 1)).toBe(0b1);
    expect(sliceAt(cluster, ClusterElement.DECAL, 1, 1, 7)).toBe(0 | (2 << 16));
  });

  it('marks nothing for a box behind the camera', () => {
    const cluster = buildCluster(VIEW, [box(ClusterElement.DECAL, 0, 0, 8)]);

    expect(cluster.words.every((word) => word === 0)).toBe(true);
  });

  it('keeps clipped, hidden and disjoint boxes separate after a move in the same word array', () => {
    const kind = ClusterElement.DECAL;
    const near = box(kind, 0, 0, 0, 2);
    const hidden = box(kind, 0, 0, 4);
    const right = box(kind, 6, 6, -8, 0.25);
    const boxes = [near, hidden, right];
    const { words } = buildCluster(VIEW, boxes);
    near.transform.makeTranslation(0, 0, 9);
    hidden.transform.makeTranslation(-6, -6, -8);
    const moved = buildCluster(VIEW, boxes, undefined, words);

    expect(moved.words).toBe(words);
    expect(bitsAt(moved, kind, 0, 3)).toBe(0b010);
    expect(bitsAt(moved, kind, 3, 0)).toBe(0b100);
    expect(bitsAt(moved, kind, 1, 1)).toBe(0);
    expect(sliceAt(moved, kind, 3, 0, 0)).toBe(0);
    expect(sliceAt(moved, kind, 3, 0, 8)).toBe(2 | (3 << 16));
    expect(moved.words).toEqual(buildCluster(VIEW, boxes).words);
  });

  it('replaces near-plane, cone, sphere and box coverage across projections and in-place edits', () => {
    const kind = ClusterElement.SPOT_LIGHT;
    const close = { ...box(kind, 0, 0, -1, 3), shape: 'sphere' as const };
    const thin = box(kind, 0, 0, -8);
    thin.halfSize.set(6, 0.3, 0.1);
    thin.transform.multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 4));
    const cone = { ...box(kind, 0, 0, -8, 3), shape: 'cone' as const };
    cone.transform.multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    const sphere = { ...box(kind, 0, 0, -8, 3), shape: 'sphere' as const };
    const near = { ...box(kind, 0, 0, -1, 2), shape: 'cone' as const };
    const point = box(kind, 2, 1, -8, 0);
    const items = [close, sphere, cone, thin, near, point, sphere, thin, cone];
    const perspective = camera();
    const orthographic = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.05, 32);
    let storage: Uint32Array | undefined;
    for (const lens of [perspective, orthographic, perspective]) {
      const view = { camera: lens, width: 156, height: 129 };
      const individual = items.map((item) => buildCluster(view, [item]));
      const batch = buildCluster(view, items, undefined, storage);
      if (storage) expect(batch.words).toBe(storage);
      storage = batch.words;
      for (let y = 0; y < batch.height; y++)
        for (let x = 0; x < batch.width; x++) {
          const bits = individual.reduce((mask, one, i) => mask | (bitsAt(one, kind, x, y) << i), 0);
          expect(bitsAt(batch, kind, x, y)).toBe(bits);
        }
      items.reverse();
      cone.transform.setPosition(1, -1, -5);
      sphere.halfSize.setScalar(1.5);
      lens.setViewOffset(180, 144, 18, 7, view.width, view.height);
    }
  });

  it('marks every tile from the first slice for a box that holds the camera', () => {
    const cluster = buildCluster(VIEW, [box(ClusterElement.DECAL, 0, 0, -1, 4)]);

    expect(bitsAt(cluster, ClusterElement.DECAL, 0, 0)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 3, 3)).toBe(1);
    expect(sliceAt(cluster, ClusterElement.DECAL, 0, 0, 0)).toBe(1 << 16);
  });

  it('marks a wide box that crosses the camera plane, past the 32-bit pixel range', () => {
    // Its edges cross depth 0.0001 about 6e9 px off-centre, past what a shift by CLUSTER_SIZE_SHIFT holds.
    const half = 5000;
    const cluster = buildCluster(VIEW, [box(ClusterElement.REFLECTION_PROBE, half + 1, 0, 0, half)]);

    expect(bitsAt(cluster, ClusterElement.REFLECTION_PROBE, 3, 1)).toBe(1);
  });

  it('marks to the last slice a box past the far plane', () => {
    const cluster = buildCluster(VIEW, [box(ClusterElement.DECAL, 0, 0, -31, 2)]);

    expect(sliceAt(cluster, ClusterElement.DECAL, 1, 1, 31)).toBe(1 << 16);
  });

  it('counts tiles from the top of the view, as Vulkan places gl_FragCoord', () => {
    const cluster = buildCluster(VIEW, [box(ClusterElement.DECAL, 0, 6, -8)]);

    expect(bitsAt(cluster, ClusterElement.DECAL, 1, 0)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 1, 3)).toBe(0);
  });

  it('drops the elements of a type past the maximum, as Godot does', () => {
    const boxes = Array.from({ length: 33 }, () => box(ClusterElement.DECAL, 0, 0, -8));
    const cluster = buildCluster(VIEW, boxes, 32);

    expect(cluster.maxElementsDiv32).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 1, 1) >>> 0).toBe(0xffffffff);
    expect(sliceAt(cluster, ClusterElement.DECAL, 1, 1, 7)).toBe(0 | (32 << 16));
  });

  it('marks no tile outside the screen outline of a turned box, though its rectangle covers it', () => {
    const turned = new THREE.Matrix4()
      .makeTranslation(0, 0, -8)
      .multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 4));
    const bar = { type: ClusterElement.DECAL, transform: turned, halfSize: new THREE.Vector3(6, 0.3, 0.3) };
    const cluster = buildCluster(VIEW, [bar]);

    expect(bitsAt(cluster, ClusterElement.DECAL, 3, 0)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 0, 3)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 0, 0)).toBe(0);
    expect(bitsAt(cluster, ClusterElement.DECAL, 3, 3)).toBe(0);
  });

  it('marks no tile a sphere misses at the corner of its column', () => {
    // A sphere of radius 4 at depth 8 spans 30 degrees, and tile 0, 0 starts 35 degrees off the axis.
    const sphere = { ...box(ClusterElement.OMNI_LIGHT, 0, 0, -8, 4), shape: 'sphere' as const };
    const cluster = buildCluster(VIEW, [sphere]);

    expect(bitsAt(cluster, ClusterElement.OMNI_LIGHT, 1, 0)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.OMNI_LIGHT, 0, 1)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.OMNI_LIGHT, 0, 0)).toBe(0);
    expect(bitsAt(cluster, ClusterElement.OMNI_LIGHT, 3, 3)).toBe(0);
  });

  it('reads the camera of a view that holds it on its prototype, as a spatial frame does', () => {
    const sphere = { ...box(ClusterElement.OMNI_LIGHT, 0, 0, -8, 4), shape: 'sphere' as const };
    const cluster = buildCluster(Object.create(VIEW) as typeof VIEW, [sphere]);

    expect(bitsAt(cluster, ClusterElement.OMNI_LIGHT, 1, 0)).toBe(1);
  });

  it('marks a cone by its apex and its rim, not by the box around it', () => {
    // The apex sits at x -4 and the rim of radius 3 at x 4, so the cone stays within 38 px of the middle row.
    const sideways = new THREE.Matrix4()
      .makeTranslation(0, 0, -8)
      .multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    const cone = {
      type: ClusterElement.SPOT_LIGHT,
      transform: sideways,
      halfSize: new THREE.Vector3(3, 3, 4),
      shape: 'cone' as const,
    };
    const cluster = buildCluster(VIEW, [cone]);

    expect(bitsAt(cluster, ClusterElement.SPOT_LIGHT, 3, 1)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.SPOT_LIGHT, 0, 2)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.SPOT_LIGHT, 3, 0)).toBe(0);
    expect(bitsAt(cluster, ClusterElement.SPOT_LIGHT, 0, 3)).toBe(0);
  });

  it('marks no tile a sphere misses in an orthogonal view', () => {
    const orthogonal = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.05, 32);
    orthogonal.updateMatrixWorld();
    const sphere = { ...box(ClusterElement.OMNI_LIGHT, 0, 0, -8, 2.5), shape: 'sphere' as const };
    const cluster = buildCluster({ camera: orthogonal, width: 128, height: 128 }, [sphere]);

    expect(bitsAt(cluster, ClusterElement.OMNI_LIGHT, 1, 0)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.OMNI_LIGHT, 0, 0)).toBe(0);
  });

  it('places an orthogonal view by its box, not by perspective', () => {
    const orthogonal = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.05, 32);
    orthogonal.updateMatrixWorld();
    const cluster = buildCluster({ camera: orthogonal, width: 128, height: 128 }, [
      box(ClusterElement.DECAL, -3, 0, -8, 0.5),
    ]);

    expect(bitsAt(cluster, ClusterElement.DECAL, 0, 1)).toBe(1);
    expect(bitsAt(cluster, ClusterElement.DECAL, 1, 1)).toBe(0);
  });
});
