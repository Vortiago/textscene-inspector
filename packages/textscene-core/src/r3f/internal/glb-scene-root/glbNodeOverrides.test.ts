/**
 * A host scene's overrides on nodes inside a loaded GLB. A shallow override names a GLB node and
 * resolves by name. A deep one carries `instanceSubPath` and resolves through `matchGlbNode`,
 * since Godot's importer invents nodes three's does not.
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyGlbNodeOverrides, resolveGlbAttachments, splitAttachedChildren } from './glbNodeOverrides';
import { flattenGlbObjects } from './glbHierarchy';
import { visualLayersOf } from '../../visualLayers';
import { isMeshInstance, stampMeshInstanceLayers } from '../../../resources/formats/glb/meshInstances';
import { identityTransform3D } from '../../../godot/math/transform3d';
import type { TscnNode } from '../../../parser/types';
import { TscnParser } from '../../../parser/TscnParser';
import { addBoneRig, buildTestGlbGraph, overrideGlb } from './glbGraph.testkit';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import {
  blendShapesGlb,
  type BlendShapesGlbOptions,
} from '../../../resources/formats/glb/testing/blendShapesGlb';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { tagAsLoadedGlb } from '../../../resources/formats/glb/testing/loadedGlbTags';

const override = (name: string, extra: Partial<TscnNode> = {}): TscnNode => ({
  rawProperties: {},
  type: '',
  name,
  properties: {},
  children: [],
  overridesExistingNode: true,
  ...extra,
});

async function imported(options: BlendShapesGlbOptions = {}): Promise<THREE.Object3D> {
  return createGLBMesh(blendShapesGlb({ targetNames: ['lift'], ...options }), NO_SIDECAR);
}

/** The layers of each mesh a camera culls under `root`. */
function meshLayers(root: THREE.Object3D): number[] {
  const layers: number[] = [];
  root.traverse((object) => {
    if (isMeshInstance(object)) layers.push(visualLayersOf(object));
  });
  return layers;
}

describe('applyGlbNodeOverrides blend shapes', () => {
  function write(root: THREE.Object3D, properties: Record<string, string>): void {
    overrideGlb(root, [override('Quad', { rawProperties: properties })]);
  }

  function weights(root: THREE.Object3D): number[][] {
    const result: number[][] = [];
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.morphTargetInfluences) result.push(mesh.morphTargetInfluences);
    });
    return result;
  }

  it.each([1, 2])('sets the named shape on all %i primitives', async (primitiveCount) => {
    const root = await imported({ primitiveCount });

    write(root, { 'blend_shapes/lift': '0.5' });

    expect(weights(root)).toEqual(Array.from({ length: primitiveCount }, () => [0.5]));
  });

  it.each([undefined, ['']])('addresses an unnamed shape as morph_0 with %j names', async (targetNames) => {
    const root = await imported({ targetNames });

    write(root, { 'blend_shapes/morph_0': '-0.5' });

    expect(weights(root)).toEqual([[-0.5]]);
  });

  it('keeps names when the name array is shorter than the target list', async () => {
    const root = await imported({ targetCount: 2 });

    write(root, { 'blend_shapes/lift': '0.25', 'blend_shapes/morph_1': '0.75' });

    expect(weights(root)).toEqual([[0.25, 0.75]]);
  });

  it('uses the Godot name of a numeric targetNames entry', async () => {
    const root = await imported({ targetNames: [7] });

    write(root, { 'blend_shapes/7.0': '0.75' });

    expect(weights(root)).toEqual([[0.75]]);
  });

  it.each([1, 2])(
    'sets a mesh with %i primitives on a node that also names a camera',
    async (primitiveCount) => {
      const root = await imported({ primitiveCount, camera: true });

      write(root, { 'blend_shapes/lift': '0.5' });

      expect(weights(root)).toEqual(Array.from({ length: primitiveCount }, () => [0.5]));
    }
  );

  it('draws the base position when the authored weight equals the Godot cutoff', async () => {
    const root = await imported({ deltaScale: 10_000 });
    const mesh = root.getObjectByName('Quad') as THREE.Mesh;

    write(root, { 'blend_shapes/lift': '0.0001' });

    expect(mesh.getVertexPosition(2, new THREE.Vector3()).y).toBe(0.5);
  });

  it('applies a saved blend shape key that spans two lines', async () => {
    const root = await imported({ targetNames: ['up\ndown'] });
    const scene = new TscnParser().parse(`[gd_scene load_steps=2 format=3]
[ext_resource type="PackedScene" path="res://quad.glb" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Quad" parent="Model" index="0"]
"blend_shapes/up
down" = 0.25
`);

    overrideGlb(root, scene.nodes[0]!.children[0]!.children);

    expect(weights(root)).toEqual([[0.25]]);
  });

  it('uses Godot’s names for sanitised and duplicate names in a saved scene', async () => {
    const root = await imported({ targetCount: 2, targetNames: ['face:lift=up', 'face_lift=up'] });
    const scene = new TscnParser().parse(`[gd_scene load_steps=2 format=3]
[ext_resource type="PackedScene" path="res://quad.glb" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Quad" parent="Model" index="0"]
"blend_shapes/face_lift=up" = 0.25
"blend_shapes/face_lift=up 2" = 0.75
`);

    overrideGlb(root, scene.nodes[0]!.children[0]!.children);

    expect(weights(root)).toEqual([[0.25, 0.75]]);
  });

  it('ignores unknown shapes and names inherited from JavaScript objects', async () => {
    const root = await imported();

    write(root, { 'blend_shapes/unknown': '1', 'blend_shapes/constructor': '1' });

    expect(weights(root)).toEqual([[0]]);
  });

  it('addresses a shape whose name is also a JavaScript prototype key', async () => {
    const root = cloneWithMaterials(await imported({ targetNames: ['__proto__'] }));

    write(root, { 'blend_shapes/__proto__': '0.5' });

    expect(weights(root)).toEqual([[0.5]]);
  });

  it.each([
    ['true', 1],
    ['"0.25"', 0.25],
    ['0.5oops', 0.5],
    ['oops', 0],
  ])('casts the first file Variant in %s to a blend shape weight', async (raw, expected) => {
    const root = await imported();

    write(root, { 'blend_shapes/lift': raw });

    expect(weights(root)).toEqual([[expected]]);
  });

  it('accepts a weight outside the slider range on only the instance that writes it', async () => {
    const template = await imported({ meshWeights: [1] });
    const first = cloneWithMaterials(template);
    const sibling = cloneWithMaterials(template);

    write(first, { 'blend_shapes/lift': '1.5' });

    expect(weights(first)).toEqual([[1.5]]);
    expect(weights(sibling)).toEqual([[0]]);
    expect(weights(template)).toEqual([[0]]);
  });

  it('clears weights when an editable child override is removed', async () => {
    const root = cloneWithMaterials(await imported({ primitiveCount: 2 }));
    write(root, { 'blend_shapes/lift': '0.5' });
    expect(weights(root)).toEqual([[0.5], [0.5]]);

    overrideGlb(root, []);

    expect(weights(root)).toEqual([[0], [0]]);
  });

  it('clears a removed single-root weight while retaining another shape', async () => {
    const root = cloneWithMaterials(await imported({ singleRoot: true, targetCount: 2 }));
    applyGlbNodeOverrides(root, [], undefined, {
      'blend_shapes/lift': '0.5',
      'blend_shapes/morph_1': '0.75',
    });
    expect(weights(root)).toEqual([[0.5, 0.75]]);

    applyGlbNodeOverrides(root, [], undefined, { 'blend_shapes/morph_1': '0.75' });

    expect(weights(root)).toEqual([[0, 0.75]]);
  });
});

describe('applyGlbNodeOverrides', () => {
  it('applies layers from a deep override, across the level Godot synthesised', () => {
    const root = buildTestGlbGraph([]);
    addBoneRig(root);

    overrideGlb(root, [
      override('Sword', { instanceSubPath: 'Armature/Skeleton3D/Hip', rawProperties: { layers: '2' } }),
    ]);

    expect(visualLayersOf(root.getObjectByName('Sword')!)).toBe(2);
  });

  describe('on a node Godot makes a bone', () => {
    const move = (position: { x: number; y: number; z: number }): TscnNode =>
      override('Sword', {
        instanceSubPath: 'Armature/Skeleton3D/Sword',
        properties: {
          transform: {
            basis_x: { x: 1, y: 0, z: 0 },
            basis_y: { x: 0, y: 1, z: 0 },
            basis_z: { x: 0, y: 0, z: 1 },
            origin: position,
          },
        },
      });

    function swordUnderBone(namingVersion: number) {
      const root = buildTestGlbGraph([]);
      const { sword } = addBoneRig(root);
      sword.position.set(1.5, 0.5, 0);
      tagAsLoadedGlb(root, { namingVersion });
      return { root, sword };
    }

    it('adds the transform to the rest pose the bone holds', () => {
      const { root, sword } = swordUnderBone(1);

      overrideGlb(root, [move({ x: 0, y: 1.5, z: 0 })]);

      expect(sword.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([1.5, 2, 0]);
    });

    it('adds it once when the overrides apply again', () => {
      const { root, sword } = swordUnderBone(1);
      const overrides = [move({ x: 0, y: 1.5, z: 0 })];

      overrideGlb(root, overrides);
      overrideGlb(root, overrides);

      expect(sword.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([1.5, 2, 0]);
    });

    it('replaces the transform of a node Godot keeps as a node', () => {
      const root = buildTestGlbGraph([]);
      const { sword } = addBoneRig(root);
      sword.position.set(1.5, 0.5, 0);
      tagAsLoadedGlb(root);

      overrideGlb(root, [{ ...move({ x: 0, y: 1.5, z: 0 }), instanceSubPath: 'Armature/Skeleton3D/Hip' }]);

      expect(sword.position.toArray()).toEqual([0, 1.5, 0]);
    });
  });

  it('stamps layers on a mesh’s surfaces, but not on the node under it', () => {
    // One glTF node with two primitives is a Group of two Meshes, here with a child node too.
    const root = buildTestGlbGraph(['Hand']);
    const [hand] = root.children;
    const body = Object.assign(new THREE.Group(), { name: 'Body' });
    const [part1, part2] = [new THREE.Mesh(), new THREE.Mesh()];
    body.add(part1, part2, hand!);
    root.add(body);
    tagAsLoadedGlb(root, { primitives: [part1!, part2!] });

    overrideGlb(root, [override('Body', { rawProperties: { layers: '4' } })]);

    expect([body, part1, part2, hand].map((object) => visualLayersOf(object!))).toEqual([4, 4, 4, 1]);
  });

  /** The layers of the mesh Body, imported with the mask 8, after each list of overrides in turn. */
  function layersAfter(...edits: TscnNode[][]): number[] {
    const root = buildTestGlbGraph(['Body']);
    const [body] = root.children;
    stampMeshInstanceLayers(body!, 8);
    return edits.map((overrides) => {
      overrideGlb(root, overrides);
      return visualLayersOf(body!);
    });
  }
  const bodyOn = (layers: string) => override('Body', { rawProperties: { layers } });

  it('gives a mesh the layers of its import back once an edit takes the override away', () => {
    expect(layersAfter([bodyOn('2')], [])).toEqual([2, 8]);
  });

  it('takes the layers of the last override of a mesh, as an outer scene writes over an inner one', () => {
    expect(layersAfter([bodyOn('2'), bodyOn('1')])).toEqual([1]);
  });

  it.each([
    ['mesh', () => buildTestGlbGraph(['Cube']).children[0]!],
    ['light', () => new THREE.PointLight()],
  ])('gives a GLB whose root is a %s the layers of the instancing node', (_, makeRoot) => {
    const root = makeRoot();
    const edits: Record<string, string>[] = [{ layers: '2' }, {}];
    const layers = edits.map((rootProperties) => {
      applyGlbNodeOverrides(root, [], flattenGlbObjects(root), rootProperties);
      return visualLayersOf(root);
    });
    expect(layers).toEqual([2, 1]);
  });

  it('gives the layers of a node that holds a mesh and a camera to its mesh', async () => {
    const root = await imported({ camera: true });
    overrideGlb(root, [override('Quad', { rawProperties: { layers: '2' } })]);
    expect(meshLayers(root)).toEqual([2]);
  });

  it("resolves an override by Godot's name for a node three spells otherwise", () => {
    const root = buildTestGlbGraph(['Cube001'], { gltfNames: { Cube001: 'Cube.001' } });
    const cube = root.children[0]!;

    overrideGlb(root, [override('Cube_001', { rawProperties: { layers: '2' } })]);

    expect(visualLayersOf(cube)).toBe(2);
  });

  it('leaves the root alone for an override with its name, which names a missing child', () => {
    // A glTF of one node loads with the node as the scene root.
    const cube = buildTestGlbGraph(['Cube']).children[0]!;

    overrideGlb(cube, [override('Cube', { rawProperties: { visible: 'false', layers: '2' } })]);

    expect([cube.visible, visualLayersOf(cube)]).toEqual([true, 1]);
  });

  it('resolves a deep override by PATH, not by bare name', () => {
    // Godot numbers the second of two glTF nodes named Body `Body2`, which a path elsewhere must not reach.
    const root = buildTestGlbGraph(['Weapons/Body', 'Character/Torso/Body_1'], {
      gltfNames: { Body_1: 'Body' },
    });

    overrideGlb(root, [
      override('Body2', { instanceSubPath: 'Weapons', rawProperties: { layers: '2' } }),
      override('Body2', { instanceSubPath: 'Character/Torso', rawProperties: { layers: '4' } }),
    ]);

    const [weapons, character] = root.children;
    expect(visualLayersOf(character!.children[0]!.children[0]!)).toBe(4);
    expect(visualLayersOf(weapons!.children[0]!)).toBe(1);
  });

  it('still applies a shallow by-name transform override', () => {
    // No instanceSubPath: a flat name lookup.
    const root = buildTestGlbGraph(['plafoniera']);
    root.children[0]!.position.set(1.11, -9.73, -9.73);

    overrideGlb(root, [
      {
        rawProperties: {},
        type: '',
        name: 'plafoniera',
        properties: {
          transform: {
            basis_x: { x: 1, y: 0, z: 0 },
            basis_y: { x: 0, y: 1, z: 0 },
            basis_z: { x: 0, y: 0, z: 1 },
            origin: { x: 0, y: 0, z: 0 },
          },
        },
        children: [],
      },
    ]);

    expect(root.children[0]!.position.toArray()).toEqual([0, 0, 0]);
  });

  it('applies visible', () => {
    const root = buildTestGlbGraph(['Hidden']);

    overrideGlb(root, [override('Hidden', { rawProperties: { visible: 'false' } })]);

    expect(root.children[0]!.visible).toBe(false);
  });

  it('leaves everything alone when nothing matches', () => {
    const root = buildTestGlbGraph(['Body']);

    expect(() =>
      overrideGlb(root, [override('Ghost', { instanceSubPath: 'No/Such', rawProperties: { layers: '2' } })])
    ).not.toThrow();
    expect(visualLayersOf(root.children[0]!)).toBe(1);
  });

  it('writes nothing of a typed deep child to the imported node that has its name', () => {
    const root = buildTestGlbGraph(['Skeleton/Robot']);
    const robot = root.getObjectByName('Robot')!;
    const added = override('Robot', {
      type: 'Label3D',
      instanceSubPath: 'Skeleton',
      overridesExistingNode: false,
      rawProperties: { layers: '2', visible: 'false' },
      properties: { transform: { ...identityTransform3D(), origin: { x: 0, y: 7.5, z: 0 } } },
    });

    overrideGlb(root, [added]);

    expect([visualLayersOf(robot), robot.visible, robot.position.y]).toEqual([1, true, 0]);
  });
});

const lamp = (instanceSubPath: string): TscnNode =>
  override('Lamp', { type: 'Node3D', instanceSubPath, overridesExistingNode: false });

/** A GLB with an AnimationPlayer whose root is its only object. */
const loneRootGlb = () =>
  createGLBMesh(
    animatedGlb(nodesGlb([{ name: 'Body', mesh: 0 }], { extensionsUsed: ['GODOT_single_root'] })),
    NO_SIDECAR
  );

describe('resolveGlbAttachments', () => {
  const boneRigRoot = (): THREE.Object3D => {
    const root = buildTestGlbGraph([]);
    addBoneRig(root);
    return root;
  };

  it('attaches a typed child to the bone a BoneAttachment3D follows, across the level Godot synthesised', () => {
    const entries = flattenGlbObjects(boneRigRoot());

    const { attached } = resolveGlbAttachments(entries, [lamp('Armature/Skeleton3D/Hip')]);

    expect(attached.map(({ node, target }) => [node.name, entries[target]!.relPath])).toEqual([
      ['Lamp', 'Armature/Hip'],
    ]);
  });

  it('attaches a typed child to the object a path names exactly', () => {
    const entries = flattenGlbObjects(boneRigRoot());

    const { attached } = resolveGlbAttachments(entries, [lamp('Armature')]);

    expect(attached.map(({ target }) => entries[target]!.relPath)).toEqual(['Armature']);
  });

  it('attaches no override, which names an existing node rather than adding one', () => {
    const entries = flattenGlbObjects(buildTestGlbGraph(['Skeleton/Robot']));
    const robot = override('Robot', { instanceSubPath: 'Skeleton' });

    expect(resolveGlbAttachments(entries, [robot])).toEqual({ attached: [], rest: [robot] });
  });

  it('keeps a typed child whose parent path names no object among the rest', () => {
    const entries = flattenGlbObjects(buildTestGlbGraph(['Skeleton/Robot']));
    const stray = lamp('Nowhere');

    expect(resolveGlbAttachments(entries, [stray])).toEqual({ attached: [], rest: [stray] });
  });

  it('attaches a child of the AnimationPlayer where the GLB root is the only object', async () => {
    const root = await loneRootGlb();

    const { attached } = resolveGlbAttachments(flattenGlbObjects(root), [lamp('AnimationPlayer')]);

    expect(attached.map(({ parentPath, parentType }) => [parentPath, parentType])).toEqual([
      ['AnimationPlayer', 'AnimationPlayer'],
    ]);
    expect(attached[0]!.host).toBe(root);
  });
});

describe('splitAttachedChildren', () => {
  it('gives a child of the AnimationPlayer its path where the GLB root is the only object', async () => {
    const { attached, rest } = splitAttachedChildren(await loneRootGlb(), [lamp('AnimationPlayer')]);
    expect(attached.map(({ name, glbTargetPath }) => [name, glbTargetPath])).toEqual([
      ['Lamp', 'AnimationPlayer'],
    ]);
    expect(rest).toEqual([]);
  });

  it('keeps an override apart from the nodes the scene adds', () => {
    const robot = override('Robot', { instanceSubPath: 'Skeleton' });
    const added = lamp('Skeleton');
    const split = splitAttachedChildren(buildTestGlbGraph(['Skeleton/Robot']), [robot, added]);
    expect(split.overrides).toEqual([robot]);
    expect(split.attached).toEqual([{ ...added, glbTargetPath: 'Skeleton' }]);
  });

  it('keeps a typed child whose parent path names no node among the rest', () => {
    const stray = lamp('Nowhere');
    const split = splitAttachedChildren(buildTestGlbGraph(['Skeleton']), [stray]);
    expect(split).toEqual({ attached: [], rest: [stray], overrides: [] });
  });
});
