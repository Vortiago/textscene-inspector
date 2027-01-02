import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CulledInstance } from './visibilityRange/culledInstance';
import { partsPlacement } from './visibilityRange/placements';
import { applyShadowCasting, shadowCastingEffects } from './shadowCasting';
import { castsShadowUserData } from '../shaders/pipeline/castsShadow';
import { ShadowCastingSetting } from '../godot/rendering/rendering';
import {
  castsFrom,
  drawShadowGroup,
  drawsColour,
  TEST_CAMERA as camera,
  TEST_SHADOW_CAMERA as shadowCamera,
} from './testing/threePasses';
import { setShadowCameraMask } from '../shaders/shadows/casterVolume';
import { setVisualLayers } from './visualLayers';
import { surfaceDrawHooks, UNRANGED_INSTANCE, type CastRule, type DrawnInstance } from './surfaceDrawHooks';
import { repeatInstanceOf } from '../shaders/pipeline/repeats/repeatSources';
import { RepeatedDraw } from '../shaders/pipeline/repeats/repeatedDraw';
import { appendSurfaceLods } from '../resources/meshes/surfaceLods';
import { countUncountedDraws, subtractUncountedDraws } from './frameProfile/uncountedDraws';

const CASTING = 0;
const NOT_CASTING = 1;

/** One draw group per shadow-pass membership: a surface that casts, then one that records no shadow pass. */
function surfacesMesh(castShadow: number | undefined = ShadowCastingSetting.ON): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const materials = [
    new THREE.MeshStandardMaterial(),
    new THREE.MeshStandardMaterial({ userData: castsShadowUserData(false) }),
  ];
  materials.forEach((_material, i) => geometry.addGroup(i * 6, 6, i));
  const mesh = new THREE.Mesh(geometry, materials);
  applyShadowCasting(mesh, shadowCastingEffects(castShadow));
  return mesh;
}

describe('surfaceDrawHooks — shadow pass membership', () => {
  it('draws nothing into the shadow map for a surface that records no shadow pass', () => {
    expect(castsFrom(surfacesMesh(), NOT_CASTING)).toBe(false);
  });

  it('draws a surface that records no membership, as an opaque one', () => {
    expect(castsFrom(surfacesMesh(), CASTING)).toBe(true);
  });

  it('hands the shared geometry back with its draw range', () => {
    const mesh = surfacesMesh();
    const count = mesh.geometry.drawRange.count;
    castsFrom(mesh, NOT_CASTING);
    expect(mesh.geometry.drawRange.count).toBe(count);
  });
});

describe('surfaceDrawHooks — the layers of a shadow camera', () => {
  it.each([
    [1, 1, true],
    [2, 1, false],
    [6, 2, true],
    [0x80000000, 0xffffffff, true],
    [1, 0, false],
  ])(
    'draws a caster three tests no frustum for on layers %i into a mask of %i: %s',
    (layers, mask, casts) => {
      const mesh = surfacesMesh();
      mesh.frustumCulled = false;
      setVisualLayers(mesh, layers);
      const masked = shadowCamera.clone();
      setShadowCameraMask(masked, mask);
      expect(drawShadowGroup(mesh, camera, masked, CASTING, (state) => state.draws)).toBe(casts);
    }
  );
});

describe('surfaceDrawHooks — cast_shadow', () => {
  it('keeps DOUBLE_SIDED forcing both faces into the depth pass', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.DOUBLE_SIDED);
    const side = drawShadowGroup(mesh, camera, shadowCamera, CASTING, (s) => s.depthMaterial!.side);
    expect(side).toBe(THREE.DoubleSide);
  });

  it('keeps the material cull for ON', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.ON);
    const side = drawShadowGroup(mesh, camera, shadowCamera, CASTING, (s) => s.depthMaterial!.side);
    expect(side).toBe(THREE.FrontSide);
  });

  it('SHADOWS_ONLY draws nothing in the colour pass', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.SHADOWS_ONLY);
    expect(drawsColour(mesh, CASTING)).toBe(false);
  });

  it('SHADOWS_ONLY hands the shared geometry back with its draw range', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.SHADOWS_ONLY);
    const count = mesh.geometry.drawRange.count;
    drawsColour(mesh, CASTING);
    expect(mesh.geometry.drawRange.count).toBe(count);
  });

  it('SHADOWS_ONLY still casts from a casting group', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.SHADOWS_ONLY);
    expect(castsFrom(mesh, CASTING)).toBe(true);
  });

  it('ON draws the colour pass', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.ON);
    expect(drawsColour(mesh, CASTING)).toBe(true);
  });
});

describe('surfaceDrawHooks — identity', () => {
  it('returns the same hooks for the same cast_shadow, so a mesh prop never churns', () => {
    const first = shadowCastingEffects(ShadowCastingSetting.ON);
    const second = shadowCastingEffects(ShadowCastingSetting.ON);
    expect(second.onBeforeRender).toBe(first.onBeforeRender);
    expect(second.onBeforeShadow).toBe(first.onBeforeShadow);
  });
});

describe('surfaceDrawHooks — mesh LOD', () => {
  /** A quad of two triangles whose one LOD draws one. */
  function quadWithLod(): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geometry.setIndex([0, 2, 1, 1, 2, 3]);
    appendSurfaceLods(geometry, [[{ edgeLength: 1, indices: [0, 1, 2] }]], [0]);
    return new THREE.Mesh(geometry);
  }

  it('counts the triangles the picked LOD leaves out of the colour draw', () => {
    const mesh = quadWithLod();
    const scene = new THREE.Scene();
    const hooks = surfaceDrawHooks(
      { drawsColour: true, shadowSide: (material) => material.side },
      { ...UNRANGED_INSTANCE, pickColourLod: (lods) => lods[0]! }
    );
    const renderer = {
      domElement: { width: 100 },
      getRenderTarget: () => null,
    } as unknown as THREE.WebGLRenderer;

    countUncountedDraws(scene, null);
    hooks.onBeforeRender.call(
      mesh,
      renderer,
      scene,
      camera,
      mesh.geometry,
      mesh.material as THREE.Material,
      null!
    );
    hooks.onAfterRender.call(
      mesh,
      renderer,
      scene,
      camera,
      mesh.geometry,
      mesh.material as THREE.Material,
      null!
    );

    const counts = { objects: 1, primitives: 2 };
    subtractUncountedDraws(counts);

    expect(counts).toEqual({ objects: 1, primitives: 1 });
  });
});

describe('surfaceDrawHooks — occlusion culling', () => {
  function occludedMesh(): THREE.Mesh {
    const mesh = surfacesMesh();
    const occluded = { ...UNRANGED_INSTANCE, isOccluded: true };
    return Object.assign(
      mesh,
      surfaceDrawHooks({ drawsColour: true, shadowSide: (material) => material.side }, occluded)
    );
  }

  it('draws no colour for an occluded instance (renderer_scene_cull.cpp:2853)', () => {
    expect(drawsColour(occludedMesh(), CASTING)).toBe(false);
  });

  it('still casts the shadow of an occluded instance, whose shadow cull reads no occlusion (:3139)', () => {
    expect(castsFrom(occludedMesh(), CASTING)).toBe(true);
  });

  it("leaves an occluded instance's surface out of the view's counts, as Godot's cull does", () => {
    expect(colourPassCounts(occludedMesh())).toEqual({ objects: 0, primitives: 0 });
  });
});

describe('surfaceDrawHooks — SHADOWS_ONLY counts', () => {
  it("leaves the surface out of the view's counts, as Godot lists no colour draw (renderer_scene_cull.cpp:2907)", () => {
    expect(colourPassCounts(surfacesMesh(ShadowCastingSetting.SHADOWS_ONLY))).toEqual({
      objects: 0,
      primitives: 0,
    });
  });
});

/** The view's counts after `mesh` draws its casting group, from one counted object of two triangles. */
function colourPassCounts(mesh: THREE.Mesh): { objects: number; primitives: number } {
  mesh.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36), 3));
  const scene = new THREE.Scene();
  const renderer = {
    getRenderTarget: () => null,
    renderBufferDirect: () => {},
  } as unknown as THREE.WebGLRenderer;
  const group = mesh.geometry.groups[CASTING]! as never;
  const material = mesh.material as THREE.Material;
  countUncountedDraws(scene, null);
  mesh.onBeforeRender(renderer, scene, camera, mesh.geometry, material, group);
  mesh.onAfterRender(renderer, scene, camera, mesh.geometry, material, group);
  const counts = { objects: 1, primitives: 2 };
  subtractUncountedDraws(counts);
  return counts;
}

describe('surfaceDrawHooks — repeats', () => {
  const repeatOf = (rule: CastRule, instance: DrawnInstance) =>
    repeatInstanceOf(Object.assign(new THREE.Mesh(), surfaceDrawHooks(rule, instance)))!;
  const DRAWS_COLOUR: CastRule = { drawsColour: true, shadowSide: (material) => material.side };

  it('tells the repeat rule its colour draws are skipped, as its hooks skip them', () => {
    expect(repeatOf(DRAWS_COLOUR, { ...UNRANGED_INSTANCE, isOccluded: true }).isDrawn()).toBe(false);
    expect(repeatOf({ ...DRAWS_COLOUR, drawsColour: false }, UNRANGED_INSTANCE).isDrawn()).toBe(false);
    expect(repeatOf(DRAWS_COLOUR, UNRANGED_INSTANCE).isDrawn()).toBe(true);
  });

  it('marks the hooks that every unranged draw shares, as they stand for no one instance', () => {
    expect(repeatInstanceOf(surfacesMesh())!.isShared).toBe(true);
  });

  it("leaves the hooks of one instance's draws unshared", () => {
    expect(repeatOf(DRAWS_COLOUR, { ...UNRANGED_INSTANCE }).isShared).toBeFalsy();
  });

  it("tells the depth sort the instance's sorting and node pose", () => {
    const sorting = { offset: 2, usesAabbCenter: false };
    const nodeMatrixWorld = (target: THREE.Matrix4) => (target.makeTranslation(1, 2, 3), true);
    const repeat = repeatOf(DRAWS_COLOUR, { ...UNRANGED_INSTANCE, sorting, nodeMatrixWorld });
    const pose = new THREE.Matrix4();

    expect([repeat.sorting!(), repeat.nodeMatrixWorld!(pose), pose.elements[14]]).toEqual([sorting, true, 3]);
  });

  it('uses the whole instance for repeats, including a moved node and its cull margin', () => {
    const instance = new CulledInstance();
    const node = new THREE.Group();
    instance.placement = partsPlacement({ current: node }, [
      new THREE.BoxGeometry(),
      new THREE.BoxGeometry().translate(4, 0, 0),
    ]);
    const repeat = repeatOf(DRAWS_COLOUR, instance);
    const box = new THREE.Box3();
    repeat.worldBox(box);
    expect([box.min.x, box.max.x]).toEqual([-0.5, 4.5]);
    node.matrixWorld.makeTranslation(3, 0, 0);
    instance.extraCullMargin = 2;
    repeat.worldBox(box);
    expect([box.min.x, box.max.x]).toEqual([0.5, 9.5]);
  });

  it("gives the depth sort Godot's defaults for an instance with no range", () => {
    expect(repeatOf(DRAWS_COLOUR, UNRANGED_INSTANCE).sorting!()).toEqual({ offset: 0, usesAabbCenter: true });
  });

  it('tells the repeat rule its colour LOD, counted from 1 past the full surface', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geometry.setIndex([0, 2, 1, 1, 2, 3]);
    appendSurfaceLods(
      geometry,
      [
        [
          { edgeLength: 1, indices: [0, 1, 2] },
          { edgeLength: 2, indices: [0, 1, 3] },
        ],
      ],
      [0]
    );
    const repeat = repeatOf(DRAWS_COLOUR, { ...UNRANGED_INSTANCE, pickColourLod: (lods) => lods[1]! });

    expect(repeat.lodIndex(geometry, null, 100)).toBe(2);
  });
});

describe('an instance with no range', () => {
  it('leaves its box to the drawn object, for the repeat rule and for the shadow cull', () => {
    const mesh = new THREE.Mesh();
    mesh.onBeforeRender = surfaceDrawHooks(
      { drawsColour: true, shadowSide: (material) => material.side },
      UNRANGED_INSTANCE
    ).onBeforeRender;
    const box = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));

    repeatInstanceOf(mesh)!.worldBox(box);

    expect(box.isEmpty()).toBe(true);
    expect(UNRANGED_INSTANCE.worldBox).toBeUndefined();
  });
});

describe('a repeated draw whose first member a nested render culled or refitted after the sort', () => {
  const RENDERER = {
    domElement: { width: 100 },
    getRenderTarget: () => null,
  } as unknown as THREE.WebGLRenderer;

  function drawnRangeOf(instance: DrawnInstance, sortedLodIndex: number): number {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geometry.setIndex([0, 2, 1, 1, 2, 3]);
    appendSurfaceLods(geometry, [[{ edgeLength: 1, indices: [0, 1, 2] }]], [0]);
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(geometry, material);
    const run = new RepeatedDraw(geometry);
    run.start(mesh, sortedLodIndex);
    const hooks = surfaceDrawHooks({ drawsColour: true, shadowSide: (material) => material.side }, instance);
    const scene = new THREE.Scene();
    hooks.onBeforeRender.call(mesh, RENDERER, scene, camera, run.geometry, material, null!);
    const { count } = run.geometry.drawRange;
    hooks.onAfterRender.call(mesh, RENDERER, scene, camera, run.geometry, material, null!);
    return count;
  }

  it('still draws every member the sort kept', () => {
    expect(drawnRangeOf({ ...UNRANGED_INSTANCE, isVisible: false }, 0)).toBe(6);
  });

  it('draws the LOD the sort grouped them by', () => {
    expect(drawnRangeOf({ ...UNRANGED_INSTANCE, pickColourLod: () => null }, 1)).toBe(3);
  });
});
