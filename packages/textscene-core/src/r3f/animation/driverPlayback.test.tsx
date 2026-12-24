import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AnimationLoopMode } from '../../godot/scene/animation';
import { seedGlbInstance } from '../../resources/testing/seedGlbInstance';
import {
  mountWithPlayer,
  objectAt,
  overrideLoop,
  pause,
  pauseAt,
  play,
  sceneRoot,
  seek,
  select,
  selectClip,
  stop,
  tabTime,
} from '../testing/animationPlayback';
import { settleLoads } from '../testing/settleLoads';
import { setClipLoopMode } from './clipLoopMode';

const DRIVERS = {
  AnimationPlayer: 'Root/Player',
  GLB: 'Root/Model/AnimationPlayer',
  AnimationTree: 'Root/Tree',
} as const;
type Driver = keyof typeof DRIVERS;
const EVERY_DRIVER = Object.keys(DRIVERS) as Driver[];

const { NONE, LINEAR, PINGPONG } = AnimationLoopMode;
const GLB_PATH = 'res://model.glb';
const STEP_SECONDS = 0.1;
const AUTHORED_X = -7;

interface ClipSettings {
  loopMode?: number;
  /** The speed of the clip: `speed_scale` of the player, and a TimeScale node of the tree. */
  speed?: number;
  /** The driver whose `active` is false. */
  inactive?: Driver;
}

/** Each driver plays "slide", which moves its Mover from x=0 to x=10 over one second. */
function sceneSource({ loopMode = LINEAR, speed = 1, inactive }: ClipSettings, extra = ''): string {
  return `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[sub_resource type="Animation" id="Slide"]
length = 1.0
loop_mode = ${loopMode}
tracks/0/type = "value"
tracks/0/path = NodePath("Holder/Mover:position")
tracks/0/interp = 1
tracks/0/keys = {
"times": PackedFloat32Array(0, 1),
"transitions": PackedFloat32Array(1, 1),
"update": 0,
"values": [Vector3(0, 0, 0), Vector3(10, 0, 0)]
}
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"slide": SubResource("Slide")}
[sub_resource type="AnimationNodeAnimation" id="Clip"]
animation = &"slide"
[sub_resource type="AnimationNodeTimeScale" id="Scale"]
[sub_resource type="AnimationNodeBlendTree" id="Blend"]
nodes/clip/node = SubResource("Clip")
nodes/scale/node = SubResource("Scale")
node_connections = [&"output", 0, &"scale", &"scale", 0, &"clip"]
[node name="Root" type="Node3D"]
[node name="Holder" type="Node3D" parent="."]
[node name="Mover" type="Node3D" parent="Holder"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${AUTHORED_X}, 0, 0)
[node name="Model" parent="." instance=ExtResource("1")]
[node name="AnimationPlayer" parent="Model"]
active = ${inactive !== 'GLB'}
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}
active = ${inactive !== 'AnimationPlayer'}
speed_scale = ${speed}
[node name="Tree" type="AnimationTree" parent="."]
tree_root = SubResource("Blend")
anim_player = NodePath("../Player")
active = ${inactive !== 'AnimationTree'}
parameters/scale/scale = ${speed}
${extra}`;
}

function modelGlb({ loopMode = LINEAR }: ClipSettings): THREE.Object3D {
  const root = new THREE.Group();
  root.name = 'Scene';
  const mover = new THREE.Object3D();
  mover.name = 'Mover';
  mover.position.x = AUTHORED_X;
  root.add(mover);
  const slide = new THREE.AnimationClip('slide', 1, [
    new THREE.VectorKeyframeTrack('Mover.position', [0, 1], [0, 0, 0, 10, 0, 0]),
  ]);
  setClipLoopMode(slide, loopMode);
  root.animations = [slide];
  return root;
}

async function mountDriver(driver: Driver, settings: ClipSettings = {}) {
  const { renderer, fake, update } = await mountWithPlayer(sceneSource(settings), DRIVERS[driver], {
    withTree: true,
    seed: (loader) => seedGlbInstance(loader, GLB_PATH, modelGlb(settings)),
  });
  await settleLoads();
  await selectClip('slide');
  const x = () => objectAt(sceneRoot(renderer), driver === 'GLB' ? 'Model' : 'Holder', 'Mover').position.x;
  return {
    x,
    /** The x after each of `count` frames. */
    async frames(count: number, seconds = STEP_SECONDS): Promise<number[]> {
      const xs: number[] = [];
      for (let frame = 0; frame < count; frame++) {
        await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, seconds));
        xs.push(x());
      }
      return xs;
    },
    async edit(extra: string) {
      await update(sceneSource(settings, extra));
      await settleLoads();
    },
    async setActive(isActive: boolean) {
      await update(sceneSource({ ...settings, inactive: isActive ? undefined : driver }));
      await settleLoads();
    },
    async reloadGlb() {
      await ReactThreeTestRenderer.act(async () => fake.glbMeshes._resolve(GLB_PATH, modelGlb(settings)));
      await settleLoads();
    },
  };
}

const near = (xs: readonly number[]) => xs.map((x) => expect.closeTo(x, 4) as number);

// Each report reaches the transport, as at a frame rate below its throttle.
beforeEach(() => {
  let now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('new content while a clip plays', () => {
  it.each(EVERY_DRIVER)('goes on playing over a text edit: %s', async (driver) => {
    const { frames, edit } = await mountDriver(driver);
    await play();
    expect(await frames(3)).toEqual(near([1, 2, 3]));
    await edit('[node name="Other" type="Node3D" parent="."]');
    expect(await frames(1)).toEqual(near([4]));
  });

  it('goes on playing over a reload of its file: GLB', async () => {
    const { frames, reloadGlb } = await mountDriver('GLB');
    await play();
    expect(await frames(3)).toEqual(near([1, 2, 3]));
    await reloadGlb();
    expect(await frames(1)).toEqual(near([4]));
  });
});

describe('a clip that plays, against Godot 4.6.3', () => {
  it.each(EVERY_DRIVER)('turns a ping-pong clip once in a long step: %s', async (driver) => {
    const { frames } = await mountDriver(driver, { loopMode: PINGPONG });
    await play();
    expect(await frames(1)).toEqual(near([1]));
    expect(await frames(1, 2.3)).toEqual(near([4]));
    expect(await frames(1)).toEqual(near([3]));
  });

  it.each([
    ['AnimationPlayer', [8, 9]],
    ['GLB', [8, 9]],
    ['AnimationTree', [7, 8]],
  ] as const)('takes a seek: %s', async (driver, xs) => {
    const { frames } = await mountDriver(driver);
    await play();
    await frames(2);
    await seek(0.7);
    expect(await frames(2)).toEqual(near(xs));
  });

  it.each([
    ['AnimationPlayer', [4, 3]],
    ['GLB', [4, 3]],
    ['AnimationTree', [5, 4]],
  ] as const)('keeps the pass of a ping-pong clip on a seek: %s', async (driver, xs) => {
    const { frames } = await mountDriver(driver, { loopMode: PINGPONG });
    await play();
    await frames(7, 0.2);
    await seek(0.5);
    expect(await frames(2)).toEqual(near(xs));
  });
});

describe('calls that share a frame', () => {
  it.each([
    ['AnimationPlayer', 9],
    ['GLB', 9],
    ['AnimationTree', 7],
  ] as const)('plays on after a pause on the return pass: %s', async (driver, x) => {
    const { frames } = await mountDriver(driver, { loopMode: PINGPONG });
    await play();
    expect(await frames(3, 0.4)).toEqual(near([4, 8, 8]));
    await pause();
    await play();
    expect(await frames(1)).toEqual(near([x]));
  });

  it.each([
    ['AnimationPlayer', 4],
    ['GLB', 4],
    ['AnimationTree', 2],
  ] as const)('plays on from a seek and a pause on the return pass: %s', async (driver, x) => {
    const { frames } = await mountDriver(driver, { loopMode: PINGPONG });
    await play();
    await frames(7, 0.2);
    await seek(0.3);
    await pause();
    await play();
    expect(await frames(1)).toEqual(near([x]));
  });

  it.each(EVERY_DRIVER)('plays from a seek after a stop: %s', async (driver) => {
    const { frames } = await mountDriver(driver);
    await play();
    await frames(3);
    await stop();
    await seek(0.5);
    await play();
    expect(await frames(1)).toEqual(near([6]));
  });

  it.each(EVERY_DRIVER)('keeps the authored pose on a stop and a pause: %s', async (driver) => {
    const { frames } = await mountDriver(driver);
    await play();
    await frames(3);
    await stop();
    await pause();
    expect(await frames(2)).toEqual([AUTHORED_X, AUTHORED_X]);
  });

  it.each([
    ['AnimationPlayer', 'edit'],
    ['GLB', 'reloadGlb'],
  ] as const)('forgets the clip time on a stop and new content: %s', async (driver, change) => {
    const mounted = await mountDriver(driver);
    await play();
    await mounted.frames(3);
    await stop();
    await mounted[change]('[node name="Other" type="Node3D" parent="."]');
    await play();
    expect(await mounted.frames(1)).toEqual(near([1]));
  });
});

// animation_player.cpp:528-530
describe('a play at the end of a clip', () => {
  it.each(['AnimationPlayer', 'GLB'] as const)('starts a clip that ran out again: %s', async (driver) => {
    const { frames } = await mountDriver(driver, { loopMode: NONE });
    await play();
    expect(await frames(3, 0.6)).toEqual(near([6, 10, 10]));
    await pause();
    await frames(1);
    await play();
    expect(await frames(1)).toEqual(near([1]));
  });

  it.each([
    ['AnimationPlayer', NONE, 1, [1, 2]],
    ['AnimationPlayer', PINGPONG, 1, [1, 2]],
    ['AnimationPlayer', NONE, -1, [0, 0]],
    ['AnimationPlayer', PINGPONG, -1, [1, 2]],
    ['GLB', NONE, 1, [1, 2]],
    ['GLB', PINGPONG, 1, [1, 2]],
  ] as const)('starts it again: %s, loop mode %i, speed %i', async (driver, loopMode, speed, xs) => {
    const { frames } = await mountDriver(driver, { loopMode, speed });
    await pauseAt(1);
    expect(await frames(1)).toEqual(near([10]));
    await play();
    expect(await frames(2)).toEqual(near(xs));
  });
});

describe('a play of the Animation tab', () => {
  it.each(EVERY_DRIVER)('starts at 0 after a deselect: %s', async (driver) => {
    const { frames } = await mountDriver(driver);
    await play();
    await frames(3);
    await select(null);
    expect(await frames(1)).toEqual([AUTHORED_X]);
    await select(DRIVERS[driver]);
    await play();
    expect(await frames(1)).toEqual(near([1]));
  });

  it.each(EVERY_DRIVER)('starts at 0 after a deselect and a select in one frame: %s', async (driver) => {
    const { frames } = await mountDriver(driver);
    await play();
    await frames(3);
    await select(null);
    await select(DRIVERS[driver]);
    await play();
    expect(await frames(1)).toEqual(near([1]));
  });

  it.each(EVERY_DRIVER)('starts at 0 after a stop in the same frame: %s', async (driver) => {
    const { frames } = await mountDriver(driver);
    await play();
    await frames(3);
    await stop();
    await play();
    expect(await frames(2)).toEqual(near([1, 2]));
  });

  it.each(EVERY_DRIVER)('keeps the authored pose on a pause after a stop: %s', async (driver) => {
    const { frames } = await mountDriver(driver);
    await play();
    await frames(3);
    await stop();
    await frames(1);
    await pause();
    expect(await frames(2)).toEqual([AUTHORED_X, AUTHORED_X]);
  });

  it.each(['AnimationPlayer', 'AnimationTree'] as const)(
    'goes on back after Loop and Auto: %s',
    async (driver) => {
      const { frames } = await mountDriver(driver, { loopMode: PINGPONG, speed: -1 });
      await play();
      expect(await frames(3)).toEqual(near([1, 2, 3]));
      await overrideLoop('loop');
      expect(await frames(1)).toEqual(near([2]));
      await overrideLoop('auto');
      expect(await frames(1)).toEqual(near([1]));
    }
  );
});

describe('an inactive time', () => {
  it.each(EVERY_DRIVER)('holds the pose: %s', async (driver) => {
    const { frames, setActive } = await mountDriver(driver);
    await play();
    expect(await frames(3)).toEqual(near([1, 2, 3]));
    await setActive(false);
    expect(await frames(2)).toEqual(near([3, 3]));
  });

  // animation_mixer.cpp:465-477, animation_tree.cpp:692-695
  it.each([
    ['AnimationPlayer', [4, 5]],
    ['GLB', [4, 5]],
    ['AnimationTree', [1, 2]],
  ] as const)('ends, and %s draws %j', async (driver, expected) => {
    const { frames, setActive } = await mountDriver(driver);
    await play();
    await frames(3);
    await setActive(false);
    await frames(2);
    await setActive(true);
    expect(await frames(2)).toEqual(near(expected));
  });

  it.each([
    ['AnimationPlayer', [4, 5]],
    ['GLB', [4, 5]],
    ['AnimationTree', [1, 2]],
  ] as const)('ends while paused, and %s draws %j at the next play', async (driver, expected) => {
    const { frames, setActive } = await mountDriver(driver);
    await play();
    await frames(3);
    await setActive(false);
    await pause();
    expect(await frames(1)).toEqual(near([3]));
    await setActive(true);
    expect(await frames(1)).toEqual(near([3]));
    await play();
    expect(await frames(2)).toEqual(near(expected));
  });

  it.each(EVERY_DRIVER)('forgets its playhead at a stop and a play in one frame: %s', async (driver) => {
    const { frames, setActive } = await mountDriver(driver);
    await play();
    await frames(3);
    await setActive(false);
    await stop();
    await play();
    expect(await frames(1)).toEqual([AUTHORED_X]);
    await setActive(true);
    expect(await frames(2)).toEqual(near([1, 2]));
  });

  it.each(EVERY_DRIVER)('shows the time of the pose in the tab: %s', async (driver) => {
    const { frames, setActive } = await mountDriver(driver);
    await play();
    vi.mocked(Date.now).mockReturnValue(Date.now());
    await frames(3);
    expect(tabTime()).toBeCloseTo(0.1);
    await setActive(false);
    await frames(1);
    expect(tabTime()).toBeCloseTo(0.3);
  });

  it.each(EVERY_DRIVER)('keeps a paused seek until it ends: %s', async (driver) => {
    const { frames, setActive } = await mountDriver(driver);
    await pauseAt(0.2);
    expect(await frames(1)).toEqual(near([2]));
    await setActive(false);
    await seek(0.6);
    expect(await frames(1)).toEqual(near([2]));
    await setActive(true);
    expect(await frames(1)).toEqual(near([6]));
  });
});
