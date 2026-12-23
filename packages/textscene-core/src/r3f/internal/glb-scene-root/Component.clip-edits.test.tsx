import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { translated } from '../../../parser/testing/parserKit';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { variant } from '../../../scene/variant';
import {
  mountRuntimePlayers,
  mountWithPlayer,
  moveAnimation,
  pauseAt,
  play,
  PLAYER_BODY,
  sceneRoot,
} from '../../testing/animationPlayback';
import { settleLoads } from '../../testing/settleLoads';
import { worldPosition } from './glbGraph.testkit';

import '../../nodes/index';
import '../../../nodes/node/index';
import '../../../nodes/base/node3d/index';
import '../../../nodes/3d/remotetransform3d/index';
import '../../../nodes/animation/animationplayer/index';

const FILE = 'res://model.glb';

const sceneText = (nodes: string, resources = '') => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
${resources}
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${nodes}`;

interface Clip {
  target: string;
  /** The position of the target at 0 s and at 1 s. */
  keys: readonly [THREE.Vector3Tuple, THREE.Vector3Tuple];
}

async function mount(
  data: ArrayBuffer,
  text: string,
  { clip, player, bake }: { clip?: Clip; player: string; bake?: number }
) {
  const glb = await createGLBMesh(clip ? animatedGlb(data) : data, NO_SIDECAR);
  if (clip) {
    const track = new THREE.VectorKeyframeTrack(clip.target + '.position', [0, 1], clip.keys.flat());
    glb.animations = [new THREE.AnimationClip('move', 1, [track])];
  }
  if (bake) applyRootScale(glb, { scale: bake, bake: true });
  const { renderer, update } = await mountWithPlayer(text, player, {
    seed: (fake) => seedGlbInstance(fake, FILE, glb),
  });
  await settleLoads();
  await play();
  const advance = (delta: number) =>
    ReactThreeTestRenderer.act(async () => void (await renderer.advanceFrames(1, delta)));
  await advance(0.5);
  return {
    advance,
    originOf(name: string) {
      const root = sceneRoot(renderer);
      root.updateMatrixWorld(true);
      return worldPosition(root, name);
    },
    async edit(next: string) {
      await ReactThreeTestRenderer.act(async () => update(next));
      await settleLoads();
    },
  };
}

const BODY = nodesGlb([
  { name: 'Body', mesh: 0, translation: [1.5, 0, 0], children: [1] },
  { name: 'Child', mesh: 0, translation: [0, 1, 0] },
]);
const RELAY = `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = ${translated(0, 7, 0)}
remote_path = NodePath("../Model/Body")
`;
const HEADING = `[node name="Body" parent="Model"]\ntransform = ${translated(0, 7, 0)}\n`;
const EDITS = [
  ['adds a relay', '', RELAY],
  ['removes a relay', RELAY, ''],
  ['adds a heading', '', HEADING],
  ['removes a heading', HEADING, ''],
] as const;

describe('an edit of the node a clip moves', () => {
  const IMPORTED = {
    player: 'Root/Model/AnimationPlayer',
    clip: {
      target: 'Body',
      keys: [
        [0, 0, 0],
        [10, 0, 0],
      ],
    } as Clip,
  };
  const imported = (nodes: string) => sceneText(nodes);

  it.each(EDITS)('keeps the pose of a paused imported clip when an edit %s', async (_, before, after) => {
    const { originOf, edit, advance } = await mount(BODY, imported(before), IMPORTED);
    await pauseAt(0.5);
    await advance(0);
    expect(originOf('Body')).toEqual([5, 0, 0]);
    await edit(imported(after));
    expect(originOf('Body')).toEqual([5, 0, 0]);
  });

  // three writes a mixed value only where it changed (PropertyMixer.js:231-242).
  it.each(EDITS)(
    'keeps the pose of an imported clip with one value when an edit %s',
    async (_, before, after) => {
      const clip: Clip = {
        target: 'Body',
        keys: [
          [4, 0, 0],
          [4, 0, 0],
        ],
      };
      const { originOf, edit, advance } = await mount(BODY, imported(before), { ...IMPORTED, clip });
      await edit(imported(after));
      await advance(0.1);
      expect(originOf('Body')).toEqual([4, 0, 0]);
    }
  );
});

it('keeps the pose of a clip of the scene when a host write points a relay at the node', async () => {
  const text = sceneText(
    `${RELAY.replace('Body', 'Child')}[node name="Player" type="AnimationPlayer" parent="."]\n${PLAYER_BODY}`,
    moveAnimation('Model/Body').replace(
      'Vector3(0, 0, 0), Vector3(10, 0, 0)',
      'Vector3(4, 0, 0), Vector3(4, 0, 0)'
    )
  );
  const { root, call, set, renderer } = await mountRuntimePlayers(text, { [FILE]: BODY });
  await settleLoads();
  const originAfter = async (delta: number) => {
    await ReactThreeTestRenderer.act(async () => void (await renderer.advanceFrames(1, delta)));
    root.updateMatrixWorld(true);
    return worldPosition(root, 'Body');
  };
  await call('Player', 'play', 'move');
  expect(await originAfter(0.1)).toEqual([4, 0, 0]);
  await set('Relay', 'remote_path', variant('NodePath("../Model/Body")'));
  expect(await originAfter(0.1)).toEqual([4, 0, 0]);
});

// Each expected value is measured in Godot 4.6.3.
describe('an imported clip under a baked root scale', () => {
  const player = 'Root/Model/AnimationPlayer';
  it('moves a nested node that a heading makes top_level', async () => {
    const heading = '[node name="Child" parent="Model/Body"]\ntop_level = true';
    const clip: Clip = {
      target: 'Child',
      keys: [
        [0, 5, 0],
        [0, 5, 0],
      ],
    };
    const { originOf } = await mount(BODY, sceneText(heading), { clip, player, bake: 2 });
    expect(originOf('Child')).toEqual([0, 10, 0]);
  });

  it.each([
    ['from a bone to the root', 'Knee', 'bones/1/parent = -1', [0, 5, 0], [0, 10, 0]],
    ['from the root to a bone', 'Hip', 'bones/0/parent = 1\nbones/1/parent = -1', [0, 5, 0], [0, 12, 0]],
  ] as const)('moves a joint that a heading takes %s', async (_, target, lines, key, expected) => {
    const rig = nodesGlb(
      [
        { name: 'Hip', children: [2] },
        { name: 'Body', mesh: 0, skin: 0 },
        { name: 'Knee', translation: [0, 1, 0] },
      ],
      { skins: [{ joints: [0, 2] }] }
    );
    const heading = `[node name="Skeleton3D" parent="Model"]\n${lines}`;
    const clip: Clip = { target, keys: [[...key], [...key]] };
    const { originOf } = await mount(rig, sceneText(heading), { clip, player, bake: 2 });
    expect(originOf(target)).toEqual(expected);
  });
});
