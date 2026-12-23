/**
 * The GLB animation driver binds to the node path the scene tree selects, through the real
 * NodeDispatcher → InstancedNode → GLBSceneRoot path. The node that instances the GLB is the GLB
 * root, so the driver sits at `<instancing node>/AnimationPlayer` for the tree and for an
 * AnimationTree alike (`gltf_document.cpp:7051-7053`).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../parser/TscnParser';
import type { TscnNode } from '../../../parser/types';
import { NodeDispatcher } from '../../NodeDispatcher';
import { SceneStack } from '../../testing/SceneStack';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { tagAsLoadedGlb } from '../../../resources/formats/glb/testing/loadedGlbTags';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import type { ResourceLoader } from '../../../resources/ResourceLoader';
import {
  AnimationTransportProvider,
  useAnimationTransport,
  type AnimationTransport,
} from '../../contexts/AnimationTransportContext';
import { AnimationDriverProvider } from '../../contexts/AnimationDriverContext';
import { setClipLoopMode } from '../../animation/clipLoopMode';
import { AnimationLoopMode } from '../../../godot/scene/animation';

// Register node-type components (Node3D / GLBSceneRoot / …).
import '../../nodes/index';
import '../../../nodes/animation/animationtree/index';

const GLB_PATH = 'res://player.glb';

function makeAnimatedGlb(): THREE.Object3D {
  const root = new THREE.Group();
  root.name = 'Scene';
  const clip = new THREE.AnimationClip('idle', 1, [
    new THREE.VectorKeyframeTrack('Scene.position', [0, 1], [0, 0, 0, 0, 0, 0]),
  ]);
  root.animations = [clip];
  tagAsLoadedGlb(root);
  return root;
}

function makeLoader(glb = makeAnimatedGlb()): ResourceLoader {
  const fake = createFakeResourceLoader();
  seedGlbInstance(fake, GLB_PATH, glb);
  return fake.loader;
}

/** Host: a Player instance node whose instance is the GLB directly. */
function makeHostNode(): TscnNode {
  return {
    rawProperties: {},
    name: 'Player',
    type: 'Node3D',
    instance: 'ExtResource("glb_1")',
    children: [],
    properties: { name: 'Player' } as Record<string, unknown>,
  };
}

let transport: AnimationTransport;
function Capture() {
  transport = useAnimationTransport();
  return null;
}

describe('GLB driver — selection path through the real dispatcher', () => {
  it('populates the transport when the GLB AnimationPlayer row (Player/AnimationPlayer) is selected', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SceneStack
        loader={makeLoader()}
        scene={{
          internalResources: [],
          externalResources: [{ id: 'glb_1', path: GLB_PATH, type: 'PackedScene' }],
        }}
      >
        <AnimationTransportProvider>
          <Capture />
          <NodeDispatcher nodes={[makeHostNode()]} />
        </AnimationTransportProvider>
      </SceneStack>
    );

    // Nothing selected → no driver registered.
    expect(transport.clips).toEqual([]);

    // Selecting the GLB root row does not drive the tab: as in Godot, the clips live on the
    // AnimationPlayer child.
    await ReactThreeTestRenderer.act(async () => transport.setActivePath('Player'));
    expect(transport.hasPlayer).toBe(false);

    // Select the imported AnimationPlayer row at its live path.
    await ReactThreeTestRenderer.act(async () => transport.setActivePath('Player/AnimationPlayer'));

    expect(transport.hasPlayer).toBe(true);
    // The tree measures the scrubber from the clip of the driver it found, 1 s long.
    expect(transport.duration).toBe(1);

    await renderer.unmount();
  });
});

const TREE_SCENE = `[gd_scene format=3]

[ext_resource type="PackedScene" path="${GLB_PATH}" id="glb_1"]

[sub_resource type="AnimationNodeAnimation" id="Idle"]
animation = &"idle"

[sub_resource type="AnimationNodeBlendTree" id="Blend"]
nodes/idle/node = SubResource("Idle")
node_connections = [&"output", 0, &"idle"]

[node name="Root" type="Node3D"]

[node name="Body" parent="." instance=ExtResource("glb_1")]

[node name="Tree" type="AnimationTree" parent="."]
tree_root = SubResource("Blend")
anim_player = NodePath("../Body/AnimationPlayer")
active = true
`;

describe('AnimationTree — the GLB animation driver through the real dispatcher', () => {
  async function mountTreeScene(source: string, loader = makeLoader()) {
    const scene = new TscnParser().parse(source);
    const renderer = await ReactThreeTestRenderer.create(
      <SceneStack
        loader={loader}
        scene={{ internalResources: scene.internalResources, externalResources: scene.externalResources }}
      >
        <AnimationTransportProvider>
          <AnimationDriverProvider>
            <Capture />
            <NodeDispatcher nodes={scene.nodes} />
          </AnimationDriverProvider>
        </AnimationTransportProvider>
      </SceneStack>
    );
    await ReactThreeTestRenderer.act(async () => transport.setActivePath('Root/Tree'));
    return renderer;
  }

  it('finds the driver of the GLB its anim_player names by the path Godot gives the AnimationPlayer', async () => {
    const renderer = await mountTreeScene(TREE_SCENE);

    // The tree measures the scrubber from the clip of the driver it found, 1 s long.
    expect(transport.duration).toBe(1);

    await renderer.unmount();
  });

  it('runs an imported ping-pong clip back from its end', async () => {
    const glb = makeAnimatedGlb();
    const slide = new THREE.AnimationClip('idle', 1, [
      new THREE.VectorKeyframeTrack('Scene.position', [0, 1], [0, 0, 0, 10, 0, 0]),
    ]);
    setClipLoopMode(slide, AnimationLoopMode.PINGPONG);
    glb.animations = [slide];
    const renderer = await mountTreeScene(TREE_SCENE, makeLoader(glb));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(5, 0.25);
    const sceneRoot = (renderer.scene.instance as THREE.Object3D).getObjectByName('Scene');
    expect(sceneRoot?.position.x).toBeCloseTo(7.5);
    await renderer.unmount();
  });

  describe('with a clip the glTF file does not hold', () => {
    const WAVE_SCENE = TREE_SCENE.replace('animation = &"idle"', 'animation = &"extra/wave"');
    const MISSING =
      '"Tree" reaches the clip "extra/wave", which "Root/Body/AnimationPlayer" does not hold, so it plays nothing';

    /** {@link WAVE_SCENE} with `property` set on the AnimationPlayer of the GLB. */
    function withPlayerOverride(property: string): string {
      return WAVE_SCENE.replace(
        '[node name="Tree"',
        `[node name="AnimationPlayer" parent="Body" index="1"]\n${property}\n\n[node name="Tree"`
      );
    }

    it('calls it missing', async () => {
      const renderer = await mountTreeScene(WAVE_SCENE);
      expect(transport.stopReason).toBe(MISSING);
      await renderer.unmount();
    });

    it('calls it missing where the scene overrides another property of the AnimationPlayer', async () => {
      const renderer = await mountTreeScene(withPlayerOverride('speed_scale = 2.0'));
      expect(transport.stopReason).toBe(MISSING);
      await renderer.unmount();
    });

    it('calls it unread where the scene gives the AnimationPlayer a library', async () => {
      const renderer = await mountTreeScene(withPlayerOverride('libraries/extra = SubResource("Extra")'));
      expect(transport.stopReason).toBe(
        '"Tree" reaches no clip that the previewer reads, so it plays nothing'
      );
      await renderer.unmount();
    });
  });
});
