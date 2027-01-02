import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ShadowCastingSetting as Cast } from '../../godot/rendering/rendering';
import { appendSurfaceLods } from '../../resources/meshes/surfaceLods';
import {
  applyShadowCasting,
  rangedShadowCastingEffects,
  shadowCastingEffects,
} from '../../r3f/shadowCasting';
import { UNRANGED_INSTANCE } from '../../r3f/surfaceDrawHooks';
import type { Drawable } from '../pipeline/drawable';
import { repeatedDrawOf } from '../pipeline/repeats/repeatedDraw';
import { INSTANCES_PER_DRAW } from '../spatial/instanceData';
import { transpileSpatial } from '../spatial/transpileSpatial';
import { castGodotShadows } from './godotCasters';
import { listsCaster, ShadowList } from './shadowList';
import { boxes, plainMaterial, shadows } from './shadowList.testkit';

describe('listsCaster', () => {
  it.each(['mobile', 'gl_compatibility', 'forward_plus'] as const)(
    'respects the %s project method',
    (renderingMethod) => {
      const { material } = transpileSpatial('shader_type spatial;', { renderingMethod });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
      castGodotShadows(mesh);
      expect(listsCaster(mesh)).toBe(renderingMethod === 'forward_plus');
    }
  );

  it('leaves all groups of a mixed mesh with three', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [plainMaterial(), new THREE.MeshStandardMaterial()]);
    castGodotShadows(mesh);
    expect(listsCaster(mesh)).toBe(false);
  });

  it('leaves an unknown hook in charge of its object', () => {
    const mesh = boxes()[0]!;
    expect(listsCaster(mesh)).toBe(true);
    mesh.onAfterShadow = THREE.Object3D.prototype.onAfterShadow;
    expect(listsCaster(mesh)).toBe(false);
  });

  it.each([
    ['MultiMesh', () => new THREE.InstancedMesh(new THREE.BoxGeometry(), plainMaterial(), 2)],
    ['skinned', () => new THREE.SkinnedMesh(new THREE.BoxGeometry(), plainMaterial())],
    [
      'blend shape',
      () => {
        const geometry = new THREE.BoxGeometry();
        geometry.morphAttributes.position = [geometry.getAttribute('position').clone()];
        return new THREE.Mesh(geometry, plainMaterial());
      },
    ],
  ] as const)('keeps a %s caster on its own buffers', (_, create) => {
    const mesh = create();
    castGodotShadows(mesh);
    expect(listsCaster(mesh)).toBe(false);
  });
});

describe('ShadowList', () => {
  type Box = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  // render_forward_clustered.cpp:866-896
  it.each<[string, (box: Box) => void]>([
    [
      'a mirrored transform',
      (box) => {
        box.scale.x = -1;
      },
    ],
    [
      'another surface geometry',
      (box) => {
        box.geometry = new THREE.BoxGeometry();
      },
    ],
    [
      'a second material using the same depth shader',
      (box) => {
        box.material = plainMaterial();
      },
    ],
    [
      'another depth layer',
      (box) => {
        box.position.z = -15;
      },
    ],
    ['a different shadow side', (box) => applyShadowCasting(box, shadowCastingEffects(Cast.DOUBLE_SIDED))],
    [
      'a different shadow LOD',
      (box) => {
        box.geometry.clearGroups();
        appendSurfaceLods(box.geometry, [[{ edgeLength: 1, indices: [0, 1, 2] }]], [0]);
        applyShadowCasting(
          box,
          rangedShadowCastingEffects(Cast.ON, { ...UNRANGED_INSTANCE, pickShadowLod: (lods) => lods[0]! })
        );
      },
    ],
  ])('ends a run at %s', (_, change) => {
    const pair = boxes();
    for (const box of pair) applyShadowCasting(box, shadowCastingEffects(Cast.ON));
    change(pair[1]!);
    const list = shadows(new THREE.Scene().add(...pair), new ShadowList());
    expect(list.objects).toBe(2);
    expect(list.draws).toHaveLength(2);
    for (const draw of list.draws) expect(repeatedDrawOf(draw.geometry)).toBeUndefined();
  });

  it.each([
    [THREE.Mesh, THREE.LineSegments, 2],
    [THREE.Points, THREE.Mesh, 2],
    [THREE.Line, THREE.LineSegments, 2],
    [THREE.LineLoop, THREE.Line, 2],
    [THREE.LineLoop, THREE.LineSegments, 2],
    [THREE.LineSegments, THREE.LineSegments, 1],
  ] as const)('uses the native draw modes of %s and %s with shared buffers', (first, second, count) => {
    const geometry = new THREE.BoxGeometry();
    const material = plainMaterial();
    const scene = new THREE.Scene();
    const primitives: (new (geometry: THREE.BufferGeometry, material: THREE.Material) => Drawable)[] = [
      first,
      second,
    ];
    for (const Primitive of primitives) {
      const caster = new Primitive(geometry, material);
      caster.position.z = -4;
      caster.castShadow = true;
      castGodotShadows(caster);
      scene.add(caster);
    }
    const list = shadows(scene);
    expect(list.objects).toBe(2);
    expect(list.draws).toHaveLength(count);
  });

  it('starts a new draw after one block of members', () => {
    const casters = boxes(INSTANCES_PER_DRAW + 1);
    const list = shadows(new THREE.Scene().add(...casters), new ShadowList());
    expect(list.draws).toHaveLength(2);
    expect(repeatedDrawOf(list.draws[0]!.geometry)!.members).toEqual(casters.slice(0, -1));
    expect(list.draws[1]!.object).toBe(casters.at(-1));
  });

  it('respects off, shadows only and colour occlusion independently of a colour draw', () => {
    const casters = boxes(4);
    applyShadowCasting(casters[3]!, shadowCastingEffects(Cast.ON));
    applyShadowCasting(casters[0]!, shadowCastingEffects(Cast.OFF));
    applyShadowCasting(casters[1]!, shadowCastingEffects(Cast.SHADOWS_ONLY));
    applyShadowCasting(
      casters[2]!,
      rangedShadowCastingEffects(Cast.ON, { ...UNRANGED_INSTANCE, isOccluded: true })
    );
    const list = shadows(new THREE.Scene().add(...casters), new ShadowList());
    expect(list.draws).toHaveLength(1);
    expect(repeatedDrawOf(list.draws[0]!.geometry)!.members).toEqual(casters.slice(1));
  });

  it('culls anew after a transform, layer, material visibility or tree edit', () => {
    const casters = boxes(3);
    const scene = new THREE.Scene().add(...casters);
    const list = new ShadowList();
    expect(shadows(scene, list).objects).toBe(3);
    casters[0]!.layers.set(7);
    casters[1]!.position.x = 100;
    expect(shadows(scene, list).draws.map((draw) => draw.object)).toEqual([casters[2]]);
    casters[1]!.position.x = 0;
    casters[2]!.removeFromParent();
    expect(shadows(scene, list).draws.map((draw) => draw.object)).toEqual([casters[1]]);
    expect(list.objects).toBe(1);
    casters[1]!.material.visible = false;
    expect(shadows(scene, list).objects).toBe(0);
  });

  it('keeps different groups apart even with the same material in each slot', () => {
    const material = plainMaterial();
    const geometry = new THREE.BoxGeometry();
    const mats = geometry.groups.map(() => material);
    const scene = new THREE.Scene();
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(geometry, mats);
      mesh.position.z = -4;
      applyShadowCasting(mesh, shadowCastingEffects(Cast.ON));
      scene.add(mesh);
    }
    const list = shadows(scene);
    expect(list.draws.map((draw) => draw.group)).toEqual(geometry.groups);
    for (const draw of list.draws) expect(repeatedDrawOf(draw.geometry)!.members).toEqual(scene.children);
  });
});
