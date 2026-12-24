import { AnimationClip, AnimationMixer, VectorKeyframeTrack, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../godot/math/transform3d';
import { isNewWrite, relayLocalKey, type BoneTransport } from '../../nodes/3d/skeleton3d/poseSample';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { parseTscnContent } from '../../scene/parseScene';
import { AnimatedBonePosesProvider, useBoneTransport } from '../contexts/AnimatedBonePosesContext';
import type { PushStore } from '../contexts/pushStore';
import { useSelection } from '../contexts/SelectionContext';
import { lookupDrawnObjects } from '../drawnObjects';
import { mountWithPlayer, objectAt, play, sceneRoot, stop } from '../testing/animationPlayback';
import { DispatchedScene } from '../testing/DispatchedScene';
import { settleLoads } from '../testing/settleLoads';
import { MovedTargets } from './clipPlayback/movedTargets';
import { enterFrame, nextWrite } from '../writeOrder';
import { mixerRelayTargets } from './mixerRelayTargets';
import { PushedWriter } from './pushedWriter';
import type { PushedClip } from './usePushedWrites';
import { newPlace } from './posePlace.testkit';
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
  const { loader } = createFakeResourceLoader();
  const view = () => (
    <AnimatedBonePosesProvider>
      <DispatchedScene
        sceneGraph={parseTscnContent('[gd_scene format=3]\n' + NODES, 'res://main.tscn').sceneGraph!}
        loader={loader}
        around={(nodes) => (
          <>
            <Capture />
            {nodes}
          </>
        )}
      />
    </AnimatedBonePosesProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(view());
  await settleLoads();
  const target = lookupDrawnObjects(objects, [PATH], null).objects[0]!;
  return { store, target, renderAgain: () => renderer.update(view()) };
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
    writer.write(
      { name: 'slide', sample: (_time, out) => sample(out) },
      0,
      false,
      { delta: 0, restarts: true },
      newPlace()
    );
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

/** Written only by `startFrame`. */
let frame = 0;
const startFrame = () => void (frame = enterFrame(frame));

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

describe('a held relay when the scene renders again', () => {
  async function relayedAndSampled(sampleFirst: boolean) {
    const { store, target, renderAgain } = await mountTarget();
    const targets: MovedTargets = new MovedTargets([target], () => {
      if (targets.shows(target)) target.position.x = 5;
    });
    const relay = () =>
      store.set(relayLocalKey(PATH), {
        transform: { ...identityTransform3D(), origin: { x: 100, y: 0, z: 0 } },
        correction: false,
      });
    const sample = () => {
      targets.noteSample(nextWrite());
      targets.showAgain(new Set([target]));
    };
    for (const write of sampleFirst ? [sample, relay] : [relay, sample]) {
      startFrame();
      write();
    }
    return { target, renderAgain };
  }

  it.each([
    ['at the relay that came after the sample', true, 100],
    ['at the sample that came after the relay', false, 5],
  ])('leaves its target %s', async (_what, sampleFirst, shown) => {
    const { target, renderAgain } = await relayedAndSampled(sampleFirst);
    expect(target.position.x).toBe(shown);
    await renderAgain();
    expect(target.position.x).toBe(shown);
  });
});

describe('a held relay after a later sample of another player', () => {
  const relayAt = (x: number) => ({
    transform: { ...identityTransform3D(), origin: { x, y: 0, z: 0 } },
    correction: false,
  });

  it.each([
    ['moves its target again once its own transform changes', 120, 120],
    ['leaves its target at the sample while it stands', 100, 50],
  ])('%s', async (_what, heldX, shown) => {
    const { store, target } = await mountTarget();
    const writer = new PushedWriter(store, isNewWrite);
    const clip: PushedClip<BoneTransport> = {
      name: 'turn',
      sample: (_time, out) => void out.set(relayLocalKey(PATH), relayAt(100)),
      advanceHeld: (publish) => publish(relayLocalKey(PATH), relayAt(heldX)),
    };
    const targets: MovedTargets = new MovedTargets([target], () => {
      if (targets.shows(target)) target.position.x = 50;
    });
    writer.write(clip, 0, false, { delta: 0, restarts: true }, newPlace());
    startFrame();
    targets.noteSample(nextWrite());
    target.position.x = 50;
    writer.advanceHeld(clip, 0, false, 0.1);
    expect(target.position.x).toBe(shown);
  });
});

describe('a held correction below the relay of another player', () => {
  it('leaves the target at the relay when it changes', async () => {
    const { store, target } = await mountTarget();
    const correctionOf = (x: number) => ({
      transform: { ...identityTransform3D(), origin: { x, y: 0, z: 0 } },
      correction: true,
    });
    const writer = new PushedWriter(store, isNewWrite);
    const clip: PushedClip<BoneTransport> = {
      name: 'turn',
      sample: (_time, out) => void out.set(relayLocalKey(PATH), correctionOf(1)),
      advanceHeld: (publish) => publish(relayLocalKey(PATH), correctionOf(2)),
    };
    writer.write(clip, 0, false, { delta: 0, restarts: true }, newPlace());
    playerOf(store, target, 0).relayTo(100);
    writer.advanceHeld(clip, 0, false, 0.1);
    expect(target.position.x).toBe(100);
  });
});

describe('a relay that ends over the relay of another player', () => {
  it('shows a sample that came after the relay below it', async () => {
    const { store, target } = await mountTarget();
    const [below, above] = [{}, {}];
    const relayTo = (x: number, driver: object) =>
      store.set(
        relayLocalKey(PATH),
        { transform: { ...identityTransform3D(), origin: { x, y: 0, z: 0 } }, correction: false },
        driver
      );
    const targets: MovedTargets = new MovedTargets([target], () => {
      if (targets.shows(target)) target.position.x = 50;
    });
    relayTo(100, below);
    startFrame();
    targets.noteSample(nextWrite());
    relayTo(200, above);
    expect(target.position.x).toBe(200);
    store.set(relayLocalKey(PATH), null, above);
    expect(target.position.x).toBe(50);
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
  /** The player holds the target at its relay, and the next frames draw it there. */
  async function relayed() {
    const { renderer, update } = await mountWithPlayer(PLAYED_SCENE, 'Root/Player');
    const targetX = () => objectAt(sceneRoot(renderer), 'Target').position.x;
    await play();
    await renderer.advanceFrames(2, 0.1);
    expect(targetX()).toBe(3);
    return { renderer, update, targetX };
  }

  /** The bone that the relay reads rests at x 7, and so does the target. */
  const RAISED = 'bones/0/name = "tip"\nbones/0/position = Vector3(7, 0, 0)';
  const raised = PLAYED_SCENE.replace('bones/0/name = "tip"', RAISED);

  it.each([
    ['the text of its clip changed', PLAYED_SCENE.replace('3, 0, 0)', '4, 0, 0)'), 0],
    ['the text of its relay changed', raised, 7],
    [
      'its clip gave way to one that relays nothing',
      raised
        .replace('"stand": ', '"still": ')
        .replace('"stand"', '"still"')
        .replace('NodePath("Rig:tip")', 'NodePath("Rig:driven")'),
      7,
    ],
  ])('goes to its authored place on a stop after %s', async (_what, edited, authored) => {
    const { renderer, update, targetX } = await relayed();
    await update(edited);
    await renderer.advanceFrames(2, 0.1);
    await stop();
    await renderer.advanceFrames(2, 0.1);
    expect(targetX()).toBe(authored);
  });

  it('stays at its relay at speed 0 once another holder of it ends', async () => {
    const { renderer, targetX } = await relayed();
    await renderer.advanceFrames(3, 0.1);
    const ending = new MovedTargets([objectAt(sceneRoot(renderer), 'Target')], () => {});
    ending.restore();
    ending.showOthers();
    ending.release();
    expect(targetX()).toBe(3);
    await renderer.advanceFrames(1, 0.1);
    expect(targetX()).toBe(3);
  });

  it.each(['Node3D', 'PathFollow3D'])(
    'stays at its relay while the player plays a %s at speed 0',
    async (type) => {
      const scene = PLAYED_SCENE.replace('name="Target" type="Node3D"', `name="Target" type="${type}"`);
      const { renderer } = await mountWithPlayer(scene, 'Root/Player');
      await play();
      // The relay moves its target on the frame after the bone.
      await renderer.advanceFrames(1, 0.1);
      const drawn: number[] = [];
      for (let frame = 0; frame < 3; frame++) {
        await renderer.advanceFrames(1, 0.1);
        drawn.push(objectAt(sceneRoot(renderer), 'Target').position.x);
      }
      expect(drawn).toEqual([3, 3, 3]);
    }
  );
});
