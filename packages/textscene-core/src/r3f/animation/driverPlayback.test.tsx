import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AnimationLoopMode } from '../../godot/scene/animation';
import { seedGlbInstance } from '../../resources/testing/seedGlbInstance';
import {
  mountWithPlayer,
  objectAt,
  overrideLoop,
  play,
  sceneRoot,
  seek,
  select,
  selectClip,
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

const GLB_PATH = 'res://model.glb';
const STEP_SECONDS = 0.1;

interface ClipSettings {
  loopMode?: number;
  /** The speed of the clip: `speed_scale` of the player, and a TimeScale node of the tree. */
  speed?: number;
}

/** Each driver plays "slide", which moves its Mover from x=0 to x=10 over one second. */
function sceneSource({ loopMode = AnimationLoopMode.LINEAR, speed = 1 }: ClipSettings, extra = ''): string {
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
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}
speed_scale = ${speed}
[node name="Tree" type="AnimationTree" parent="."]
tree_root = SubResource("Blend")
anim_player = NodePath("../Player")
active = true
parameters/scale/scale = ${speed}
${extra}`;
}

function modelGlb({ loopMode = AnimationLoopMode.LINEAR }: ClipSettings): THREE.Object3D {
  const root = new THREE.Group();
  root.name = 'Scene';
  const mover = new THREE.Object3D();
  mover.name = 'Mover';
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

describe('a play, against Godot 4.6.3', () => {
  it.each(['AnimationTree'] as const)('turns a ping-pong clip once in a long step: %s', async (driver) => {
    const { frames } = await mountDriver(driver, { loopMode: AnimationLoopMode.PINGPONG });
    await play();
    expect(await frames(1)).toEqual(near([1]));
    expect(await frames(1, 2.3)).toEqual(near([4]));
    expect(await frames(1)).toEqual(near([3]));
  });

  it('lands on a seek while it plays: AnimationTree', async () => {
    const { frames } = await mountDriver('AnimationTree');
    await play();
    await frames(2);
    await seek(0.7);
    expect(await frames(2)).toEqual(near([7, 8]));
  });
});

describe('a play of the Animation tab', () => {
  it.each(['AnimationTree'] as const)(
    'starts at 0 after a deselect and a select in one frame: %s',
    async (driver) => {
      const { frames } = await mountDriver(driver);
      await play();
      await frames(3);
      await select(null);
      await select(DRIVERS[driver]);
      await play();
      expect(await frames(1)).toEqual(near([1]));
    }
  );

  it.each(['AnimationTree'] as const)('goes on back after Loop and Auto: %s', async (driver) => {
    const { frames } = await mountDriver(driver, { loopMode: AnimationLoopMode.PINGPONG, speed: -1 });
    await play();
    expect(await frames(3)).toEqual(near([1, 2, 3]));
    await overrideLoop('loop');
    expect(await frames(1)).toEqual(near([2]));
    await overrideLoop('auto');
    expect(await frames(1)).toEqual(near([1]));
  });
});
