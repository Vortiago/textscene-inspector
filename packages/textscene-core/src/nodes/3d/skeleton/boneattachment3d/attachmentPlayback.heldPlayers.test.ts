import { describe, expect, it } from 'vitest';
import { quaternionFromAxisAngle } from '../../../../godot/math/quaternion';
import { identityTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import { PosePlace } from '../../../../r3f/animation/posePlace';
import { PushedWriter } from '../../../../r3f/animation/pushedWriter';
import type { PushStore } from '../../../../r3f/contexts/pushStore';
import { newPushStore } from '../../../../r3f/contexts/pushStore.testkit';
import type { LiveTree } from '../../../../r3f/liveSceneTree';
import { liveTreeOfText, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import '../copytransformmodifier3d/index.r3f';
import '../limitangularvelocitymodifier3d/index.r3f';
import '../lookatmodifier3d/index.r3f';
import { animatedPose } from '../../testing/animatedPose.testkit';
import { isNewWrite, relayLocalKey, type BoneTransport } from '../../skeleton3d/poseSample';
import { ModifierPlayback } from '../../skeleton3d/skeletonPose';
import {
  attachmentClips,
  mixerPlacementInputs,
  playbackFrames,
  type KeptPlayback,
} from './attachmentPlayback';

const rig = (name: string) => `[node name="${name}" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/1/name = "b1"
bones/1/parent = 0
bones/1/position = Vector3(1, 0, 0)
`;
const AT_NINE = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 9, 0, 0)\n';
/** Lets bone b0 of a skeleton turn by one radian in a second. */
const limit = (
  parent: string
) => `[node name="Limit" type="LimitAngularVelocityModifier3D" parent="${parent}"]
max_angular_velocity = 1.0
chain_count = 1
chains/0/root_bone = 0
chains/0/end_bone = 0
`;
/** Turns bone b0 of a skeleton to a node, for a second after each start. */
const lookAt = (
  parent: string,
  node: string
) => `[node name="LookAt" type="LookAtModifier3D" parent="${parent}"]
bone_name = "b0"
bone = 0
target_node = NodePath("../../${node}")
duration = 1.0
`;
/** Gives bone b0 of a skeleton the rotation of a node. */
const copy = (
  parent: string,
  node: string
) => `[node name="Copy" type="CopyTransformModifier3D" parent="${parent}"]
setting_count = 1
settings/0/amount = 1.0
settings/0/apply_bone = 0
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../../${node}")
settings/0/copy = 2
`;
const seat = (parent: string, bone = 0) =>
  `[node name="Seat" type="BoneAttachment3D" parent="${parent}"]\nbone_idx = ${bone}\n`;
/** A skeleton that no clip keys and that moves nothing. */
const SPARE = 'Root/Spare';
const START = '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n' + rig('Spare') + seat('Spare');
const upFrom = (parent: string) => '../'.repeat(parent.split('/').length + 1);
const drive = (parent: string, target: string, bone = 0) =>
  `[node name="Drive${target}" type="BoneAttachment3D" parent="${parent}"]
bone_idx = ${bone}
override_pose = true
use_external_skeleton = true
external_skeleton = NodePath("${upFrom(parent)}${target}")
`;
const relay = (parent: string, target: string, parts: string[] = ['position', 'rotation', 'scale']) =>
  `[node name="To${target}" type="RemoteTransform3D" parent="${parent}"]
remote_path = NodePath("${upFrom(parent)}${target}")
` +
  ['position', 'rotation', 'scale']
    .filter((part) => !parts.includes(part))
    .map((part) => `update_${part} = false\n`)
    .join('');
const targets = (...names: string[]) =>
  names.map((name) => `[node name="${name}" type="Node3D" parent="."]\n`).join('');
/** An attachment on another skeleton, because a clip moves relays only in a scene that has one. */
const DRIVER = rig('Driven') + rig('Driving') + seat('Driving') + drive('Driving/Seat', 'Driven');

const turned = (angle: number) => quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, angle);
const angleOf = ({ basis_x, basis_y }: Transform3D) => Math.atan2(basis_y.x, basis_x.x);
const at = (x: number): Transform3D => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });

/** The angle of b0, the angles of the bones by name, or nothing for a skeleton that a mixer only reads. */
type Keyed = number | Record<string, number>;

/** Keys the bones of each skeleton that `angles` names, and moves each node of `places`. */
function player(
  store: PushStore<BoneTransport>,
  tree: LiveTree,
  angles: Record<string, Keyed>,
  places: Record<string, number> = {}
) {
  const writer = new PushedWriter(store, isNewWrite);
  const kept: KeptPlayback = { played: new Map() };
  const place = new PosePlace();
  const placed = Object.keys(places).map((name) => 'Root/' + name);
  const keyed = Object.keys(angles).map((name) => 'Root/' + name);
  const framesOf = (from: LiveTree, ...others: string[]) =>
    playbackFrames(from, treeSnapshot(from), new Set([...keyed, ...others]), placed);
  let frames = framesOf(tree);
  let hasSpare = false;
  let samples = 0;
  const playbacks = new Map(Object.keys(angles).map((name) => [name, new ModifierPlayback()]));
  const newClips = () =>
    attachmentClips(
      {
        name: 'turn',
        sample(_time, out, _isMovingBack, step) {
          samples++;
          for (const [name, keyed] of Object.entries(angles)) {
            const bones = Object.entries(typeof keyed === 'number' ? { b0: keyed } : keyed);
            out.set('Root/' + name, {
              ...animatedPose('b0', {}, step, playbacks.get(name)),
              bones: new Map(bones.map(([bone, angle]) => [bone, { rotation: [turned(angle)] }])),
            });
          }
        },
      },
      {
        read(path) {
          const x = places[path.slice('Root/'.length)];
          return x === undefined ? undefined : at(x);
        },
      },
      kept
    );
  let clips = newClips();
  const newClip = () => clips(frames, mixerPlacementInputs(frames, placed));
  let clip = newClip();
  return {
    angles,
    places,
    play(restarts = false) {
      place.renew();
      writer.write(clip, 0, false, { delta: restarts ? 0 : 0.1, restarts }, place);
    },
    hold() {
      place.hold();
      writer.advanceHeld(clip, 0, false, 0.1);
    },
    /** Draws the held pose once more, as a player does whose frames changed. `changed` replaces the tree. */
    redraw(changed = tree) {
      hasSpare = !hasSpare;
      frames = framesOf(changed, ...(hasSpare ? [SPARE] : []));
      clip = newClip();
      place.hold();
      writer.write(clip, 0, false, { delta: 0, restarts: false }, place);
    },
    /** The redraw of a player whose clips were bound again. */
    rebind(changed = tree) {
      clips = newClips();
      writer.release();
      this.redraw(changed);
    },
    release: () => writer.release(),
    samples: () => samples,
  };
}

function stage(scene: string | LiveTree) {
  const store = newPushStore<BoneTransport>();
  const tree = typeof scene === 'string' ? liveTreeOfText(START + scene) : scene;
  const shown = (key: string): BoneTransport => {
    let value: BoneTransport | null = null;
    store.subscribe(key, (next) => (value = next))();
    if (!value) throw new Error('expected a value at ' + key);
    return value;
  };
  const target = (name: string) => {
    const value = shown(relayLocalKey('Root/' + name));
    if (!('correction' in value)) throw new Error('expected a relay at ' + name);
    return value.transform;
  };
  const bone = (name: string, index = 0) => {
    const value = shown('Root/' + name);
    if (!('drawn' in value)) throw new Error('expected a sampled skeleton at ' + name);
    return value.drawn.globalPose(index);
  };
  /** A player that stands at angle 0, was moved to `to`, and is held while its limiters turn. */
  const turning = (from: Record<string, Keyed>, to: Record<string, Keyed>) => {
    const first = player(store, tree, { ...from });
    for (let step = 0; step < 6; step++) first.play(step === 0);
    Object.assign(first.angles, to);
    first.play();
    return first;
  };
  /** A player whose relays have all landed. */
  const settled = (angles: Record<string, Keyed>, places?: Record<string, number>) => {
    const second = player(store, tree, angles, places);
    for (let step = 0; step < 8; step++) second.play(step === 0);
    return second;
  };
  /** A later player that samples once and is held. */
  const later = (angles: Record<string, Keyed>, places?: Record<string, number>) => {
    const second = player(store, tree, angles, places);
    second.play(true);
    return second;
  };
  const holdAll = (frames: number, ...players: { hold(): void }[]) => {
    for (let frame = 0; frame < frames; frame++) for (const each of players) each.hold();
  };
  return { store, tree, shown, target, bone, turning, settled, later, holdAll };
}

/** An attachment under A that signals with B, and that an instance moved to C. */
const retargeted = (name: string, attachment: string, below = '') =>
  liveTreeOfText(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="Base"]
[node name="Root" instance=ExtResource("Base")]
[node name="${name}" parent="A" index="0"]
use_external_skeleton = true
external_skeleton = NodePath("../../C")
`,
    {
      'res://base.tscn': START + rig('A') + attachment + rig('B') + limit('B') + seat('B') + below + rig('C'),
    }
  );
const signalling = (name: string, bone: number) =>
  `[node name="${name}" type="BoneAttachment3D" parent="A"]
bone_idx = ${bone}
external_skeleton = NodePath("../../B")
`;

describe('two held players', () => {
  describe('a held player whose skeleton turns, under a later player that holds another one', () => {
    const A = rig('A') + limit('A') + seat('A');
    const C = rig('C') + seat('C');

    it.each([
      ['both relays write each part', undefined],
      ['the relay of the other skeleton writes no part', []],
      ['the relay of the other skeleton writes the scale alone', ['scale']],
    ])('moves the target of two relays on, where %s', (_what, parts) => {
      const scene = targets('T') + A + relay('A/Seat', 'T') + C + relay('C/Seat', 'T', parts) + DRIVER;
      const { target, bone, turning, later, holdAll } = stage(scene);
      const first = turning({ A: 0, C: 0 }, { A: 1 });
      const second = later({ C: 0.3 });
      holdAll(16, first, second);
      expect(angleOf(bone('A'))).toBeCloseTo(1, 4);
      expect(angleOf(target('T'))).toBeCloseTo(1, 4);
    });

    it('moves the end of a long chain of relays on', () => {
      const chain =
        relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4') + relay('T4', 'T5');
      const scene = targets('T1', 'T2', 'T3', 'T4', 'T5') + A + C + relay('C/Seat', 'T5') + chain + DRIVER;
      const { target, turning, later, holdAll } = stage(scene);
      const first = turning({ A: 0, C: 0 }, { A: 1 });
      const second = later({ C: 0.3 });
      holdAll(16, first, second);
      expect(angleOf(target('T5'))).toBeCloseTo(1, 4);
    });

    it.each([
      ['its attachment drives', drive('A/Seat', 'B')],
      [
        'the end of a chain of its relays drives',
        relay('A/Seat', 'T1') +
          relay('T1', 'T2') +
          relay('T2', 'T3') +
          relay('T3', 'T4') +
          rig('B') +
          drive('T4', 'B'),
      ],
    ])('moves a skeleton on that %s', (_what, driver) => {
      const below = driver.includes(rig('B')) ? driver : rig('B') + driver;
      const { bone, turning, later, holdAll } = stage(targets('T1', 'T2', 'T3', 'T4') + A + below);
      const first = turning({ A: 0 }, { A: 1 });
      const second = later({ B: 0.3 });
      holdAll(16, first, second);
      expect(angleOf(bone('B'))).toBeCloseTo(1, 4);
    });
  });

  describe('a held player under a later one that holds its turning skeleton', () => {
    it('leaves the skeleton, though its own attachment writes another bone of it', () => {
      const scene =
        rig('A') +
        seat('A') +
        drive('A/Seat', 'B', 1) +
        rig('B') +
        limit('B') +
        seat('B') +
        relay('B/Seat', 'T') +
        targets('T');
      const { bone, target, turning, later, holdAll } = stage(scene);
      const first = turning({ A: 0, B: 0 }, { B: 1 });
      const second = later({ B: -0.3 });
      holdAll(16, first, second);
      expect([bone('B'), target('T')].map(angleOf)).toEqual(
        [-0.3, -0.3].map((angle) => expect.closeTo(angle, 4))
      );
    });

    it('leaves the target of a relay that lands late, where another skeleton of it shows', () => {
      const chain = relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4');
      const scene =
        targets('T1', 'T2', 'T3', 'T4') +
        rig('A') +
        limit('A') +
        seat('A') +
        chain +
        rig('C') +
        seat('C') +
        relay('C/Seat', 'T4') +
        DRIVER;
      const { bone, target, turning, settled, holdAll } = stage(scene);
      const first = turning({ A: 0, C: 0 }, { A: 1 });
      const second = settled({ A: -0.3 });
      first.play();
      second.play();
      holdAll(16, first, second);
      expect([bone('A'), target('T4')].map(angleOf)).toEqual(
        [-0.3, -0.3].map((angle) => expect.closeTo(angle, 4))
      );
    });

    it('leaves the target of a relay that is itself the target at the end of a chain', () => {
      const chain = relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'L');
      const local = `[node name="L" type="RemoteTransform3D" parent="."]
remote_path = NodePath("../T")
use_global_coordinates = false
`;
      const { store, tree, target, settled, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T') + rig('A') + seat('A') + chain + local + DRIVER
      );
      const second = settled({ A: -0.3 });
      expect(angleOf(target('T'))).toBeCloseTo(-0.3, 4);
      const first = player(store, tree, { A: 1 });
      first.play(true);
      second.play();
      holdAll(6, first, second);
      expect(['L', 'T'].map((name) => angleOf(target(name)))).toEqual(
        [-0.3, -0.3].map((at) => expect.closeTo(at, 4))
      );
    });

    it('leaves the end of a chain of relays below a skeleton whose own node both of them move', () => {
      const chain = relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4');
      const outside = `[node name="Outside" type="BoneAttachment3D" parent="."]
bone_idx = 0
use_external_skeleton = true
external_skeleton = NodePath("../A")
`;
      const { store, tree, target, settled, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4') + rig('A') + seat('A') + chain + outside + DRIVER
      );
      const second = settled({ A: -0.3 }, { A: 2 });
      expect(target('T4').origin.x).toBeCloseTo(2, 4);
      const first = player(store, tree, { A: 1 }, { A: 3 });
      first.play(true);
      second.play();
      holdAll(6, first, second);
      expect([angleOf(target('T4')), target('T4').origin.x]).toEqual(
        [-0.3, 2].map((at) => expect.closeTo(at, 4))
      );
    });

    it('goes on where it stood once the later one ends, and its target with it', () => {
      const scene = targets('T') + rig('A') + limit('A') + seat('A') + relay('A/Seat', 'T') + DRIVER;
      const { bone, target, turning, later, holdAll } = stage(scene);
      const first = turning({ A: 0 }, { A: 1 });
      const second = later({ A: -0.3 });
      holdAll(3, first, second);
      second.release();
      expect(angleOf(bone('A'))).toBeCloseTo(0.1, 4);
      holdAll(16, first);
      expect([bone('A'), target('T')].map(angleOf)).toEqual([1, 1].map((angle) => expect.closeTo(angle, 4)));
    });

    it('stands where it stood while each frame draws the covered pose once more', () => {
      const scene = targets('T') + rig('A') + limit('A') + seat('A') + relay('A/Seat', 'T') + DRIVER;
      const { bone, turning, later } = stage(scene);
      const first = turning({ A: 0 }, { A: 1 });
      const second = later({ A: -0.3 });
      for (let frame = 0; frame < 5; frame++) {
        first.redraw();
        first.hold();
      }
      second.release();
      expect(angleOf(bone('A'))).toBeCloseTo(0.1, 4);
    });

    it('moves the target of a bone that turns on while each frame draws the pose once more', () => {
      const scene =
        targets('T') +
        rig('A') +
        limit('A') +
        seat('A') +
        relay('A/Seat', 'T') +
        rig('C') +
        seat('C') +
        relay('C/Seat', 'T') +
        DRIVER;
      const { bone, target, turning, settled } = stage(scene);
      const first = turning({ A: 0 }, { A: 0.5 });
      settled({ C: -0.3 });
      for (let frame = 0; frame < 8; frame++) {
        first.redraw();
        first.hold();
      }
      expect([bone('A'), target('T')].map(angleOf)).toEqual(
        [0.5, 0.5].map((angle) => expect.closeTo(angle, 4))
      );
    });

    it('leaves the end of a chain of relays below a node that both of them move', () => {
      const chain = relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4') + relay('T4', 'T5');
      const scene =
        targets('T1', 'T2', 'T3', 'T4', 'T5') +
        rig('A') +
        seat('A') +
        relay('A/Seat', 'T1', ['rotation']) +
        chain +
        DRIVER;
      const { store, tree, target, later, holdAll } = stage(scene);
      const first = player(store, tree, { A: 0 }, { T1: 3 });
      first.play(true);
      const second = later({ A: 0 }, { T1: 8 });
      for (let frame = 0; frame < 6; frame++) second.play();
      first.places.T1 = 4;
      first.play();
      second.play();
      holdAll(8, first, second);
      expect(target('T5').origin.x).toBeCloseTo(8, 4);
    });

    it('leaves the end of a chain of relays once its clip moves no other node any more', () => {
      const chain = relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4');
      const { store, tree, target, later, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4', 'M', 'N') +
          rig('A') +
          seat('A') +
          chain +
          relay('N', 'M') +
          DRIVER +
          relay('Driving/Seat', 'N', ['scale'])
      );
      const first = player(store, tree, { A: 0, Driving: 0 }, { N: 3 });
      first.play(true);
      const second = later({ A: -0.3 });
      holdAll(6, first, second);
      delete first.places.N;
      delete first.angles.Driving;
      first.angles.A = 1;
      first.play();
      second.play();
      holdAll(8, first, second);
      expect(angleOf(target('T4'))).toBeCloseTo(-0.3, 4);
    });

    it('leaves a target that its late relay reaches first, while a skeleton with no attachment turns', () => {
      const chain = relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4');
      const { store, tree, bone, shown, target, later, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4') + rig('A') + seat('A') + chain + rig('Plain') + DRIVER
      );
      const second = later({ A: -0.3 });
      for (let frame = 0; frame < 6; frame++) second.play();
      const first = player(store, tree, { A: 1, Plain: 1 });
      first.play(true);
      second.play();
      for (let frame = 0; frame < 6; frame++) {
        const plain = shown('Root/Plain');
        if (!('step' in plain)) throw new Error('expected plain tracks');
        plain.step.needsFrame = plain.playback.isTurning = true;
        holdAll(1, first, second);
      }
      expect([bone('A'), target('T4')].map(angleOf)).toEqual([-0.3, -0.3].map((at) => expect.closeTo(at, 4)));
    });

    it('leaves the target of its relay, which both of them key too, while another skeleton turns', () => {
      const scene =
        targets('T') +
        rig('A') +
        limit('A') +
        seat('A') +
        relay('A/Seat', 'T') +
        rig('C') +
        limit('C') +
        seat('C') +
        DRIVER;
      const { store, tree, bone, target, settled, holdAll } = stage(scene);
      const first = player(store, tree, { A: 0, C: 0 }, { T: 50 });
      for (let step = 0; step < 4; step++) first.play(step === 0);
      const second = settled({ A: -0.3 }, { T: 60 });
      Object.assign(first.angles, { A: 1, C: 1 });
      first.play();
      second.play();
      holdAll(6, first, second);
      expect(angleOf(bone('C'))).toBeGreaterThan(0.5);
      expect([target('T').origin.x, angleOf(target('T'))]).toEqual(
        [0, -0.3].map((at) => expect.closeTo(at, 4))
      );
    });

    it('leaves the skeleton, though the later one does not key each bone of it', () => {
      const { bone, turning, later, holdAll } = stage(
        rig('A') + limit('A').replace('end_bone = 0', 'end_bone = 1') + seat('A') + DRIVER
      );
      const first = turning({ A: { b0: 0, b1: 0 } }, { A: { b0: 0, b1: 1 } });
      const second = later({ A: { b1: -0.3 } });
      holdAll(16, first, second);
      expect([bone('A'), bone('A', 1)].map(angleOf)).toEqual([0, -0.3].map((at) => expect.closeTo(at, 4)));
    });

    it('leaves a skeleton whose modifiers follow the other one, and that no clip keys', () => {
      const { bone, turning, later, holdAll } = stage(
        rig('A') + seat('A') + rig('B') + copy('B', 'A/Seat') + limit('B') + seat('B') + DRIVER
      );
      const first = turning({ A: 0, B: {} }, { A: 1 });
      const second = later({ A: -0.3, B: {} });
      holdAll(16, first, second);
      expect(['A', 'B'].map((name) => angleOf(bone(name)))).toEqual(
        [-0.3, -0.3].map((at) => expect.closeTo(at, 4))
      );
    });

    it('leaves a skeleton that its queue drives, where a mixer reads that skeleton for both', () => {
      const { bone, turning, later, holdAll } = stage(
        rig('A') + seat('A') + drive('A/Seat', 'B') + rig('B') + seat('B')
      );
      const first = turning({ A: 0, B: {} }, { A: 1 });
      const second = later({ A: -0.3, B: {} });
      for (let step = 0; step < 3; step++) second.play();
      holdAll(4, first, second);
      expect(['A', 'B'].map((name) => angleOf(bone(name)))).toEqual(
        [-0.3, -0.3].map((at) => expect.closeTo(at, 4))
      );
    });

    it('samples no more until the later one ends', () => {
      const { turning, later, holdAll } = stage(rig('A') + limit('A') + seat('A') + DRIVER);
      const first = turning({ A: 0 }, { A: 1 });
      const second = later({ A: -0.3 });
      holdAll(1, first, second);
      const before = first.samples();
      holdAll(5, first, second);
      expect(first.samples()).toBe(before);
      second.release();
      holdAll(2, first);
      expect(first.samples()).toBe(before + 2);
    });
  });

  describe('a held player whose pose is drawn once more', () => {
    const chain = relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4');
    const again = ['redraw', 'rebind'] as const;

    it.each(again)('leaves the target of its late relay to a later player: %s', (draw) => {
      const { target, settled, later, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4') +
          rig('A') +
          seat('A') +
          chain +
          rig('C') +
          seat('C') +
          relay('C/Seat', 'T4') +
          DRIVER
      );
      const first = settled({ A: 1 });
      const second = later({ C: 0.3 });
      holdAll(4, first, second);
      expect(angleOf(target('T4'))).toBeCloseTo(0.3, 4);
      first[draw]();
      holdAll(8, first, second);
      expect(['T1', 'T4'].map((name) => angleOf(target(name)))).toEqual(
        [1, 0.3].map((at) => expect.closeTo(at, 4))
      );
    });

    it('moves the target on whose relay is on its way at the redraw', () => {
      const { target, settled, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4') +
          rig('A') +
          seat('A') +
          chain +
          rig('C') +
          seat('C') +
          relay('C/Seat', 'T4') +
          DRIVER
      );
      const first = settled({ A: 1 });
      const second = settled({ C: 0.3 });
      first.angles.A = 2;
      first.play();
      second.play();
      holdAll(1, first, second);
      expect(angleOf(target('T4'))).toBeCloseTo(0.3, 4);
      first.redraw();
      holdAll(4, first, second);
      expect(angleOf(target('T4'))).toBeCloseTo(2, 4);
    });

    describe('while the end of a chain of relays is on its way', () => {
      const scene = (other: string, first = relay('A/Seat', 'T1')) =>
        targets('T1', 'T2', 'T3', 'T4') +
        rig('A') +
        seat('A') +
        chain.replace(relay('A/Seat', 'T1'), first) +
        rig('C') +
        seat('C') +
        relay('C/Seat', other) +
        DRIVER;

      it('moves that end on, also with a redraw on each frame', () => {
        const { target, settled } = stage(scene('T4'));
        const first = settled({ A: 1 });
        const second = settled({ C: 0.3 });
        first.angles.A = 2;
        first.play();
        second.play();
        expect(angleOf(target('T4'))).toBeCloseTo(0.3, 4);
        for (let frame = 0; frame < 3; frame++) first.redraw();
        expect(angleOf(target('T4'))).toBeCloseTo(2, 4);
      });

      it.each(again)('moves that end on, where it keys the head of the chain too: %s', (draw) => {
        const { target, settled, holdAll } = stage(scene('T4', relay('A/Seat', 'T1', ['rotation'])));
        const first = settled({ A: 1 }, { T1: 3 });
        const second = settled({ C: 0.3 });
        first.angles.A = 2;
        first.play();
        second.play();
        holdAll(1, first, second);
        expect(angleOf(target('T4'))).toBeCloseTo(0.3, 4);
        first[draw]();
        expect(angleOf(target('T4'))).toBeCloseTo(2, 4);
      });

      it('leaves that end to a later player that holds the node before it', () => {
        const { target, settled, holdAll } = stage(scene('T3'));
        const first = settled({ A: 1 });
        const second = settled({ C: 0.3 });
        first.angles.A = 2;
        first.play();
        holdAll(1, first);
        expect(['T3', 'T4'].map((name) => angleOf(target(name)))).toEqual(
          [2, 1].map((at) => expect.closeTo(at, 4))
        );
        second.play();
        first.redraw();
        expect(['T3', 'T4'].map((name) => angleOf(target(name)))).toEqual(
          [0.3, 0.3].map((at) => expect.closeTo(at, 4))
        );
      });
    });

    it('moves the skeleton on that a signal is about to move', () => {
      const { bone, settled } = stage(
        retargeted('Driver', signalling('Driver', 0) + 'override_pose = true\n', relay('B/Seat', 'A'))
      );
      const first = settled({ B: 0, C: 0 });
      const second = settled({ C: -0.3 });
      first.angles.B = 1;
      for (let frame = 0; frame < 3; frame++) first.play();
      second.play();
      expect(angleOf(bone('C'))).toBeCloseTo(-0.3, 4);
      first.redraw();
      expect(angleOf(bone('C'))).toBeGreaterThan(0);
    });

    it('moves the skeleton on where the signal is all that is left of a chain', () => {
      const { bone, settled, holdAll } = stage(
        retargeted(
          'Driver',
          signalling('Driver', 0) + 'override_pose = true\n',
          targets('T1', 'T2', 'T3', 'T4') +
            rig('D') +
            seat('D') +
            chain.replaceAll('"A/Seat"', '"D/Seat"') +
            drive('T4', 'B', 1)
        )
      );
      const first = settled({ D: 1, C: 0.5 });
      const second = settled({ C: 0.3 });
      holdAll(6, first, second);
      first.angles.D = 2;
      first.play();
      holdAll(2, first);
      second.play();
      expect(angleOf(bone('C'))).toBeCloseTo(0.3, 4);
      first.redraw();
      expect(angleOf(bone('C'))).toBeCloseTo(0, 4);
    });

    it('shows its skeleton again once the later player ends', () => {
      const { bone, settled } = stage(rig('A') + seat('A') + DRIVER);
      const first = settled({ A: 1 });
      const second = settled({ A: 0.3 });
      first.redraw();
      expect(angleOf(bone('A'))).toBeCloseTo(0.3, 4);
      second.release();
      expect(angleOf(bone('A'))).toBeCloseTo(1, 4);
    });

    it('shows the end of a chain of relays at once', () => {
      const { target, settled } = stage(
        targets('T1', 'T2', 'T3', 'T4') + rig('A') + seat('A') + chain + DRIVER
      );
      const first = settled({ A: 1 });
      first.redraw();
      expect(angleOf(target('T4'))).toBeCloseTo(1, 4);
    });

    it('ends with relays that push each other for ever', () => {
      const { target, settled } = stage(
        targets('T1', 'T2') +
          rig('A') +
          seat('A') +
          relay('A/Seat', 'T1') +
          relay('T1', 'T2').replace(
            '[node name="ToT2"',
            '[node name="Offset" type="Node3D" parent="T2"]\ntransform = ' + AT_NINE + '[node name="ToT2"'
          ) +
          relay('T2/Offset', 'T1') +
          DRIVER
      );
      const first = settled({ A: 1 });
      first.redraw();
      expect(target('T1').origin.x).not.toBe(0);
    });

    it.each([
      ['a relay that stands', 1],
      ['a relay that moved after the last sample', 2],
    ])('shows at once what a node had that it keys below %s', (_what, angle) => {
      const { target, settled, holdAll } = stage(
        targets('T') + rig('A') + seat('A') + relay('A/Seat', 'T') + DRIVER
      );
      const first = settled({ A: 1 }, { T: 3 });
      first.angles.A = angle;
      first.play();
      holdAll(4, first);
      const held = target('T');
      first.redraw();
      expect(target('T')).toEqual(held);
    });

    it.each(again)('moves the target of a skeleton that it holds over an earlier player: %s', (draw) => {
      const from = 'duration = 0.0';
      const scene =
        targets('T', 'Goal') +
        'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 1, 2)\n' +
        rig('A') +
        lookAt('A', 'Goal').replace('duration = 1.0', from) +
        seat('A') +
        relay('A/Seat', 'T') +
        rig('C') +
        limit('C') +
        seat('C') +
        relay('C/Seat', 'T') +
        DRIVER;
      const { bone, target, turning, settled, holdAll } = stage(
        scene.replace(from, from + '\nactive = false')
      );
      const earlier = turning({ A: 0, C: 0 }, { C: 0.3 });
      const first = settled({ A: 0.2 });
      holdAll(8, earlier, first);
      expect(target('T').basis_x).toEqual(bone('C').basis_x);
      first[draw](liveTreeOfText(START + scene));
      expect(target('T').basis_x).toEqual(bone('A').basis_x);
    });

    it('turns no bone of a skeleton on once an edit removed the track of it', () => {
      const { bone, turning, holdAll } = stage(
        rig('A') + seat('A') + rig('B') + limit('B') + drive('A/Seat', 'B', 1)
      );
      const first = turning({ A: 0, B: 0 }, { A: 1, B: 1 });
      holdAll(2, first);
      expect(angleOf(bone('B'))).toBeCloseTo(0.3, 4);
      delete first.angles.B;
      first.rebind();
      expect(angleOf(bone('B'))).toBeCloseTo(0, 4);
    });

    it('moves the target of a skeleton that an edit moves, though another one drives it', () => {
      const from = 'duration = 1.0';
      const scene =
        targets('T', 'Goal') +
        'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 1, 2)\n' +
        rig('A') +
        seat('A') +
        rig('B') +
        drive('A/Seat', 'B', 1) +
        lookAt('B', 'Goal') +
        seat('B') +
        relay('B/Seat', 'T') +
        rig('C') +
        seat('C') +
        relay('C/Seat', 'T');
      const { bone, target, settled, holdAll } = stage(scene.replace(from, from + '\nactive = false'));
      const first = settled({ A: 1 });
      const second = settled({ C: 0.3 });
      holdAll(16, first, second);
      expect(angleOf(target('T'))).toBeCloseTo(0.3, 4);
      first.redraw(liveTreeOfText(START + scene.replace(from, 'duration = 0.0')));
      holdAll(4, first, second);
      expect(target('T').basis_x).toEqual(bone('B').basis_x);
    });

    it.each(again)('leaves a skeleton that it keys and drives to a later player: %s', (draw) => {
      const { bone, settled, later, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4') + rig('A') + seat('A') + chain + rig('B') + drive('T4', 'B', 1)
      );
      const first = settled({ A: 1, B: 0.5 });
      const second = later({ B: -0.3 });
      holdAll(4, first, second);
      first[draw]();
      holdAll(4, first, second);
      expect(angleOf(bone('B'))).toBeCloseTo(-0.3, 4);
    });

    it.each(again)('leaves the target of a skeleton whose late driver has not landed: %s', (draw) => {
      const { target, settled, later, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4', 'U') +
          rig('A') +
          seat('A') +
          chain +
          rig('B') +
          drive('T4', 'B', 1) +
          seat('B', 1) +
          relay('B/Seat', 'U') +
          rig('C') +
          seat('C') +
          relay('C/Seat', 'U')
      );
      const first = settled({ A: 1, B: 0.5 });
      const second = later({ C: 0.3 });
      holdAll(4, first, second);
      expect(angleOf(target('U'))).toBeCloseTo(0.3, 4);
      first[draw]();
      holdAll(8, first, second);
      expect(angleOf(target('U'))).toBeCloseTo(0.3, 4);
    });

    it.each(again)('leaves a skeleton that a signal moves to a later player: %s', (draw) => {
      const late = chain.replaceAll('"A/Seat"', '"D/Seat"') + drive('T4', 'B', 1);
      const { bone, settled, later, holdAll } = stage(
        retargeted(
          'Driver',
          signalling('Driver', 0) + 'override_pose = true\n',
          targets('T1', 'T2', 'T3', 'T4') + rig('D') + seat('D') + relay('D/Seat', 'A') + late
        )
      );
      const first = settled({ D: 1, B: 0, C: 0.5 });
      expect(angleOf(bone('C'))).toBeCloseTo(1, 4);
      const second = later({ C: 0.3 });
      holdAll(4, first, second);
      first[draw]();
      holdAll(4, first, second);
      expect(angleOf(bone('C'))).toBeCloseTo(0.3, 4);
    });

    describe('with a chain of relays below a node that it keys', () => {
      const scene =
        targets('T1', 'T2', 'T3', 'T4', 'T5') +
        [1, 2, 3, 4].map((from) => relay('T' + from, 'T' + (from + 1))).join('') +
        rig('C') +
        seat('C') +
        relay('C/Seat', 'T5') +
        DRIVER +
        relay('Driving/Seat', 'T1', ['scale']);

      it.each(again)('leaves the end of the chain to a later player: %s', (draw) => {
        const { target, settled, holdAll } = stage(scene);
        const first = settled({ Driving: 0 }, { T1: 3 });
        const second = settled({ C: 0.3 });
        first[draw]();
        holdAll(8, first, second);
        expect([angleOf(target('T5')), target('T4').origin.x]).toEqual(
          [0.3, 3].map((at) => expect.closeTo(at, 4))
        );
      });

      it.each([0, 8])(
        'moves the end of the chain over that player with a new pose %i frames later',
        (frames) => {
          const { target, settled, holdAll } = stage(scene);
          const first = settled({ Driving: 0 }, { T1: 3 });
          const second = settled({ C: 0.3 });
          first.redraw();
          holdAll(frames, first, second);
          first.places.T1 = 5;
          first.play();
          second.play();
          holdAll(8, first, second);
          expect(target('T5').origin.x).toBeCloseTo(5, 4);
        }
      );
    });

    describe('whose modifier turns for a second', () => {
      const goal = (name: string, x: number) =>
        `[node name="${name}" type="Node3D" parent="."]\ntransform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, 1, 2)\n`;
      const MESH = '[node name="Mesh" type="MeshInstance3D" parent="T"]\n';
      const scene =
        targets('T') +
        MESH +
        goal('Goal', 3) +
        goal('Other', -3) +
        rig('A') +
        lookAt('A', 'Goal') +
        seat('A') +
        relay('A/Seat', 'T') +
        rig('C') +
        seat('C') +
        relay('C/Seat', 'T') +
        DRIVER;
      const edited = (from: string, to: string) => liveTreeOfText(START + scene.replace(from, to));

      /** The first player, after `frames` held ones, under a later player that holds T. */
      function turned(frames: number) {
        const at = stage(scene);
        const first = at.settled({ A: 0 });
        at.holdAll(frames, first);
        const second = at.settled({ C: 0.3 });
        expect(angleOf(at.target('T'))).toBeCloseTo(0.3, 4);
        return { ...at, first, holdBoth: (count: number) => at.holdAll(count, first, second) };
      }

      it('starts no turn that has ended again, and leaves its target', () => {
        const { bone, target, first, holdBoth } = turned(16);
        const turnedTo = bone('A');
        first.redraw(edited('', ''));
        expect(bone('A')).toEqual(turnedTo);
        holdBoth(16);
        expect(angleOf(target('T'))).toBeCloseTo(0.3, 4);
      });

      it('goes on with a turn that has not ended, and moves its target', () => {
        const { bone, target, first, holdBoth } = turned(0);
        const reached = bone('A');
        first.redraw();
        expect(bone('A')).toEqual(reached);
        holdBoth(16);
        expect(bone('A')).not.toEqual(reached);
        expect(target('T').basis_x).toEqual(bone('A').basis_x);
      });

      it('moves its target with a turn to another node', () => {
        const { bone, target, first, holdBoth } = turned(16);
        const turnedTo = bone('A');
        first.redraw(edited('../../Goal', '../../Other'));
        holdBoth(16);
        expect(bone('A')).not.toEqual(turnedTo);
        expect(target('T').basis_x).toEqual(bone('A').basis_x);
      });

      it('moves its target at once with an edit that needs no turn', () => {
        const { bone, target, first, holdBoth } = turned(16);
        first.redraw(edited('duration = 1.0', 'active = false'));
        holdBoth(1);
        expect(target('T').basis_x).toEqual(bone('A').basis_x);
      });

      it('leaves its target with a move of a mesh below it', () => {
        const { target, first, holdBoth } = turned(16);
        first.redraw(edited(MESH, MESH + 'transform = ' + AT_NINE));
        holdBoth(4);
        expect(angleOf(target('T'))).toBeCloseTo(0.3, 4);
      });

      it('moves its target with a move of the skeleton itself', () => {
        const { target, first, holdBoth } = turned(16);
        first.redraw(edited(rig('A'), rig('A') + 'transform = ' + AT_NINE));
        holdBoth(1);
        expect(target('T').origin.x).toBe(9);
      });
    });

    it.each(again)('keeps the target that its relay moved on over a later player: %s', (draw) => {
      const { target, turning, later, holdAll } = stage(
        targets('T') +
          rig('A') +
          limit('A') +
          seat('A') +
          relay('A/Seat', 'T') +
          rig('C') +
          seat('C') +
          relay('C/Seat', 'T') +
          DRIVER
      );
      const first = turning({ A: 0 }, { A: 1 });
      const second = later({ C: 0.3 });
      holdAll(16, first, second);
      expect(angleOf(target('T'))).toBeCloseTo(1, 4);
      first[draw]();
      holdAll(4, first, second);
      expect(angleOf(target('T'))).toBeCloseTo(1, 4);
    });
  });

  describe('a held player beside a later one that does not hold all that it moves', () => {
    it('moves the end of a chain of relays below a node that it keys, where the later one covers its skeleton', () => {
      const chain = [1, 2, 3, 4, 5, 6, 7].map((at) => relay('T' + at, 'T' + (at + 1))).join('');
      const scene =
        targets('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'U') +
        chain +
        rig('A') +
        seat('A') +
        relay('A/Seat', 'U') +
        DRIVER +
        relay('Driving/Seat', 'T1', ['scale']);
      const { store, tree, target, later, holdAll } = stage(scene);
      const first = player(store, tree, { A: 0, Driving: 0 }, { T1: 1 });
      first.play(true);
      holdAll(6, first);
      delete first.angles.Driving;
      first.places.T1 = 3;
      first.play();
      const second = later({ A: -0.3 });
      holdAll(6, first, second);
      expect(target('T8').origin.x).toBeCloseTo(3, 4);
    });

    it('samples on for a skeleton with no attachment that turns, while another one waits', () => {
      const { shown, turning, later, holdAll } = stage(
        rig('A') + limit('A') + seat('A') + rig('Plain') + DRIVER
      );
      const first = turning({ A: 0, Plain: 0 }, { A: 1 });
      const second = later({ A: -0.3 });
      holdAll(2, first, second);
      const before = first.samples();
      holdAll(1, first, second);
      expect(first.samples()).toBe(before);
      const plain = shown('Root/Plain');
      if (!('step' in plain)) throw new Error('expected plain tracks');
      plain.step.needsFrame = true;
      holdAll(1, first, second);
      expect(first.samples()).toBe(before + 1);
    });

    it('moves the end of a chain of relays on after its clip stopped keying the skeleton', () => {
      const chain = relay('A/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4');
      const { store, tree, target, holdAll } = stage(
        targets('T1', 'T2', 'T3', 'T4') + rig('A') + seat('A') + chain + rig('Plain') + DRIVER
      );
      const first = player(store, tree, { A: 1, Plain: 0 });
      first.play(true);
      delete first.angles.A;
      first.play();
      holdAll(6, first);
      expect(angleOf(target('T4'))).toBeCloseTo(1, 4);
    });

    it('moves the end of a chain of relays while it keys no skeleton with an attachment', () => {
      const chain = [1, 2, 3, 4, 5].map((at) => relay('T' + at, 'T' + (at + 1))).join('');
      const scene =
        targets('T1', 'T2', 'T3', 'T4', 'T5', 'T6') +
        chain +
        rig('Plain') +
        DRIVER +
        relay('Driving/Seat', 'T1', ['scale']);
      const { store, tree, target, holdAll } = stage(scene);
      const first = player(store, tree, { Driving: 0, Plain: 0 }, { T1: 3 });
      delete first.angles.Driving;
      first.play(true);
      holdAll(6, first);
      expect(target('T6').origin.x).toBeCloseTo(3, 4);
    });
  });

  describe('a held player that moves an attachment which signals with one skeleton and stands on another', () => {
    it('moves the skeleton on that the attachment writes, over a later player that keys it', () => {
      const scene = retargeted(
        'Driver',
        signalling('Driver', 0) + 'override_pose = true\n',
        relay('B/Seat', 'A')
      );
      const { bone, turning, later, holdAll } = stage(scene);
      const first = turning({ B: 0, C: 0 }, { B: 1 });
      const second = later({ C: 0.3 });
      holdAll(20, first, second);
      expect(['B', 'C'].map((name) => angleOf(bone(name)))).toEqual(
        [1, 1].map((at) => expect.closeTo(at, 4))
      );
    });

    it('leaves the skeleton to a later player that holds the one which signals', () => {
      const scene = retargeted('Driver', signalling('Driver', 0) + 'override_pose = true\n');
      const { store, tree, bone, settled, holdAll } = stage(scene);
      const second = settled({ B: -0.3 }, { A: 2 });
      expect(bone('C').origin.x).toBeCloseTo(2, 4);
      const first = player(store, tree, { B: 1 }, { A: 3 });
      first.play(true);
      second.play();
      holdAll(4, first, second);
      expect([angleOf(bone('B')), bone('C').origin.x]).toEqual([-0.3, 2].map((at) => expect.closeTo(at, 4)));
    });

    it('leaves a plain attachment to a later player that holds what drives the skeleton that signals', () => {
      const chain = relay('D/Seat', 'T1') + relay('T1', 'T2') + relay('T2', 'T3') + relay('T3', 'T4');
      const below = targets('T1', 'T2', 'T3', 'T4') + rig('D') + seat('D') + chain + drive('T4', 'B', 1);
      const { bone, shown, settled, store, tree, holdAll } = stage(
        retargeted('Rider', signalling('Rider', 0), below)
      );
      const signalled = () => {
        const value = shown('Root/A/Rider');
        if (!('drawn' in value)) throw new Error('expected a sampled skeleton at the rider');
        return value.drawn.globalPose(1);
      };
      const second = settled({ D: -0.3, B: 0 });
      expect(angleOf(signalled())).toBeCloseTo(-0.3, 4);
      const first = player(store, tree, { D: 1, B: 0 });
      first.play(true);
      second.play();
      holdAll(4, first, second);
      expect([bone('B', 1), signalled()].map(angleOf)).toEqual(
        [-0.3, -0.3].map((at) => expect.closeTo(at, 4))
      );
    });

    it('leaves the skeleton that a plain attachment only reads', () => {
      const { bone, turning, later, holdAll } = stage(retargeted('Rider', signalling('Rider', 0)));
      const first = turning({ B: 0, C: 0 }, { B: 1 });
      const second = later({ C: 0.3 });
      holdAll(16, first, second);
      expect(['B', 'C'].map((name) => angleOf(bone(name)))).toEqual(
        [1, 0.3].map((at) => expect.closeTo(at, 4))
      );
    });
  });
});
