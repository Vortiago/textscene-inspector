import { AnimationClip, AnimationMixer, VectorKeyframeTrack, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../godot/math/transform3d';
import { relayLocalKey, type BoneTransport } from '../../nodes/3d/skeleton3d/poseSample';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { parseTscnContent } from '../../scene/parseScene';
import { AnimatedBonePosesProvider, useBoneTransport } from '../contexts/AnimatedBonePosesContext';
import type { PushStore } from '../contexts/pushStore';
import { useSelection } from '../contexts/SelectionContext';
import { lookupDrawnObjects } from '../drawnObjects';
import { mountWithPlayer, objectAt, play, sceneRoot } from '../testing/animationPlayback';
import { DispatchedScene } from '../testing/DispatchedScene';
import { settleLoads } from '../testing/settleLoads';
import { mixerRelayTargets } from './mixerRelayTargets';
import { PushedWriter } from './pushedWriter';
import '../nodes/index';

const PATH = 'Root/Target';

const NODES = `[node name="Root" type="Node3D"]
[node name="Target" type="Node3D" parent="."]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "tip"
bones/1/name = "driven"
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
bone_idx = 1
override_pose = true
[node name="Seat" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="Rig/Seat"]
remote_path = NodePath("../../../Target")
`;

async function mountTarget() {
  let store!: PushStore<BoneTransport>;
  let objects!: ReturnType<typeof useSelection>['nodeObjectMap'];
  function Capture() {
    store = useBoneTransport();
    objects = useSelection().nodeObjectMap;
    return null;
  }
  const { sceneGraph } = parseTscnContent('[gd_scene format=3]\n' + NODES, 'res://main.tscn');
  await ReactThreeTestRenderer.create(
    <AnimatedBonePosesProvider>
      <DispatchedScene
        sceneGraph={sceneGraph!}
        loader={createFakeResourceLoader().loader}
        around={(nodes) => (
          <>
            <Capture />
            {nodes}
          </>
        )}
      />
    </AnimatedBonePosesProvider>
  );
  await settleLoads();
  return { store, target: lookupDrawnObjects(objects, [PATH], null).objects[0]! };
}

/** A player that slides the target 1 a second from `start`, and can relay it to a place of its own. */
function playerOf(store: PushStore<BoneTransport>, target: Object3D, start: number) {
  const writer = new PushedWriter(store);
  const targets = mixerRelayTargets(writer);
  const mixer = new AnimationMixer(target);
  const track = new VectorKeyframeTrack('.position', [0, 9], [start, 0, 0, start + 9, 0, 0]);
  const clip = new AnimationClip('slide', 9, [track]);
  track.name = target.uuid + '.position';
  mixer.clipAction(clip).play();
  const planned = new Set([PATH]);
  const push = (sample: (out: Map<string, BoneTransport>) => void) =>
    writer.write({ name: 'slide', sample: (_time, out) => sample(out) }, 0, false, {
      delta: 0,
      restarts: true,
    });
  return {
    move: (paths: ReadonlySet<string> | null = planned) =>
      targets.move(
        clip,
        paths,
        new Map([
          [target.uuid, target],
          [PATH, target],
        ]),
        () => mixer.update(1)
      ),
    relayTo: (x: number) =>
      push((out) =>
        out.set(relayLocalKey(PATH), {
          transform: { ...identityTransform3D(), origin: { x, y: 0, z: 0 } },
          correction: false,
          release: targets.releaseOf(PATH),
        })
      ),
    correctBy: (x: number) =>
      push((out) =>
        out.set(relayLocalKey(PATH), {
          transform: { ...identityTransform3D(), origin: { x, y: 0, z: 0 } },
          correction: true,
        })
      ),
    endRelay: () => push(() => {}),
  };
}

async function twoPlayers() {
  const { store, target } = await mountTarget();
  return { target, first: playerOf(store, target, 10), second: playerOf(store, target, 20) };
}

describe('a relay target that two players move', () => {
  it('shows the relay of the last player, also while the mixer of the other one writes', async () => {
    const { target, first, second } = await twoPlayers();
    first.move();
    first.relayTo(100);
    second.move();
    second.relayTo(200);
    first.move();
    first.move();
    expect(target.position.x).toBe(200);
  });

  it('follows the mixer of a player that relays nothing to it', async () => {
    const { target, first, second } = await twoPlayers();
    first.move();
    first.relayTo(100);
    second.move();
    second.move();
    expect(target.position.x).toBe(22);
  });

  it('follows the mixer of a player that only corrects where the target draws', async () => {
    const { target, first } = await twoPlayers();
    first.move();
    first.correctBy(5);
    first.move();
    expect(target.position.x).toBe(12);
    first.relayTo(100);
    first.correctBy(5);
    first.move();
    expect(target.position.x).toBe(13);
  });

  it('follows the mixer of a player again once its relay ends over the relay of the other', async () => {
    const { target, first, second } = await twoPlayers();
    first.move();
    first.relayTo(100);
    second.move();
    second.relayTo(200);
    second.move(null);
    second.endRelay();
    expect(target.position.x).toBe(100);
    second.move(null);
    second.move(null);
    expect(target.position.x).toBe(24);
  });

  it('follows the mixer of a player again once its relay ends under the relay of the other', async () => {
    const { target, first, second } = await twoPlayers();
    first.move();
    first.relayTo(100);
    second.move();
    second.relayTo(200);
    first.move(null);
    first.endRelay();
    expect(target.position.x).toBe(200);
    first.move(null);
    first.move(null);
    expect(target.position.x).toBe(14);
  });

  it('shows the sampled local of the player whose relay ends last', async () => {
    const { target, first, second } = await twoPlayers();
    first.move();
    first.relayTo(100);
    second.move();
    second.relayTo(200);
    second.endRelay();
    first.endRelay();
    expect(target.position.x).toBe(11);
  });
});

/** One clip that holds the bone of the relay at x 3, and keys the relay's target at x 50. */
const PLAYED_SCENE = `[gd_scene format=3]
[sub_resource type="Animation" id="Stand"]
resource_name = "stand"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Rig:tip")
tracks/0/interp = 1
tracks/0/keys = PackedFloat32Array(0, 1, 3, 0, 0)
tracks/1/type = "position_3d"
tracks/1/path = NodePath("Target")
tracks/1/interp = 1
tracks/1/keys = PackedFloat32Array(0, 1, 50, 0, 0)

[sub_resource type="AnimationLibrary" id="Lib"]
_data = {
"stand": SubResource("Stand")
}

${NODES}
[node name="Player" type="AnimationPlayer" parent="."]
libraries/ = SubResource("Lib")
speed_scale = 0.0
`;

describe('a relay target that the clip of a mounted player keys', () => {
  it('stays at its relay while the player plays at speed 0', async () => {
    const { renderer } = await mountWithPlayer(PLAYED_SCENE, 'Root/Player');
    await play();
    // The relay moves its target on the frame after the bone.
    await renderer.advanceFrames(1, 0.1);
    const drawn: number[] = [];
    for (let frame = 0; frame < 3; frame++) {
      await renderer.advanceFrames(1, 0.1);
      drawn.push(objectAt(sceneRoot(renderer), 'Target').position.x);
    }
    expect(drawn).toEqual([3, 3, 3]);
  });
});
