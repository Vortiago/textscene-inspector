/**
 * A typed node attached to a GLB object takes its place among that object's children as Godot
 * adds it: at the end, then moved to its `index=` (`packed_scene.cpp:541-545`). The GLB object's own
 * children are already there, since the instanced scene is built first. The viewport gives the
 * attached nodes that tree order, as the scene tree lists them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { NodeDispatcher } from '../../NodeDispatcher';
import { nodeComponentRegistry, type NodeComponentProps } from '../../NodeComponentRegistry';
import { compareTreeOrder, useTreeOrder, type TreeOrder } from '../../contexts/TreeOrderContext';
import * as visibilityScene from '../../visibilityRange/visibilityScene';
import { contextOver } from '../../liveSceneTree.testkit';
import { synthesiseGLBScene } from '../../../resources/glbRoot';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { resolveLiveEntry } from '../../liveSceneTree';
import { TscnParser } from '../../../parser/TscnParser';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { SceneStack } from '../../testing/SceneStack';
import { settleLoads } from '../../testing/settleLoads';
import * as logger from '@textscene/utils/logger';

import '../../nodes/index';

const GLB_PATH = 'res://rig.glb';

/** Written by each `OrderProbe` as it renders, by node name. Emptied by `treeOrderOfAAgainstB`. */
const probedOrders = new Map<string, TreeOrder>();

function OrderProbe({ node }: NodeComponentProps) {
  probedOrders.set(node.name, useTreeOrder());
  return null;
}
nodeComponentRegistry.register({ typeName: 'OrderProbe', Component: OrderProbe });

const header = `[gd_scene format=3]

[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]

[node name="Root" type="Node3D"]

[node name="Rig" parent="." instance=ExtResource("1")]

`;
const sceneWith = (bIndex: string) =>
  header +
  `[node name="A" type="OrderProbe" parent="Rig/Body"]

[node name="B" type="OrderProbe" parent="Rig/Body"${bIndex}]
`;

/** A GLB whose object `Body` holds one object of its own. */
function rigGlb(): THREE.Object3D {
  const named = (name: string) => Object.assign(new THREE.Group(), { name });
  const root = named('Scene');
  const body = named('Body');
  body.add(named('Part'));
  root.add(body);
  return root;
}

/** Negative when `A` enters the tree before `B`. */
async function treeOrderOfAAgainstB(source: string, glb = rigGlb()): Promise<number> {
  probedOrders.clear();
  const scene = new TscnParser().parse(source);
  const fake = createFakeResourceLoader();
  seedGlbInstance(fake, GLB_PATH, glb);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack loader={fake.loader} scene={scene}>
      <NodeDispatcher nodes={scene.nodes} />
    </SceneStack>
  );
  await settleLoads();
  await renderer.unmount();
  const a = probedOrders.get('A');
  const b = probedOrders.get('B');
  if (!a || !b) throw new Error(`expected both probes to render, got ${[...probedOrders.keys()]}`);
  return compareTreeOrder(a, b);
}

describe('the tree order of typed nodes attached to a GLB object', () => {
  it('follows the file order when no node states an index', async () => {
    expect(await treeOrderOfAAgainstB(sceneWith(''))).toBeLessThan(0);
  });

  it('puts a node that states index=0 before the node written above it', async () => {
    expect(await treeOrderOfAAgainstB(sceneWith(' index="0"'))).toBeGreaterThan(0);
  });

  it("puts a node at index=1 after the object's own child, before the node written above it", async () => {
    expect(await treeOrderOfAAgainstB(sceneWith(' index="1"'))).toBeGreaterThan(0);
  });

  it('keeps a node whose index is past the last place after the node written above it (edge case)', async () => {
    expect(await treeOrderOfAAgainstB(sceneWith(' index="2"'))).toBeLessThan(0);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The names of the probes and of the drawn meshes of `source`, in tree order. */
async function namesInTreeOrder(source: string, glb: THREE.Object3D): Promise<string[]> {
  const register = vi.spyOn(visibilityScene, 'registerVisibilityInstance');
  await treeOrderOfAAgainstB(source, glb);
  const orders = new Map(probedOrders);
  for (const [, { links }] of register.mock.calls) {
    if (links.path) orders.set(links.path.split('/').at(-1)!, links.order);
  }
  const ordered = [...orders].sort(([, a], [, b]) => compareTreeOrder(a, b));
  for (let i = 1; i < ordered.length; i++)
    expect(compareTreeOrder(ordered[i - 1]![1], ordered[i]![1])).toBeLessThan(0);
  return ordered.map(([name]) => name);
}

it('counts no primitive of a mesh as a place an index names', async () => {
  const nodes = [
    { name: 'Pair', mesh: 1, children: [1] },
    { name: 'Own', mesh: 0 },
    { name: 'Next', mesh: 0 },
  ];
  const glb = await createGLBMesh(nodesGlb(nodes), NO_SIDECAR);
  const source =
    header +
    `[node name="A" type="OrderProbe" parent="Rig/Pair"]

[node name="B" type="OrderProbe" parent="Rig/Pair" index="2"]
`;
  expect(await namesInTreeOrder(source, glb)).toEqual(['Pair', 'Own', 'A', 'B', 'Next']);
});

it.each([
  [0, 'B D Sword Tip C Body Skin A Tail'],
  [1, 'Sword Tip D C B Body Skin A Tail'],
  [99, 'Sword Tip C D Body Skin A B Tail'],
  [1, 'Sword Tip D C B Body Skin A Tail', 'Body Sword Tip D C B Skin A Tail'],
] as const)(
  'orders mounted probes and meshes at index %i (%#)',
  async (index, expected, physical?: string) => {
    const glb = await createGLBMesh(RIG_GLB, NO_SIDECAR);
    // Put Body before Hip in Three while keeping Body after the attachment in Godot.
    if (physical) glb.getObjectByName('Armature')!.children.reverse();
    const rig = 'Rig/Armature/Skeleton3D';
    const source =
      header +
      `
[node name="Tail" type="OrderProbe" parent="Rig/Armature" index="1"]
[node name="A" type="OrderProbe" parent="${rig}"]
[node name="B" type="OrderProbe" parent="${rig}" index="${index}"]
[node name="C" type="OrderProbe" parent="${rig}/Hip"]
[node name="D" type="OrderProbe" parent="${rig}/Hip" index="${index}"]
[node name="Tip" type="OrderProbe" parent="${rig}/Hip/Sword"]
[node name="Skin" type="OrderProbe" parent="${rig}/Body"]
`;
    const scene = new TscnParser().parse(source);
    const ctx = contextOver(scene, { [GLB_PATH]: synthesiseGLBScene(GLB_PATH) }, { [GLB_PATH]: glb });
    const arm = resolveLiveEntry('Root/Rig/Armature', scene.nodes, ctx)!.node;
    const names: string[] = [];
    function walk(node: typeof arm) {
      if (node.type === 'OrderProbe' || node.name === 'Sword' || node.name === 'Body') names.push(node.name);
      node.children.forEach(walk);
    }
    walk(arm);
    expect(names).toEqual(expected.split(' '));
    expect(await namesInTreeOrder(source, glb)).toEqual((physical ?? expected).split(' '));
  }
);

describe('a typed node of a GLB whose root is its only object', () => {
  const singleRoot = () =>
    createGLBMesh(
      animatedGlb(nodesGlb([{ name: 'Body', mesh: 0 }], { extensionsUsed: ['GODOT_single_root'] })),
      NO_SIDECAR
    );
  const probe = (name: string, parent: string, index = '') =>
    `[node name="${name}" type="OrderProbe" parent="${parent}"${index}]\n`;

  it('takes its index below the imported AnimationPlayer', async () => {
    const player = 'Rig/AnimationPlayer';
    const source = header + probe('A', player) + probe('B', player, ' index="0"');
    expect(await treeOrderOfAAgainstB(source, await singleRoot())).toBeGreaterThan(0);
  });

  it('leaves the GLB drawn where its parent path names nothing', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const source = header + probe('A', 'Rig') + probe('B', 'Rig') + probe('Stray', 'Rig/Missing');
    expect(await namesInTreeOrder(source, await singleRoot())).toEqual(['Rig', 'A', 'B']);
    expect(
      warn.mock.calls.filter(([message]) => String(message).includes('"Missing" matches nothing'))
    ).toHaveLength(1);
  });
});
