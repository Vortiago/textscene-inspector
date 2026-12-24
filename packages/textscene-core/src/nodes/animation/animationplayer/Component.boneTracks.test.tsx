/**
 * A transform track on `Skeleton3D:<bone>` writes the pose of the bone, so the mesh bound to the
 * skeleton moves with the transport (`animation_mixer.cpp:791-803`, `:1878-1891`). The skin
 * matrices of a bound mesh are the observable.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import {
  mountWithPlayer,
  mountRuntimePlayers,
  objectAt,
  pause,
  pauseAt,
  play,
  sceneRoot,
  seek,
  select,
  stop,
} from '../../../r3f/testing/animationPlayback';
import { MovedTargets } from '../../../r3f/animation/clipPlayback/movedTargets';
import { enterFrame, nextWrite } from '../../../r3f/writeOrder';
import { relayLocalKey } from '../../3d/skeleton3d/poseSample';
import { ribbonBonesText, ribbonScene } from '../../3d/testing/skinnedRibbon.testkit';
import { instanceAs } from '../../3d/testing/reactThreeTestInstance';

const PLAYER = 'Root/AnimationPlayer';

/** The turn the issue measures against Godot: -60 degrees about Z, on bone b4. */
const BEND = 'Quaternion(0, 0, -0.5, 0.866025)';

/** One clip, "bend", whose `tracks` are written one after the other. */
function clip(...tracks: string[]): string {
  const body = tracks
    .map(
      (track, i) => `tracks/${i}/enabled = true
tracks/${i}/interp = 1
tracks/${i}/loop_wrap = true
${track}`
    )
    .join('');
  return `[sub_resource type="Animation" id="Bend"]
resource_name = "bend"
length = 1.0
${body}
[sub_resource type="AnimationLibrary" id="Lib"]
_data = {
"bend": SubResource("Bend")
}
`;
}

const rotationTrack = (path: string, ...keys: string[]) =>
  `tracks/0/type = "rotation_3d"
tracks/0/path = NodePath("${path}")
tracks/0/keys = PackedFloat32Array(${keys.join(', ')})
`;

/** The ribbon scene with a player of `animation`, and the Skeleton3D `bones`. */
function playedScene(animation: string, bones = ribbonBonesText()): string {
  return ribbonScene({
    bones,
    extra: animation,
    extraNodes: `[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
libraries/ = SubResource("Lib")
`,
  });
}

const BEND_AT_ONCE = clip(
  rotationTrack('Skeleton3D:b4', '0', '1', '0, 0, -0.5, 0.866025', '1', '1', '0, 0, -0.5, 0.866025')
);

type Mounted = Awaited<ReturnType<typeof mountWithPlayer>>['renderer'];

/** The bone matrices of the one skinned mesh `renderer` draws. */
function boneMatrices(renderer: Mounted): number[] {
  const skinned = instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh'));
  return Array.from(skinned.skeleton.boneMatrices!);
}

function expectMatrices(actual: number[], expected: number[]): void {
  expect(actual).toEqual(expected.map((value) => expect.closeTo(value, 5)));
}

async function mounted(tscn: string): Promise<Mounted> {
  return (await mountWithPlayer(tscn, PLAYER)).renderer;
}

/** The skin of the scene whose file pose is the pose the clip makes at time 0, which Godot draws. */
async function staticTwin(): Promise<number[]> {
  const twin = ribbonScene({ bones: ribbonBonesText(6, { 4: BEND }) });
  return boneMatrices(await mounted(twin));
}

/** The bend clip playing half a second in, and the skin of the same skeleton before it played. */
async function bentAfterHalfSecond(): Promise<{ renderer: Mounted; filePose: number[] }> {
  // The transport `play` drives is the one of the scene mounted last.
  const filePose = boneMatrices(await mounted(ribbonScene()));
  const renderer = await mounted(playedScene(BEND_AT_ONCE));
  await play();
  await renderer.advanceFrames(1, 0.5);
  return { renderer, filePose };
}

const warnings = vi.spyOn(logger, 'warn');
afterEach(() => warnings.mockClear());

describe('an AnimationPlayer track on Skeleton3D:<bone>', () => {
  it('leaves the file pose while the player does not play', async () => {
    const renderer = await mounted(playedScene(BEND_AT_ONCE));

    expectMatrices(boneMatrices(renderer), boneMatrices(await mounted(ribbonScene())));
  });

  it('gives the bound mesh the skin of the static twin, as Godot draws the clip at time 0', async () => {
    const renderer = await mounted(playedScene(BEND_AT_ONCE));

    await play();
    await renderer.advanceFrames(1, 0.5);

    expectMatrices(boneMatrices(renderer), await staticTwin());
    expect(boneMatrices(renderer)).not.toEqual(boneMatrices(await mounted(ribbonScene())));
  });

  it.each([false, true])(
    'carries a bone sample across a rider to the bound mesh (both rigs keyed=%s)',
    async (both) => {
      const position = (index: number, path: string, x: number) => `tracks/${index}/type = "position_3d"
tracks/${index}/path = NodePath("${path}:b0")
tracks/${index}/keys = PackedFloat32Array(0,1,${x},0,0,1,1,${x},0,0)
`;
      const tracks = [position(0, 'A', 3)];
      if (both) tracks.push(position(1, 'Skeleton3D', 9));
      const aNodes = `
[node name="A" type="Skeleton3D" parent="."]
bones/0/name = "b0"
[node name="SeatA" type="BoneAttachment3D" parent="A"]
bone_idx = 0
[node name="DriverB" type="BoneAttachment3D" parent="A/SeatA"]
bone_idx = 0
use_external_skeleton = true
external_skeleton = NodePath("../../../Skeleton3D")
override_pose = true
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)
`;
      const direct = clip(position(0, 'Skeleton3D', 11))
        .replaceAll('"Bend"', '"Direct"')
        .replaceAll('"Lib"', '"OtherLib"');
      const second = `[node name="OtherPlayer" type="AnimationPlayer" parent="."]
libraries/ = SubResource("OtherLib")
`;
      const early = `[node name="Early" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 0
`;
      const late = `[node name="Late" type="BoneAttachment3D" parent="."]
bone_idx = 0
use_external_skeleton = true
external_skeleton = NodePath("../Skeleton3D")
`;
      const renderer = await mounted(playedScene(clip(...tracks) + direct) + early + aNodes + late + second);
      const root = sceneRoot(renderer);
      expect(boneMatrices(renderer)[12]).toBe(1);
      await play();
      await renderer.advanceFrames(1, 0.01);
      await renderer.advanceFrames(1, 0.01);
      expect(boneMatrices(renderer)[12]).toBe(4);
      expect(objectAt(root, 'Early').position.x).toBe(both ? 9 : 4);
      expect(objectAt(root, 'Late').position.x).toBe(4);
      await pauseAt(0.25);
      await renderer.advanceFrames(1, 0.01);
      await renderer.advanceFrames(1, 0.01);
      expect(objectAt(root, 'Early').position.x).toBe(4);
      await select('Root/OtherPlayer');
      await play();
      await renderer.advanceFrames(1, 0.01);
      expect(objectAt(root, 'Early').position.x).toBe(11);
      expect(objectAt(root, 'Late').position.x).toBe(1);
      await stop();
      expect(boneMatrices(renderer)[12]).toBe(1);
    }
  );

  it('moves the skin in place, never building the skeleton again', async () => {
    const filePose = boneMatrices(await mounted(ribbonScene()));
    const renderer = await mounted(playedScene(BEND_AT_ONCE));
    const skeleton = instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh')).skeleton;

    await play();
    await renderer.advanceFrames(3, 0.1);

    expect(instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh')).skeleton).toBe(skeleton);
    expect(boneMatrices(renderer)).not.toEqual(filePose);
  });

  it('restores the file pose on stop', async () => {
    const { renderer, filePose } = await bentAfterHalfSecond();
    expect(boneMatrices(renderer)).not.toEqual(filePose);

    await stop();
    await renderer.advanceFrames(1, 0.1);

    expectMatrices(boneMatrices(renderer), filePose);
  });

  it('restores the file pose at the stop itself, before another frame runs', async () => {
    const { renderer, filePose } = await bentAfterHalfSecond();

    await stop();

    expectMatrices(boneMatrices(renderer), filePose);
  });

  it('restores the file pose when the selection leaves the player, as ADR-0012 stops it', async () => {
    const { renderer, filePose } = await bentAfterHalfSecond();
    expect(boneMatrices(renderer)).not.toEqual(filePose);

    await select('Root/Mesh');
    await renderer.advanceFrames(1, 0.1);

    expectMatrices(boneMatrices(renderer), filePose);
  });

  it('writes nothing for a bone the skeleton lacks, and warns once however long it plays', async () => {
    const ghost = clip(
      rotationTrack('Skeleton3D:ghost', '0', '1', BEND.slice(11, -1), '1', '1', BEND.slice(11, -1))
    );
    const renderer = await mounted(playedScene(ghost));

    await play();
    await renderer.advanceFrames(4, 0.1);

    expectMatrices(boneMatrices(renderer), boneMatrices(await mounted(ribbonScene())));
    expect(warnings.mock.calls.filter(([message]) => String(message).includes('ghost'))).toHaveLength(1);
  });
});

describe('an AnimationPlayer bone track reads the keys as Godot does', () => {
  it('slerps a rotation between two keys of one track', async () => {
    const half = clip(
      rotationTrack('Skeleton3D:b4', '0', '1', '0, 0, 0, 1', '1', '1', '0, 0, -0.5, 0.866025')
    );
    const renderer = await mounted(playedScene(half));

    await play();
    await renderer.advanceFrames(1, 0.5);

    // Halfway between no turn and -60 degrees: -30 degrees, or (0, 0, -0.258819, 0.965926).
    const halfway = ribbonBonesText(6, { 4: 'Quaternion(0, 0, -0.258819, 0.965926)' });
    expectMatrices(boneMatrices(renderer), boneMatrices(await mounted(ribbonScene({ bones: halfway }))));
  });
});

describe('an AnimationPlayer track with one subname on a node that is not a Skeleton3D', () => {
  it('turns the node, as Godot binds it as a transform track of the node (animation_mixer.cpp:795)', async () => {
    const onMesh = clip(
      rotationTrack('Mesh:b4', '0', '1', '0, 0, -0.5, 0.866025', '1', '1', '0, 0, -0.5, 0.866025')
    );
    const renderer = await mounted(playedScene(onMesh));
    const mesh = instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh'));
    const turnedBefore = mesh.getWorldQuaternion(new THREE.Quaternion()).z;

    await play();
    await renderer.advanceFrames(1, 0.5);

    expect(mesh.getWorldQuaternion(new THREE.Quaternion()).z).not.toBeCloseTo(turnedBefore, 2);
    expectMatrices(boneMatrices(renderer), boneMatrices(await mounted(ribbonScene())));
  });
});

const TURN_TRACK = rotationTrack(
  'Skeleton3D:b0',
  ...['0', '1', '0, 0, 0, 1', '1', '1', '0, 0, 0.841471, 0.540302']
);
const TURN = clip(TURN_TRACK);
const LIMIT = `[node name="Limit" type="LimitAngularVelocityModifier3D" parent="Skeleton3D"]
max_angular_velocity = 1.0
chain_count = 1
chains/0/root_bone = 0
chains/0/end_bone = 0
`;

it.each([false, true])(
  'limits the skin and seat together with an override driver present=%s',
  async (driven) => {
    const driver = driven
      ? `[node name="Driver" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 5
override_pose = true
`
      : '';
    const renderer = await mounted(
      playedScene(TURN) +
        `speed_scale = 2.0
${LIMIT}[node name="Seat" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 0
${driver}`
    );
    const seat = objectAt(sceneRoot(renderer), 'Seat');
    const advance = (delta: number) =>
      ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, delta));
    const check = (angle: number) => {
      const matrices = boneMatrices(renderer);
      expect(Math.atan2(matrices[1]!, matrices[0]!)).toBeCloseTo(angle, 4);
      expect(seat.rotation.z).toBeCloseTo(angle, 4);
    };
    await play();
    await advance(0.05);
    check(0.2);
    await advance(0.1);
    check(0.3);
    // A non-looping mixer holds the final key while the modifier keeps turning.
    await advance(0.35);
    check(0.65);
    await advance(0.1);
    check(0.75);
    await pause();
    await advance(0.1);
    check(0.75);
    await seek(1);
    await advance(0.1);
    check(2);
    await pauseAt(0.4);
    await advance(0.1);
    check(0.8);
    await play();
    await advance(0.05);
    check(0.85);
    await seek(0.1);
    await advance(0.05);
    check(0.4);
    await advance(0.1);
    check(0.5);
    await seek(0.4);
    await advance(0);
    check(0.8);
    await stop();
    check(0);
  }
);

/** A Target that a relay on the first bone moves. */
const RELAY = `[node name="Target" type="Node3D" parent="."]
[node name="Seat" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="Skeleton3D/Seat"]
remote_path = NodePath("../../../Target")
[node name="Driver" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 5
override_pose = true
`;

/** A player of TURN over a limited bone, which an edit of `active` or of the nodes after it can change. */
async function limitedPlayer(attachments = '') {
  const sourceOf = (isActive: boolean, more = '') =>
    `${playedScene(TURN)}active = ${isActive}\n${LIMIT}${attachments}${more}`;
  const { renderer, update } = await mountWithPlayer(sourceOf(true), PLAYER);
  const angleAfterFrame = async () => {
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
    const matrices = boneMatrices(renderer);
    return Math.atan2(matrices[1]!, matrices[0]!);
  };
  return { sourceOf, update, angleAfterFrame };
}

it.each([
  ['alone', ''],
  [
    'beside a bone attachment',
    `[node name="Driver" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 5
override_pose = true
`,
  ],
])('goes on with the turn of a held bone %s after an edit', async (_what, attachments) => {
  const { sourceOf, update, angleAfterFrame } = await limitedPlayer(attachments);
  await play();
  for (let count = 0; count < 4; count++) await angleAfterFrame();
  await update(sourceOf(false));
  const before = await angleAfterFrame();
  await update(sourceOf(false, '[node name="More" type="Node3D" parent="."]\n'));
  expect(await angleAfterFrame()).toBeCloseTo(before + 0.1, 4);
  expect(await angleAfterFrame()).toBeCloseTo(before + 0.2, 4);
});

/** A player that moves a relay target in three frames, and an edit that puts another player in its place. */
async function replacedRelayPlayer() {
  const { renderer, update, bonePoses } = await mountWithPlayer(playedScene(TURN) + RELAY, PLAYER);
  const frame = () => ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
  await play();
  for (let count = 0; count < 3; count++) await frame();
  const slide = clip(`tracks/0/type = "position_3d"
tracks/0/path = NodePath("Target")
tracks/0/keys = PackedFloat32Array(0, 1, 4, 0, 0)
`);
  return {
    frame,
    relayedAt: () => bonePoses.writtenAt(relayLocalKey('Root/Target')),
    target: () => objectAt(sceneRoot(renderer), 'Target'),
    replace: () => update((playedScene(slide) + RELAY).replace('"AnimationPlayer" type', '"Second" type')),
  };
}

it('ends the relays of a player at the edit that puts another one in its place', async () => {
  const { relayedAt, replace } = await replacedRelayPlayer();
  expect(relayedAt()).toBeGreaterThan(0);
  await replace();
  expect(relayedAt()).toBe(0);
});

it('shows the pause of a player that an edit put in the place of one with a relay', async () => {
  const { frame, target, replace } = await replacedRelayPlayer();
  await replace();
  await select('Root/Second');
  await play();
  await frame();
  await pause();
  await frame();
  expect(target().position.x).toBe(4);
});

it('draws a limited bone at a seek that waited for an inactive player', async () => {
  const { sourceOf, update, angleAfterFrame } = await limitedPlayer();
  await pauseAt(0.2);
  expect(await angleAfterFrame()).toBeCloseTo(0.4);
  await update(sourceOf(false));
  await seek(0.6);
  expect(await angleAfterFrame()).toBeCloseTo(0.4);
  await update(sourceOf(true));
  expect(await angleAfterFrame()).toBeCloseTo(1.2);
});

describe('a limited skeleton in a running game', () => {
  const near = (angle: number) => expect.closeTo(angle, 4);

  /** The library of the first player, and an "OtherLib" whose clip "other" turns the bone of `path`. */
  const withOther = (path: string, first = TURN) =>
    first +
    clip(rotationTrack(path, '0', '1', '0, 0, 0.247404, 0.968912'))
      .replaceAll('Bend', 'Other')
      .replaceAll('bend', 'other')
      .replaceAll('Lib"', 'OtherLib"');
  const SECOND = `[node name="Second" type="AnimationPlayer" parent="."]
libraries/ = SubResource("OtherLib")
`;
  const OTHER = `[node name="Other" type="Skeleton3D" parent="."]
bones/0/name = "o0"
bones/1/name = "o1"
[node name="OtherSeat" type="BoneAttachment3D" parent="Other"]
bone_idx = 0
[node name="OtherRelay" type="RemoteTransform3D" parent="Other/OtherSeat"]
remote_path = NodePath("../../../Target")
`;

  /** The angles of the limited bone and of the target, after the second player played over the first. */
  async function anglesUnderSecond(animation: string, extraNodes: string) {
    const { frame, call, renderer } = await game(false, extraNodes + OTHER + SECOND, animation);
    const target = objectAt(sceneRoot(renderer), 'Target');
    await call('AnimationPlayer', 'play', 'bend');
    for (let count = 0; count < 3; count++) await frame();
    await call('AnimationPlayer', 'pause');
    await call('Second', 'play', 'other');
    await frame();
    await call('Second', 'pause');
    const angles: { bone: number; target: number }[] = [];
    for (let count = 0; count < 6; count++) {
      const bone = await frame();
      angles.push({ bone, target: target.rotation.z });
    }
    return angles;
  }

  async function game(manual = false, extraNodes = '', animation = TURN) {
    const source =
      playedScene(animation) + (manual ? 'callback_mode_process = 2\n' : '') + LIMIT + extraNodes;
    const { renderer, call } = await mountRuntimePlayers(source);
    const frame = async () => {
      await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
      const matrices = boneMatrices(renderer);
      return Math.atan2(matrices[1]!, matrices[0]!);
    };
    return { frame, call, renderer };
  }

  it('limits a backwards turn by the positive process delta', async () => {
    const { frame, call } = await game();
    await call('AnimationPlayer', 'play_backwards', 'bend');
    expect(await frame()).toBeCloseTo(1.8, 4);
    expect(await frame()).toBeCloseTo(1.7, 4);
  });

  it('keeps custom speed out of the process delta', async () => {
    const { frame, call } = await game();
    await call('AnimationPlayer', 'play', 'bend', -1, 2);
    expect(await frame()).toBeCloseTo(0.4, 4);
    expect(await frame()).toBeCloseTo(0.5, 4);
  });

  it('turns the bone on while the player is paused', async () => {
    const { frame, call } = await game();
    await call('AnimationPlayer', 'play', 'bend');
    expect([await frame(), await frame(), await frame()]).toEqual([0.2, 0.3, 0.4].map(near));
    await call('AnimationPlayer', 'pause');
    expect([await frame(), await frame(), await frame()]).toEqual([0.5, 0.6, 0.6].map(near));
  });

  it('moves the target of a relay on, over a sample that another player made since', async () => {
    const { frame, call, renderer } = await game(false, RELAY);
    const target = objectAt(sceneRoot(renderer), 'Target');
    await call('AnimationPlayer', 'play', 'bend');
    for (let count = 0; count < 3; count++) await frame();
    await call('AnimationPlayer', 'pause');
    const other: MovedTargets = new MovedTargets([target], () => {
      if (other.shows(target)) target.position.y = 9;
    });
    enterFrame(enterFrame(0));
    other.noteSample(nextWrite());
    target.position.y = 9;
    const turnBefore = target.rotation.z;
    await frame();
    expect(target.rotation.z).toBeGreaterThan(turnBefore);
    expect(target.position.y).not.toBe(9);
  });

  it('leaves the target of a relay at the bone that shows, where a later player holds the skeleton', async () => {
    const second = `[node name="Second" type="AnimationPlayer" parent="."]
libraries/ = SubResource("Lib")
`;
    const { frame, call, renderer } = await game(false, RELAY + second);
    const target = objectAt(sceneRoot(renderer), 'Target');
    await call('AnimationPlayer', 'play', 'bend');
    for (let count = 0; count < 3; count++) await frame();
    await call('AnimationPlayer', 'pause');
    await call('Second', 'play_backwards', 'bend');
    await frame();
    await call('Second', 'pause');
    for (let count = 0; count < 3; count++) {
      const boneAngle = await frame();
      expect(target.rotation.z).toBeCloseTo(boneAngle, 4);
    }
  });

  it('moves a target on by the relay of the skeleton that turns, where a later player holds another', async () => {
    const still = rotationTrack('Other:o0', '0', '1', '0, 0, 0, 1').replaceAll('tracks/0', 'tracks/1');
    const both = clip(TURN_TRACK, still);
    const angles = await anglesUnderSecond(withOther('Other:o0', both), RELAY);
    expect(angles.at(-1)!.target).toBeCloseTo(angles.at(-1)!.bone, 4);
  });

  it('moves a driven skeleton on, over a later player that holds it', async () => {
    const drive = `[node name="Drive" type="BoneAttachment3D" parent="Skeleton3D/Seat"]
bone_idx = 0
override_pose = true
use_external_skeleton = true
external_skeleton = NodePath("../../../Other")
`;
    const seat = RELAY.replace(/\[node name="Relay"[^[]*/, drive);
    const angles = await anglesUnderSecond(withOther('Other:o1'), seat);
    expect(angles.at(-1)!.target).toBeCloseTo(angles.at(-1)!.bone, 4);
  });

  it('leaves a skeleton with no attachment to a later player, though its own clip keys a bone that it lacks', async () => {
    const ghost = rotationTrack('Skeleton3D:ghost', '0', '1', '0, 0, 0, 1').replaceAll(
      'tracks/0',
      'tracks/1'
    );
    const target = '[node name="Target" type="Node3D" parent="."]\n';
    const angles = await anglesUnderSecond(withOther('Skeleton3D:b0', clip(TURN_TRACK, ghost)), target);
    expect(angles.at(-1)!.bone).toBeCloseTo(0.5, 4);
  });

  it('limits manual advances and keeps turning between calls', async () => {
    const { frame, call } = await game(true);
    await call('AnimationPlayer', 'play', 'bend');
    expect(await frame()).toBeCloseTo(0, 4);
    await call('AnimationPlayer', 'advance', 0.5);
    expect(await frame()).toBeCloseTo(0.1, 4);
    expect(await frame()).toBeCloseTo(0.2, 4);
    await call('AnimationPlayer', 'advance', 0.25);
    expect(await frame()).toBeCloseTo(0.3, 4);
  });
});
