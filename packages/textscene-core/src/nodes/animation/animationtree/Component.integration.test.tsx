/**
 * End-to-end AnimationTree: parses the `unit-animation-tree-*` fixtures through the TscnParser and
 * mounts them through NodeDispatcher, as production does. AnimationPlayer registers as a driver at
 * its NodePath and AnimationTree resolves `anim_player` to it, so nothing moves unless the
 * `tree_root`, the `anim_player` resolution and the track binding all work.
 */
import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../parser/TscnParser';
import { fixturesDir, flatten } from '../../../parser/testing/parserKit';
import type { TscnNode, TscnScene } from '../../../parser/types';
import * as THREE from 'three';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import {
  AnimationTransportProvider,
  useAnimationTransport,
  type AnimationTransport,
} from '../../../r3f/contexts/AnimationTransportContext';
import { AnimationDriverProvider } from '../../../r3f/contexts/AnimationDriverContext';
import { AnimationLoopMode } from '../../../godot/scene/animation';

import '../../../r3f/nodes/index';

function parseFixture(file: string): TscnScene {
  const f = resolve(fixturesDir(), file);
  if (!existsSync(f)) throw new Error(`fixture missing: scenes/fixtures/${file}`);
  return new TscnParser().parse(readFileSync(f, 'utf8'));
}

function findByType(scene: TscnScene, type: string): TscnNode {
  const found = flatten(scene).find((n) => n.type === type);
  if (!found) throw new Error(`no ${type} node in fixture`);
  return found;
}

const AT_PATH = 'Scene/AnimationTree';

let transport: AnimationTransport;
function Capture() {
  transport = useAnimationTransport();
  return null;
}

async function setSelection(path: string | null) {
  await ReactThreeTestRenderer.act(async () => transport.setActivePath(path));
}

/** Mounts the parsed scene through the dispatcher, as production does. */
async function mountScene(
  scene: TscnScene,
  { select = AT_PATH, fake = createFakeResourceLoader() }: MountOptions = {}
) {
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack workspace="3d" loader={fake.loader} scene={scene}>
      <AnimationTransportProvider>
        <AnimationDriverProvider>
          <Capture />
          <NodeDispatcher nodes={scene.nodes} />
        </AnimationDriverProvider>
      </AnimationTransportProvider>
    </SceneStack>
  );
  await setSelection(select);
  return renderer;
}

interface MountOptions {
  select?: string | null;
  fake?: ReturnType<typeof createFakeResourceLoader>;
}

async function mountFixture(file: string, options: MountOptions = {}) {
  return mountScene(parseFixture(file), options);
}

/** The Mesh node's own group: the first object named after it. */
function meshY(renderer: Awaited<ReturnType<typeof mountFixture>>): number {
  let root = (renderer.scene as unknown as { children: Array<{ instance: THREE.Object3D }> }).children[0]!
    .instance;
  while (root.parent) root = root.parent;
  const mesh = root.getObjectByName('Mesh');
  if (!mesh) throw new Error('the Mesh node mounted nothing');
  return mesh.position.y;
}

describe('AnimationTree integration — unit-animation-tree-state-machine.tscn', () => {
  it('parses with active=true, a StateMachine tree_root, and an idle/walk AnimationLibrary', () => {
    const scene = parseFixture('unit-animation-tree-state-machine.tscn');
    const treeNode = findByType(scene, 'AnimationTree');
    const props = treeNode.properties as { active: boolean; tree_root?: string; anim_player: string };
    expect(props.active).toBe(true);
    expect(props.tree_root).toMatch(/^SubResource\("/);
    expect(props.anim_player).toBe('NodePath("../AnimationPlayer")');
    expect(scene.internalResources.map((r) => r.type)).toContain('AnimationNodeStateMachine');
    expect(scene.internalResources.map((r) => r.type)).toContain('AnimationLibrary');
  });

  it('resolves anim_player + tree_root end-to-end: playing drives the Mesh through the idle state', async () => {
    const renderer = await mountFixture('unit-animation-tree-state-machine.tscn');
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25); // idle: y goes 0.5 -> 0.7 -> 0.5 over 1s
    expect(meshY(renderer)).toBeGreaterThan(0.5);
    await renderer.unmount();
  });

  // The idle clip rises to y 0.7 at 0.5 s and is back on y 0.5 at its end.
  it.each([
    ['holds the end of an idle clip that does not loop', AnimationLoopMode.NONE, 0.5],
    ['wraps an idle clip that loops', AnimationLoopMode.LINEAR, 0.7],
  ])('%s', async (_what, loopMode, y) => {
    const source = readFileSync(resolve(fixturesDir(), 'unit-animation-tree-state-machine.tscn'), 'utf8');
    const scene = new TscnParser().parse(source.replaceAll('loop_mode = 1', `loop_mode = ${loopMode}`));
    const renderer = await mountScene(scene);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(6, 0.25);
    expect(meshY(renderer)).toBeCloseTo(y);
    await renderer.unmount();
  });

  it('registers a transport entry only while selected, as an AnimationPlayer does', async () => {
    const renderer = await mountFixture('unit-animation-tree-state-machine.tscn', { select: null });
    expect(transport.hasPlayer).toBe(false);
    await setSelection(AT_PATH);
    expect(transport.hasPlayer).toBe(true);
    await renderer.unmount();
  });
});

describe('AnimationTree integration — unit-animation-tree-stateless.tscn', () => {
  it('parses with active=false', () => {
    const scene = parseFixture('unit-animation-tree-stateless.tscn');
    const treeNode = findByType(scene, 'AnimationTree');
    expect((treeNode.properties as { active: boolean }).active).toBe(false);
  });

  it('mounts without crashing and drives nothing even while selected and played', async () => {
    const renderer = await mountFixture('unit-animation-tree-stateless.tscn');
    const before = meshY(renderer);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25);
    expect(meshY(renderer)).toBeCloseTo(before);
    await renderer.unmount();
  });

  it('lists its clip while it is selected, as an inactive AnimationPlayer does', async () => {
    const renderer = await mountFixture('unit-animation-tree-stateless.tscn');
    expect(transport.clips).toEqual(['idle']);
    await renderer.unmount();
  });
});

describe('AnimationTree integration — a target that mounts after the tree binds', () => {
  const HOLDER_SCENE = `[gd_scene format=3]

[node name="HolderRoot" type="Node3D"]

[node name="Mesh" type="Node3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.5, 0)
`;

  /** The state-machine fixture with its Mesh moved into a sub-scene instance, `Holder`. */
  function heldMeshScene(): TscnScene {
    const source = readFileSync(resolve(fixturesDir(), 'unit-animation-tree-state-machine.tscn'), 'utf8')
      .replace(
        /^(\[gd_scene[^\n]*\]\n)/,
        '$1\n[ext_resource type="PackedScene" path="res://holder.tscn" id="1_holder"]\n'
      )
      .replaceAll('NodePath("Mesh:', 'NodePath("Holder/Mesh:')
      .replace(
        /\[node name="Mesh" type="MeshInstance3D" parent="\."\]\n[^[]*/,
        '[node name="Holder" parent="." instance=ExtResource("1_holder")]\n\n'
      );
    return new TscnParser().parse(source);
  }

  it('drives the target once the sub-scene holding it loads', async () => {
    const fake = createFakeResourceLoader();
    const renderer = await mountScene(heldMeshScene(), { fake });
    await ReactThreeTestRenderer.act(async () => {
      fake.scenes._resolve('res://holder.tscn', new TscnParser().parse(HOLDER_SCENE));
    });
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25);
    expect(meshY(renderer)).toBeGreaterThan(0.5);
    await renderer.unmount();
  });
});

describe('AnimationTree integration — a clip of a library in a file', () => {
  const EXTRA_CLIP = 'extra/wave';

  /** The blend fixture with its second clip renamed to {@link EXTRA_CLIP}, and `library` on its player. */
  function sceneWithExtraClip(library: string): TscnScene {
    const source = readFileSync(resolve(fixturesDir(), 'unit-animation-tree-state-machine.tscn'), 'utf8')
      .replace(
        /^(\[gd_scene[^\n]*\]\n)/,
        '$1\n[ext_resource type="AnimationLibrary" path="res://extra.res" id="1_extra"]\n'
      )
      .replace(/animation = &"idle"/, `animation = &"${EXTRA_CLIP}"`)
      .replace(/(\[node name="AnimationPlayer"[^\n]*\]\n)/, `$1${library}`);
    expect(source).toContain(EXTRA_CLIP);
    return new TscnParser().parse(source);
  }

  it('is unread where the player holds the library', async () => {
    const renderer = await mountScene(sceneWithExtraClip('libraries/extra = ExtResource("1_extra")\n'));
    expect(transport.stopReason).toContain('reaches no clip that the previewer reads');
    await renderer.unmount();
  });

  it('is missing where the player holds no such library', async () => {
    const renderer = await mountScene(sceneWithExtraClip(''));
    expect(transport.stopReason).toContain(`reaches the clip "${EXTRA_CLIP}"`);
    await renderer.unmount();
  });
});
