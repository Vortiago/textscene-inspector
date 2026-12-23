/**
 * A track into an instanced GLB binds the node at the path Godot's glTF importer gives it: a
 * skinned mesh below the Skeleton3D, and a node on a bone below the BoneAttachment3D of that bone.
 * A path that names no node of the imported scene binds nothing.
 */

import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as logger from '@textscene/utils/logger';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { synthesiseGLBScene } from '../../../resources/glbRoot';
import * as THREE from 'three';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { worldVertex } from '../../../r3f/internal/glb-scene-root/glbGraph.testkit';
import { skeletonGlb } from '../../../r3f/internal/glb-scene-root/rigScene.testkit';
import {
  mountWithPlayer,
  sceneRoot,
  pause,
  stop,
  select,
  play,
  seek,
  moveAnimation,
  objectAt,
  playHalfway,
  PLAYER_BODY,
} from '../../../r3f/testing/animationPlayback';

const GLB_PATH = 'res://rig.glb';
const HALFWAY_X = 5;

/** `trackPath` is a path below the instancing node Rig. */
async function playRigTrack(trackPath: string, options = NO_SIDECAR) {
  const glb = await createGLBMesh(RIG_GLB, options);
  return playHalfway(
    `[gd_scene format=3]

[ext_resource type="PackedScene" path="${GLB_PATH}" id="rig"]

${moveAnimation(`Rig/${trackPath}`)}
[node name="Root" type="Node3D"]

[node name="Rig" parent="." instance=ExtResource("rig")]

[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
${PLAYER_BODY}
`,
    'Root/AnimationPlayer',
    async (fake) => {
      // The scene loads before the glTF it names, in a commit of its own, as a file does.
      await ReactThreeTestRenderer.act(async () =>
        fake.scenes._resolve(GLB_PATH, synthesiseGLBScene(GLB_PATH))
      );
      await ReactThreeTestRenderer.act(async () => fake.glbMeshes._resolve(GLB_PATH, glb));
    }
  );
}

describe('an AnimationPlayer track into an instanced GLB', () => {
  it('drives a node of the glTF by its path', async () => {
    const root = await playRigTrack('Armature');
    expect(objectAt(root, 'Armature').position.x).toBeCloseTo(HALFWAY_X, 1);
  });

  it('drives a skinned mesh through the Skeleton3D', async () => {
    const root = await playRigTrack('Armature/Skeleton3D/Body');
    expect(objectAt(root, 'Body').position.x).toBeCloseTo(HALFWAY_X, 1);
    expect(objectAt(root, 'Armature').position.x).toBe(0);
  });

  it('drives a node on a bone through the BoneAttachment3D of the bone', async () => {
    const root = await playRigTrack('Armature/Skeleton3D/Hip/Sword');
    expect(objectAt(root, 'Sword').position.x).toBeCloseTo(HALFWAY_X, 1);
  });

  it('drives a node on a bone through the BoneAttachment3D Godot 4.4 names after the node', async () => {
    const godot44 = { ...NO_SIDECAR, importOptions: { ...NO_SIDECAR.importOptions, namingVersion: 1 } };
    const root = await playRigTrack('Armature/Skeleton3D/Sword/Sword', godot44);
    expect(objectAt(root, 'Sword').position.x).toBeCloseTo(HALFWAY_X, 1);
  });

  it('binds nothing at the place the glTF holds a skinned mesh, and warns', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const root = await playRigTrack('Armature/Body');
    expect(objectAt(root, 'Body').position.x).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Root/Rig/Armature/Body'));
    warn.mockRestore();
  });

  it('binds nothing at a path that leaves out the BoneAttachment3D level', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const root = await playRigTrack('Armature/Hip/Sword');
    expect(objectAt(root, 'Sword').position.x).toBe(0);
    warn.mockRestore();
  });
});

describe('a track into a GLB with a baked root scale of 2', () => {
  /** `Body` at x 1.5 holds `Child` at y 1, so Godot has them at (3, 0, 0) and (0, 2, 0). */
  async function playAt(tracks: string, seconds = 0.5) {
    const glb = await createGLBMesh(
      nodesGlb([
        { name: 'Body', mesh: 0, translation: [1.5, 0, 0], children: [1] },
        { name: 'Child', mesh: 0, translation: [0, 1, 0] },
      ]),
      NO_SIDECAR
    );
    applyRootScale(glb, { scale: 2, bake: true });
    const { renderer } = await mountWithPlayer(rigScene(tracks), 'Root/AnimationPlayer', {
      seed(fake) {
        fake.scenes.seed(GLB_PATH, synthesiseGLBScene(GLB_PATH));
        fake.glbMeshes.seed(GLB_PATH, glb);
      },
    });
    await play();
    await renderer.advanceFrames(1, seconds);
    const root = sceneRoot(renderer);
    root.updateMatrixWorld(true);
    return (name: string) => objectAt(root, name).matrixWorld.elements;
  }
  const keyed = (path: string, type: string, to: string) => `tracks/0/type = "${type}"
tracks/0/path = NodePath("Rig/${path}")
tracks/0/interp = 1
tracks/0/keys = PackedFloat32Array(0, 1, ${to}, 1, 1, ${to})`;

  it.each([
    ['Body', 'Child', 5, 2],
    ['Body/Child', 'Child', 8, 0],
  ])('moves %s by the units the scene wrote', async (path, name, x, y) => {
    const world = await playAt(keyed(path, 'position_3d', '5, 0, 0'));
    expect(Array.from(world(name).slice(12, 15))).toEqual([x, y, 0]);
  });

  it.each([
    ['Body', 'Body', 6],
    ['Body/Child', 'Child', 6],
  ])('scales the baked mesh of %s', async (path, name, size) => {
    const world = await playAt(keyed(path, 'scale_3d', '3, 3, 3'));
    expect(world(name)[0]).toBeCloseTo(size);
  });
});

function rigScene(tracks: string, edits = '', extraResources = '') {
  return `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="rig"]
${extraResources}
[sub_resource type="Animation" id="Turn"]
resource_name = "turn"
length = 1.0
${tracks}
[sub_resource type="AnimationLibrary" id="Lib"]
_data = {"turn": SubResource("Turn")}
[node name="Root" type="Node3D"]
[node name="Rig" parent="." instance=ExtResource("rig")]
${edits}
[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
${PLAYER_BODY}`;
}

async function mountRig(glb: THREE.Object3D, tracks: string, edits = '') {
  const { renderer, fake } = await mountWithPlayer(rigScene(tracks, edits), 'Root/AnimationPlayer', {
    seed(fake) {
      fake.scenes.seed(GLB_PATH, synthesiseGLBScene(GLB_PATH));
      fake.glbMeshes.seed(GLB_PATH, glb);
    },
  });
  const root = sceneRoot(renderer);
  const hip = objectAt(root, 'Hip');
  await play();
  return { renderer, root, hip, fake };
}

function turn(path: string) {
  return `tracks/0/type = "rotation_3d"
tracks/0/path = NodePath("Rig/${path}")
tracks/0/interp = 1
tracks/0/keys = PackedFloat32Array(0,1,0,0,0,1, 0.5,1,0,0,0.70710678,0.70710678)`;
}

describe('bone tracks on an instanced GLB', () => {
  it('turns the skinned joint and releases it before the imported player takes over', async () => {
    const glb = await createGLBMesh(animatedGlb(skinnedRigGlb([0, 0, 0])), NO_SIDECAR);
    glb.animations = [
      new THREE.AnimationClip('lift', 1, [
        new THREE.VectorKeyframeTrack('Hip.position', [0, 1], [0, 0, 0, 0, 4, 0]),
      ]),
    ];
    const { renderer, root, hip } = await mountRig(glb, turn('Armature/Skeleton3D:Hip'));
    const body = objectAt(root, 'Body') as THREE.SkinnedMesh;
    expect(body.skeleton.bones[0]).toBe(hip);
    await renderer.advanceFrames(1, 0.25);
    expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
    expect(hip.parent!.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    root.updateMatrixWorld(true);
    expect(worldVertex(body, 1).toArray()).toEqual([
      expect.closeTo(0.707107, 5),
      expect.closeTo(0.707107, 5),
      0,
    ]);
    await stop();
    expect(hip.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    await select('Root/Rig/AnimationPlayer');
    await play();
    await renderer.advanceFrames(1, 0.5);
    expect(hip.position.y).toBeCloseTo(2);
    expect(hip.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    await stop();
    await renderer.advanceFrames(1, 0);
    expect(hip.position.y).toBe(0);
  });

  async function mountPendingRig(tracks = turn('Skeleton3D:Hip')) {
    const { renderer, fake, transport, values } = await mountWithPlayer(
      rigScene(tracks),
      'Root/AnimationPlayer'
    );
    async function loadHip() {
      await ReactThreeTestRenderer.act(async () =>
        fake.scenes._resolve(GLB_PATH, synthesiseGLBScene(GLB_PATH))
      );
      const glb = await skeletonGlb();
      await ReactThreeTestRenderer.act(async () => fake.glbMeshes._resolve(GLB_PATH, glb));
      return objectAt(sceneRoot(renderer), 'Hip');
    }
    return { renderer, transport, loadHip, values };
  }

  it('keeps playing at the chosen speed and loop mode when the GLB arrives late', async () => {
    const { renderer, transport, loadHip } = await mountPendingRig();
    await ReactThreeTestRenderer.act(async () => {
      transport.setPlaybackSpeed(2);
      transport.setLoopOverride('loop');
    });
    await play();
    await renderer.advanceFrames(1, 0.0625);
    const hip = await loadHip();
    await renderer.advanceFrames(1, 0.0625);
    expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
    await renderer.advanceFrames(1, 0.5);
    expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
    await stop();
    expect(hip.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  });

  it.each(['pause', 'paused', 'resume'])(
    'retains the discrete key on a return pass until resume (load on %s)',
    async (edge) => {
      const { renderer, loadHip, values } = await mountPendingRig(`loop_mode = 2
${turn('Skeleton3D:Hip')}
tracks/1/type = "value"
tracks/1/path = NodePath("AnimationPlayer:frame")
tracks/1/keys = {
"times": PackedFloat32Array(0, 0.5),
"update": 1,
"values": [0, 1]
}`);
      let frame: number | undefined;
      const release = values.subscribe('Root/AnimationPlayer:frame', (value) => {
        frame = value?.[0];
      });
      const advance = (delta: number) =>
        ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, delta));
      await play();
      await advance(1.8);
      expect(frame).toBe(1);
      await pause();
      if (edge !== 'pause') await advance(0);
      const hip = await loadHip();
      if (edge !== 'resume') {
        await advance(0);
        await advance(0);
        expect(frame).toBe(1);
        expect(hip.quaternion.z).toBeCloseTo(0.309017, 5);
      }
      await play();
      await advance(0.1);
      expect(frame).toBe(0);
      expect(hip.quaternion.z).toBeCloseTo(0.45399, 5);
      release();
      await stop();
    }
  );

  it.each(['pause', 'restart'] as const)('keeps the playhead on %s as the GLB arrives', async (edge) => {
    const { renderer, loadHip } = await mountPendingRig();
    await play();
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.25));
    if (edge === 'pause') await pause();
    else {
      await stop();
      await renderer.advanceFrames(1, 0);
    }
    const hip = await loadHip();
    if (edge === 'restart') await play();
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.125));
    expect(hip.quaternion.z).toBeCloseTo(edge === 'restart' ? 0.19509 : 0.382683, 5);
    await renderer.advanceFrames(1, 0.125);
    expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
    await stop();
  });

  it.each([
    ['missing', ''],
    ['overridden', '[node name="Skeleton3D" parent="Rig"]\nmotion_scale = 2.0'],
  ])(
    'keeps the %s skeleton group still until a replacement picks up the running playhead',
    async (_, edits) => {
      const { renderer, root, hip, fake } = await mountRig(
        await skeletonGlb(),
        turn('Skeleton3D:Hip'),
        edits
      );
      await renderer.advanceFrames(1, 0.125);
      await ReactThreeTestRenderer.act(async () => fake.glbMeshes.clearCache(GLB_PATH));
      const path = 'res://other.glb';
      await ReactThreeTestRenderer.act(async () => fake.scenes._resolve(path, synthesiseGLBScene(path)));
      await renderer.advanceFrames(1, 0.125);
      expect(objectAt(root, 'Hip')).toBe(hip);
      root.updateMatrixWorld(true);
      expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
      expect(hip.parent!.getWorldQuaternion(new THREE.Quaternion()).toArray()).toEqual([0, 0, 0, 1]);
      const replacement = await skeletonGlb();
      await ReactThreeTestRenderer.act(async () => fake.glbMeshes._resolve(GLB_PATH, replacement));
      const reloaded = objectAt(root, 'Hip');
      expect(reloaded).not.toBe(hip);
      await renderer.advanceFrames(1, 0.125);
      expect(reloaded.quaternion.z).toBeCloseTo(0.55557, 5);
      expect(hip.quaternion.toArray()).toEqual([0, 0, 0, 1]);
      await stop();
      expect(reloaded.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    }
  );

  it.each(['replace', 'fail', 'full reload'])(
    'keeps an external rider with its reloading skeleton until %s',
    async (outcome) => {
      const scene = rigScene(
        turn('Skeleton3D:Hip'),
        `[node name="Other" parent="." instance=ExtResource("sword")]
transform = Transform3D(1,0,0,0,1,0,0,0,1,7,0,0)
[node name="Sword" parent="Other/Skeleton3D"]
external_skeleton = NodePath("../../../Rig/Skeleton3D")
use_external_skeleton = true
bone_name = "Sword"
[node name="Marker" type="Node3D" parent="Other/Skeleton3D/Sword"]`,
        '[ext_resource type="PackedScene" path="res://sword.glb" id="sword"]'
      );
      const glb = await skeletonGlb();
      const other = await skeletonGlb();
      const { renderer, fake } = await mountWithPlayer(scene, 'Root/AnimationPlayer', {
        seed(fake) {
          for (const [path, rig] of [
            [GLB_PATH, glb],
            ['res://sword.glb', other],
          ] as const) {
            fake.scenes.seed(path, synthesiseGLBScene(path));
            fake.glbMeshes.seed(path, rig);
          }
        },
      });
      const root = sceneRoot(renderer);
      const marker = objectAt(root, 'Marker');
      const rotation = async (dt: number) => {
        await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, dt));
        root.updateMatrixWorld(true);
        return marker.getWorldQuaternion(new THREE.Quaternion()).z;
      };
      await play();
      expect(await rotation(0.25)).toBeCloseTo(0.382683, 5);
      await pause();
      await rotation(0);
      await ReactThreeTestRenderer.act(async () => {
        if (outcome === 'full reload') fake.loader.provideFile(GLB_PATH);
        else fake.glbMeshes.clearCache(GLB_PATH);
      });
      const path = 'res://other.glb';
      await ReactThreeTestRenderer.act(async () => fake.scenes._resolve(path, synthesiseGLBScene(path)));
      expect(await rotation(0)).toBeCloseTo(0.382683, 5);
      await play();
      expect(await rotation(0.125)).toBeCloseTo(0.55557, 5);
      if (outcome === 'replace') {
        await stop();
        expect(await rotation(0)).toBeCloseTo(0, 5);
        await play();
        expect(await rotation(0.375)).toBeCloseTo(0.55557, 5);
      }
      if (outcome === 'full reload') {
        await ReactThreeTestRenderer.act(async () =>
          fake.scenes._resolve(GLB_PATH, synthesiseGLBScene(GLB_PATH))
        );
        expect(await rotation(0)).toBeCloseTo(0.55557, 5);
      }
      if (outcome !== 'fail') {
        const replacement = await skeletonGlb();
        await ReactThreeTestRenderer.act(async () => fake.glbMeshes._resolve(GLB_PATH, replacement));
        expect(await rotation(0.125)).toBeCloseTo(0.707107, 5);
      } else {
        await ReactThreeTestRenderer.act(async () => fake.glbMeshes._fail(GLB_PATH, 'deleted'));
        expect(await rotation(0.125)).toBeCloseTo(0, 5);
      }
      await stop();
      expect(await rotation(0)).toBeCloseTo(0, 5);
    }
  );

  it('leaves a paused joint alone when an unrelated scene loads', async () => {
    const { renderer, hip, fake } = await mountRig(await skeletonGlb(), turn('Skeleton3D:Hip'));
    await renderer.advanceFrames(1, 0.25);
    await pause();
    expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
    const writes = vi.spyOn(hip.quaternion, 'set');
    const path = 'res://other.glb';
    await ReactThreeTestRenderer.act(async () => fake.scenes._resolve(path, synthesiseGLBScene(path)));
    expect(writes).not.toHaveBeenCalled();
    writes.mockRestore();
  });

  it.each([
    ['joint', ''],
    ['top level', '[node name="Sword" parent="Rig/Skeleton3D"]\ntop_level = true'],
  ])('restores inline overrides on the old clone and attachment (%s) during reload', async (_, edits) => {
    const { renderer, root, hip, fake } = await mountRig(
      await skeletonGlb(),
      turn('Skeleton3D:Hip'),
      `[node name="Skeleton3D" parent="Rig"]
motion_scale = 2.0
bones/1/position = Vector3(1,0,0)
${edits}
[node name="Marker" type="Node3D" parent="Rig/Skeleton3D/Sword"]`
    );
    const marker = objectAt(root, 'Marker');
    await renderer.advanceFrames(1, 0.25);
    expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
    root.updateMatrixWorld(true);
    expect(marker.getWorldQuaternion(new THREE.Quaternion()).z).toBeCloseTo(0.382683, 5);
    await pause();
    await renderer.advanceFrames(1, 0);
    await ReactThreeTestRenderer.act(async () => fake.glbMeshes.clearCache(GLB_PATH));
    const path = 'res://other.glb';
    await ReactThreeTestRenderer.act(async () => fake.scenes._resolve(path, synthesiseGLBScene(path)));
    expect(objectAt(root, 'Hip')).toBe(hip);
    await renderer.advanceFrames(1, 0);
    root.updateMatrixWorld(true);
    expect(hip.quaternion.z).toBeCloseTo(0.382683, 5);
    expect(marker.getWorldQuaternion(new THREE.Quaternion()).z).toBeCloseTo(0.382683, 5);
    await stop();
    await renderer.advanceFrames(1, 0);
    expect(objectAt(root, 'Marker')).toBe(marker);
    root.updateMatrixWorld(true);
    expect(hip.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(marker.getWorldQuaternion(new THREE.Quaternion()).toArray()).toEqual([0, 0, 0, 1]);
    expect(hip.position.toArray()).toEqual([1, 0, 0]);
    expect(marker.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([2.5, 0.5, 0]);
    const replacement = await skeletonGlb();
    await ReactThreeTestRenderer.act(async () => fake.glbMeshes._resolve(GLB_PATH, replacement));
    const reloaded = objectAt(root, 'Hip');
    expect(reloaded).not.toBe(hip);
    await play();
    await renderer.advanceFrames(1, 0.25);
    expect(reloaded.quaternion.z).toBeCloseTo(0.382683, 5);
    await stop();
    expect(reloaded.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  });

  it('applies motion_scale only to position and restores scene overrides on stop', async () => {
    const glb = await createGLBMesh(skinnedRigGlb([0, 0, 0]), NO_SIDECAR);
    const { renderer, hip } = await mountRig(
      glb,
      `tracks/0/type = "position_3d"
tracks/0/path = NodePath("Rig/Armature/Skeleton3D:Hip")
tracks/0/keys = PackedFloat32Array(0,1,0,0,0, 1,1,2,4,6)
tracks/1/type = "scale_3d"
tracks/1/path = NodePath("Rig/Armature/Skeleton3D:Hip")
tracks/1/keys = PackedFloat32Array(0,1,1,1,1, 1,1,3,5,7)`,
      `[node name="Skeleton3D" parent="Rig/Armature"]
motion_scale = 2.0
bones/0/position = Vector3(7,8,9)`
    );
    await renderer.advanceFrames(1, 0.5);
    expect(hip.position.toArray()).toEqual([2, 4, 6]);
    expect(hip.scale.toArray()).toEqual([2, 3, 4]);
    await stop();
    expect(hip.position.toArray()).toEqual([7, 8, 9]);
    expect(hip.scale.toArray()).toEqual([1, 1, 1]);
  });

  it('warns once and leaves the group still for a missing bone (animation_mixer.cpp:1892)', async () => {
    const glb = await createGLBMesh(skinnedRigGlb([0, 0, 0]), NO_SIDECAR);
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const { renderer, hip } = await mountRig(glb, turn('Armature/Skeleton3D:Missing'));
    await renderer.advanceFrames(4, 0.1);
    expect(hip.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(hip.parent!.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(warn.mock.calls.filter(([message]) => String(message).includes('Missing'))).toHaveLength(1);
    warn.mockRestore();
  });

  it.each([
    ['joint', 'Rig', '', 'Hip'],
    [
      'appended bone',
      'Rig',
      `[node name="Skeleton3D" parent="Rig"]
bones/3/name = "Extra"
bones/3/parent = 1
[node name="Sword" parent="Rig/Skeleton3D"]
bone_idx = 3`,
      'Extra',
    ],
    ['top level', 'Rig', '[node name="Sword" parent="Rig/Skeleton3D"]\ntop_level = true', 'Hip'],
    [
      'external skeleton',
      'Other',
      `[node name="Other" parent="." instance=ExtResource("rig")]
transform = Transform3D(1,0,0,0,1,0,0,0,1,7,0,0)
[node name="Sword" parent="Other/Skeleton3D"]
external_skeleton = NodePath("../../../Rig/Skeleton3D")
use_external_skeleton = true
bone_name = "Sword"`,
      'Hip',
    ],
  ])(
    'carries a typed child on Sword (%s) through the Godot 4.6.3 skeleton_updated samples',
    async (_, model, edits, bone) => {
      const { renderer, root, hip } = await mountRig(
        await skeletonGlb(),
        turn(`Skeleton3D:${bone}`),
        `${edits}
[node name="Marker" type="Node3D" parent="${model}/Skeleton3D/Sword"]`
      );
      const marker = objectAt(root, 'Marker');
      for (const [time, z, w, x, y] of [
        [0, 0, 1, 1.5, 0.5],
        [0.25, 0.382683, 0.92388, 0.707107, 1.414214],
        [0.5, 0.707107, 0.707107, -0.5, 1.5],
      ] as const) {
        await renderer.advanceFrames(1, time === 0 ? 0 : 0.25);
        root.updateMatrixWorld(true);
        const rotation = [0, 0, expect.closeTo(z, 5), expect.closeTo(w, 5)];
        expect(hip.quaternion.toArray()).toEqual(bone === 'Hip' ? rotation : [0, 0, 0, 1]);
        expect(hip.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0, 0, 0]);
        expect(marker.getWorldQuaternion(new THREE.Quaternion()).toArray()).toEqual(rotation);
        expect(marker.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([
          expect.closeTo(bone === 'Hip' ? x : 0, 5),
          expect.closeTo(bone === 'Hip' ? y : 0, 5),
          0,
        ]);
      }
      await stop();
      root.updateMatrixWorld(true);
      expect(marker.getWorldQuaternion(new THREE.Quaternion()).toArray()).toEqual([0, 0, 0, 1]);
      expect(marker.getWorldPosition(new THREE.Vector3()).toArray()).toEqual(
        bone === 'Hip' ? [1.5, 0.5, 0] : [0, 0, 0]
      );
    }
  );

  describe('an imported BoneAttachment3D on an external native Skeleton3D', () => {
    const ON_NATIVE = `external_skeleton = NodePath("../../../Native")
use_external_skeleton = true`;

    /** A native skeleton that `turn` turns, one that stands still, and the imported Sword with `binding`. */
    const boundScene = (binding: string) => {
      const skeleton = (name: string, x: number) => `[node name="${name}" type="Skeleton3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,${x},0,0)
bones/0/name = "Shoulder"
bones/0/position = Vector3(0,1,0)
bones/1/name = "Hand"
bones/1/parent = 0
bones/1/position = Vector3(2,0,0)`;
      return rigScene(
        turn('Shoulder').replace('Rig/Shoulder', 'Native:Shoulder'),
        `transform = Transform3D(1,0,0,0,1,0,0,0,1,7,0,0)
${skeleton('Native', 3)}
[node name="Attachment" type="BoneAttachment3D" parent="Native"]
bone_name = "Hand"
[node name="NativeMarker" type="Node3D" parent="Native/Attachment"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)
${skeleton('Still', -5)}
[node name="Sword" parent="Rig/Skeleton3D"]
bone_name = "Hand"
${binding}
[node name="Marker" type="Node3D" parent="Rig/Skeleton3D/Sword"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)`
      );
    };

    async function mountBound() {
      const onCommit = vi.fn();
      const glb = await skeletonGlb();
      const mounted = await mountWithPlayer(boundScene(ON_NATIVE), 'Root/AnimationPlayer', {
        onCommit,
        seed(fake) {
          fake.scenes.seed(GLB_PATH, synthesiseGLBScene(GLB_PATH));
          fake.glbMeshes.seed(GLB_PATH, glb);
        },
      });
      const root = sceneRoot(mounted.renderer);
      const place = (name: string) => {
        root.updateMatrixWorld(true);
        return objectAt(root, name).matrixWorld.toArray();
      };
      return { ...mounted, onCommit, place };
    }

    /** The marker's matrix: the shoulder at (3, 1) turned by `angle`, the hand 2 out, the marker 1 up. */
    const carriedAt = (angle: number) => {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const matrix = [
        cos,
        sin,
        0,
        0,
        -sin,
        cos,
        0,
        0,
        0,
        0,
        1,
        0,
        3 + 2 * cos - sin,
        1 + 2 * sin + cos,
        0,
        1,
      ];
      return matrix.map((value) => expect.closeTo(value, 5));
    };

    it('follows playback and a seek both ways as a native attachment does', async () => {
      const { renderer, place } = await mountBound();
      expect(place('Marker')).toEqual(carriedAt(0));
      await play();
      await renderer.advanceFrames(1, 0.25);
      expect(place('Marker')).toEqual(carriedAt(Math.PI / 4));
      await pause();
      for (const [time, angle] of [
        [0.5, Math.PI / 2],
        [0.125, Math.PI / 8],
      ] as const) {
        await seek(time);
        await renderer.advanceFrames(1, 0);
        expect(place('Marker')).toEqual(carriedAt(angle));
        expect(place('NativeMarker')).toEqual(carriedAt(angle));
      }
      await stop();
      expect(place('Marker')).toEqual(carriedAt(0));
    });

    it('renders no node again for a sample', async () => {
      const { renderer, onCommit, place } = await mountBound();
      await play();
      await renderer.advanceFrames(1, 0.125);
      onCommit.mockClear();
      await renderer.advanceFrames(3, 0.125);
      expect(place('Marker')).toEqual(carriedAt(Math.PI / 2));
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('stands on its new skeleton after the binding changes, while the old one still turns', async () => {
      const { renderer, place, update } = await mountBound();
      await play();
      await renderer.advanceFrames(1, 0.125);
      await ReactThreeTestRenderer.act(async () => update(boundScene(ON_NATIVE.replace('Native', 'Still'))));
      const still = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -5 + 2, 1 + 1, 0, 1];
      expect(place('Marker')).toEqual(still);
      await play();
      await renderer.advanceFrames(1, 0.125);
      expect(place('NativeMarker')).toEqual(carriedAt(Math.PI / 8));
      expect(place('Marker')).toEqual(still);
    });
  });
});
