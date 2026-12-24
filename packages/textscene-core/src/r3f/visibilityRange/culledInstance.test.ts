import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CulledInstance } from './culledInstance';
import { livePlacement, UNPLACED, type InstancePlacement } from './placements';
import {
  GEOMETRY_INSTANCE_DEFAULTS,
  type GeometryInstance3DProperties,
} from '../../nodes/3d/geometryinstance3d/types';
import { NO_VISIBILITY_RANGE } from '../../godot/rendering/visibilityRange';
import { EMPTY_AABB, type Aabb } from '../../godot/math/aabb';
import { applyShadowCasting, rangedShadowCastingEffects } from '../shadowCasting';
import { DirectionalCasterCull } from '../../shaders/shadows/directional/casterPlanes';
import { DirectionalSplitShadow } from '../../shaders/shadows/directional/splitShadow';

const UNIT_BOX: Aabb = { position: { x: -0.5, y: -0.5, z: -0.5 }, size: { x: 1, y: 1, z: 1 } };
const PLACE = { path: 'Root/Box', parentPath: null, order: [0] };

/** A placement at `offset` whose own box is `box`, or one with no box yet for null. */
function placedAt(offset: THREE.Vector3, box: Aabb | null): InstancePlacement {
  return {
    nodeMatrixWorld: (target) => (target.makeTranslation(offset), true),
    ownAabb(target) {
      if (box)
        target.setFromCenterAndSize(
          new THREE.Vector3(),
          new THREE.Vector3(box.size.x, box.size.y, box.size.z)
        );
      return box !== null;
    },
    isVisibleInTree: () => true,
  };
}

function properties(overrides: Partial<GeometryInstance3DProperties> = {}): GeometryInstance3DProperties {
  return { ...GEOMETRY_INSTANCE_DEFAULTS, ...overrides } as GeometryInstance3DProperties;
}

function instanceWith(placement: InstancePlacement, overrides: Partial<GeometryInstance3DProperties> = {}) {
  const instance = new CulledInstance();
  instance.update(PLACE, properties(overrides));
  instance.hasBase = true;
  instance.placement = placement;
  return instance;
}

describe('CulledInstance.isPlaced', () => {
  it('is placed once its pose and its box are known', () => {
    expect(instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX)).isPlaced).toBe(true);
  });

  it('is not placed before its drawer places it (error case)', () => {
    expect(instanceWith(UNPLACED).isPlaced).toBe(false);
  });

  it('is not placed before its geometry exists', () => {
    expect(instanceWith(placedAt(new THREE.Vector3(), null)).isPlaced).toBe(false);
  });

  it('is placed by its custom_aabb before its geometry exists (edge case)', () => {
    const instance = instanceWith(placedAt(new THREE.Vector3(), null), { customAabb: UNIT_BOX });
    expect(instance.isPlaced).toBe(true);
  });
});

describe('CulledInstance.worldBox', () => {
  it('orders the endpoints of each inverted axis after growing a box with a positive side', () => {
    const customAabb = { position: { x: 0, y: 0, z: 0 }, size: { x: -1, y: 1, z: -2 } };
    const instance = instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX), { customAabb });
    const world = new THREE.Box3();
    instance.worldBox(world);
    expect(world.min.toArray()).toEqual([-1, 0, -2]);
    expect(world.max.toArray()).toEqual([0, 1, 0]);
    instance.update(PLACE, properties({ customAabb, extraCullMargin: 0.25 }));
    instance.worldBox(world);
    expect(world.min.toArray()).toEqual([-0.75, -0.25, -1.75]);
    expect(world.max.toArray()).toEqual([-0.25, 1.25, -0.25]);
  });

  it('keeps a box with no positive side out of the index after a small margin', () => {
    const customAabb = { position: { x: 0, y: 0, z: 0 }, size: { x: -1, y: -1, z: -1 } };
    const instance = instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX), {
      customAabb,
      extraCullMargin: 0.25,
    });
    expect(instance.hasIndexableBounds).toBe(false);
    const world = new THREE.Box3();
    instance.worldBox(world);
    expect(world.isEmpty()).toBe(true);
  });

  it('grows a custom AABB before checking whether the box is empty', () => {
    const customAabb = { position: { x: 0, y: 0, z: 0 }, size: { x: -1, y: 1, z: 1 } };
    const instance = instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX), {
      customAabb,
      extraCullMargin: 1,
    });
    const world = new THREE.Box3();
    instance.worldBox(world);
    expect(world.min.toArray()).toEqual([-1, -1, -1]);
    expect(world.max.toArray()).toEqual([0, 2, 2]);
  });

  it('uses the whole node bounds across surfaces and live changes to custom_aabb and extra_cull_margin', () => {
    const instance = instanceWith(placedAt(new THREE.Vector3(2, 0, 0), UNIT_BOX));
    const shadow = rangedShadowCastingEffects(1, instance);
    const face = new THREE.Mesh(new THREE.BoxGeometry());
    const pass = new THREE.Mesh(face.geometry);
    applyShadowCasting(face, shadow);
    applyShadowCasting(pass, shadow);
    const cull = new DirectionalCasterCull();
    const volume = cull.splits[0]!;
    volume.setFromProjectionMatrix(new THREE.Matrix4());
    const results = () => {
      cull.beginPass(4);
      return [face.intersectsFrustum(volume), pass.intersectsFrustum(volume)];
    };
    expect(results()).toEqual([false, false]);
    instance.update(PLACE, properties({ extraCullMargin: 1 }));
    expect(results()).toEqual([true, true]);
    instance.update(
      PLACE,
      properties({ customAabb: { position: { x: -3, y: 0, z: 0 }, size: UNIT_BOX.size } })
    );
    expect(results()).toEqual([true, true]);
    instance.update(PLACE, properties());
    expect(results()).toEqual([false, false]);
    instance.placement = UNPLACED;
    expect(results()).toEqual([true, true]);
    pass.position.x = 5;
    pass.updateMatrixWorld();
    expect(results()).toEqual([true, false]);
  });

  it('measures the node once for all splits, afresh for each light, pose and mesh edit', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry());
    const ref = { current: mesh };
    const instance = instanceWith(livePlacement(ref, ref));
    const measure = vi.spyOn(instance, 'worldBox');
    const shadow = rangedShadowCastingEffects(1, instance);
    const other = new THREE.Mesh(mesh.geometry);
    applyShadowCasting(mesh, shadow);
    applyShadowCasting(other, shadow);
    const sun = new THREE.DirectionalLight();
    const first = new DirectionalSplitShadow();
    const second = new DirectionalSplitShadow();
    const volumes = [0, 2, 4, 6].map((x) =>
      new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().makeTranslation(-x, 0, 0))
    );
    first.placeSplitFrusta(volumes);
    second.placeSplitFrusta(volumes.slice().reverse());
    const selected = (light: DirectionalSplitShadow) => {
      light.updateMatrices(sun);
      return volumes.map((_, slot) => {
        const frustum = light.getFrustum(slot);
        const hit = mesh.intersectsFrustum(frustum);
        expect(other.intersectsFrustum(frustum)).toBe(hit);
        return hit;
      });
    };
    try {
      expect(selected(first)).toEqual([true, false, false, false]);
      expect(selected(second)).toEqual([false, false, false, true]);
      mesh.position.x = 4;
      mesh.updateMatrixWorld();
      expect(selected(first)).toEqual([false, false, true, false]);
      mesh.geometry = new THREE.BoxGeometry(4, 1, 1);
      expect(selected(first)).toEqual([false, true, true, true]);
      expect(measure).toHaveBeenCalledTimes(4);
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it('grows a custom box in local space and releases it after live edits', () => {
    const placement = placedAt(new THREE.Vector3(), UNIT_BOX);
    const instance = instanceWith({
      ...placement,
      nodeMatrixWorld: (target) => {
        target.makeScale(3, 2, 1);
        return true;
      },
    });
    const box = new THREE.Box3();
    instance.update(PLACE, properties({ customAabb: UNIT_BOX, extraCullMargin: 1.5 }));
    instance.worldBox(box);
    expect(box.max.toArray()).toEqual([6, 4, 2]);
    instance.update(PLACE, properties());
    instance.worldBox(box);
    expect(box.max.toArray()).toEqual([1.5, 1, 0.5]);
  });

  it('indexes a point with a positive margin but keeps a missing box empty', () => {
    const instance = instanceWith(placedAt(new THREE.Vector3(), EMPTY_AABB), { extraCullMargin: 1 });
    expect(instance.isIndexed).toBe(true);
    instance.placement = UNPLACED;
    const box = new THREE.Box3();
    instance.worldBox(box);
    expect(box.isEmpty()).toBe(true);
  });

  it('moves its own box by the node pose', () => {
    const box = new THREE.Box3();
    instanceWith(placedAt(new THREE.Vector3(3, 0, 0), UNIT_BOX)).worldBox(box);
    expect(box.getCenter(new THREE.Vector3())).toEqual(new THREE.Vector3(3, 0, 0));
  });

  it('holds the box in 32 bits, as Godot stores it', () => {
    const box = new THREE.Box3();
    instanceWith(placedAt(new THREE.Vector3(2.3, 0, 0), UNIT_BOX)).worldBox(box);
    expect(box.min.x).toBe(Math.fround(Math.fround(2.3) + UNIT_BOX.position.x));
  });

  it('takes custom_aabb in place of its own box', () => {
    const custom: Aabb = { position: { x: 0, y: 0, z: 0 }, size: { x: 2, y: 2, z: 2 } };
    const box = new THREE.Box3();
    instanceWith(placedAt(new THREE.Vector3(3, 0, 0), UNIT_BOX), { customAabb: custom }).worldBox(box);
    expect(box.getCenter(new THREE.Vector3())).toEqual(new THREE.Vector3(4, 1, 1));
  });

  it('writes an empty box while it has no box, whatever the target held (edge case)', () => {
    const box = new THREE.Box3(new THREE.Vector3(1, 1, 1), new THREE.Vector3(2, 2, 2));
    instanceWith(placedAt(new THREE.Vector3(), null)).worldBox(box);
    expect(box.isEmpty()).toBe(true);
  });

  it('keeps a box with no surface a point at the node (edge case)', () => {
    const box = new THREE.Box3();
    instanceWith(placedAt(new THREE.Vector3(0, 2, 0), EMPTY_AABB)).worldBox(box);
    expect([box.min, box.max]).toEqual([new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 2, 0)]);
  });
});

describe('CulledInstance.isIndexed', () => {
  it('indexes a base whose box has a surface', () => {
    expect(instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX)).isIndexed).toBe(true);
  });

  it('does not index an instance with no geometry base (error case)', () => {
    const instance = instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX));
    instance.hasBase = false;
    expect(instance.isIndexed).toBe(false);
  });

  it.each([false, true])('uses the resolved geometry base (%s) with custom_aabb', (resolvedBase) => {
    const instance = instanceWith(placedAt(new THREE.Vector3(), null), { customAabb: UNIT_BOX });
    instance.hasBase = !resolvedBase;
    instance.resolvedBase = resolvedBase;
    expect(instance.isIndexed).toBe(resolvedBase);
  });

  it('does not index an instance hidden in the tree, which Godot unpairs (error case)', () => {
    const instance = instanceWith({
      ...placedAt(new THREE.Vector3(), UNIT_BOX),
      isVisibleInTree: () => false,
    });
    expect(instance.isIndexed).toBe(false);
  });

  it('does not index a base whose box has no surface (edge case)', () => {
    // `renderer_scene_cull.cpp:1675-1681`.
    expect(instanceWith(placedAt(new THREE.Vector3(), EMPTY_AABB)).isIndexed).toBe(false);
  });
});

describe('CulledInstance.apply', () => {
  it('skips unchanged full opacity until a surface joins or the fade changes', () => {
    const instance = instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX));
    const first: number[] = [];
    const second: number[] = [];
    instance.add({ applyFade: (fade) => first.push(fade) });
    instance.apply(true, 1);
    instance.apply(true, 1);
    expect(first).toEqual([1]);
    instance.add({ applyFade: (fade) => second.push(fade) });
    instance.apply(true, 1);
    instance.apply(true, 0.5);
    expect(second).toEqual([1, 0.5]);
    expect(first.at(-1)).toBe(0.5);
  });

  it('fades each surface its drawer adds by the range fade and transparency', () => {
    const instance = instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX), { transparency: 0.5 });
    const fades: number[] = [];
    instance.add({ applyFade: (fade) => fades.push(fade) });

    instance.apply(true, 0.5);

    expect([instance.isVisible, fades]).toEqual([true, [0.25]]);
  });

  it('stops fading a surface its drawer removes (edge case)', () => {
    const instance = instanceWith(placedAt(new THREE.Vector3(), UNIT_BOX));
    const fades: number[] = [];
    instance.add({ applyFade: (fade) => fades.push(fade) })();

    instance.apply(true, 1);

    expect(fades).toEqual([]);
  });
});

describe('CulledInstance.update', () => {
  it('takes the range, transparency and custom_aabb of the node', () => {
    const instance = instanceWith(UNPLACED, { transparency: 0.3, customAabb: UNIT_BOX });
    expect([instance.transparency, instance.customAabb]).toEqual([0.3, UNIT_BOX]);
  });

  it('takes the sorting_offset and sorting_use_aabb_center of the node', () => {
    const sorting = { offset: -3, usesAabbCenter: false };

    expect(instanceWith(UNPLACED, { sorting }).sorting).toEqual(sorting);
  });

  it('keeps its links object while the links hold', () => {
    const instance = instanceWith(UNPLACED);
    const links = instance.links;
    instance.update({ ...PLACE, order: [0] }, properties());
    expect(instance.links).toBe(links);
  });

  it('hands the cull new links when a range appears (edge case)', () => {
    const instance = instanceWith(UNPLACED);
    instance.update(PLACE, properties({ visibilityRange: { ...NO_VISIBILITY_RANGE, end: 10 } }));
    expect(instance.links.hasRange).toBe(true);
  });
});
