import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { cameraOnScene, mountWholeFrame, WHOLE_FRAME_TIMEOUT } from '../../r3f/wholeFrame/wholeFrame.testkit';
import { SplitSunLight } from './directional/splitSun';
import { SceneCasters } from './sceneCasters';
import { boxes } from './shadowList.testkit';
import { SHADOW_TRANSFORMS } from './shadowRecords';
import { ShadowSubmission } from './shadowSubmission';

const ROOT = `[gd_scene format=3]
[node name="Root" type="Node3D"]`;

async function stage() {
  const { renderer, unmount } = await mountWholeFrame(ROOT);
  onTestFinished(unmount);
  const light = new SplitSunLight();
  light.shadow.setSplits(1, { x: 0, y: 0, width: 1024, height: 1024 });
  const camera = light.shadow.getCamera();
  light.shadow.placeSplitFrusta([new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix)]);
  const scene = new THREE.Scene();
  const submission = new ShadowSubmission();
  onTestFinished(() => submission.clear());
  function draw(...casters: THREE.Mesh[]) {
    scene.clear().add(...casters);
    scene.updateMatrixWorld();
    return submission.prepare(renderer, [light], scene, cameraOnScene(), new SceneCasters().collect(scene));
  }
  return { draw, scene, submission, renderer };
}

describe('ShadowSubmission', () => {
  it(
    'keeps a native subtree on its own hooks without losing sibling runs or changing parents',
    async () => {
      const { draw, scene, submission } = await stage();
      const native = new THREE.Mesh();
      native.castShadow = true;
      const child = boxes(1)[0]!;
      native.add(child);
      const members = boxes();
      const pass = draw(native, ...members);
      expect(pass).not.toBe(scene);
      expect(pass.children.includes(native)).toBe(true);
      expect(pass.children.includes(child)).toBe(false);
      expect(submission.casters.includes(child)).toBe(true);
      expect(child.parent).toBe(native);
      expect(native.parent).toBe(scene);
      for (const member of members) {
        expect(member.parent).toBe(scene);
        expect(pass.children.includes(member)).toBe(false);
      }
      submission.clear();
      expect(submission.casters.includes(child)).toBe(false);
      expect(pass.children.includes(native)).toBe(false);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'uploads a shared source once and omits a source outside every view',
    async () => {
      const { draw } = await stage();
      const inside = boxes();
      const outside = boxes();
      for (const mesh of outside) mesh.position.x = 100;
      const pass = draw(...inside, ...outside);
      const geometries: number[] = [];
      pass.traverseVisible((object) => {
        if (object instanceof THREE.Mesh && !object.material.visible) geometries.push(object.geometry.id);
      });
      expect(geometries).toEqual([inside[0]!.geometry.id]);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'restores three after a pass and uses the original scene for separate sources',
    async () => {
      const { draw, scene, submission, renderer } = await stage();
      const original = renderer.state.setMaterial;
      const members = boxes();
      expect(draw(...members)).not.toBe(scene);
      submission.clear();
      expect(renderer.state.setMaterial).toBe(original);
      members[1]!.geometry = new THREE.BoxGeometry();
      expect(draw(...members)).toBe(scene);
      expect(renderer.state.setMaterial).toBe(original);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'leaves VSM receivers to the native renderer',
    async () => {
      const { renderer, draw, scene } = await stage();
      renderer.shadowMap.type = THREE.VSMShadowMap;
      expect(draw(...boxes())).toBe(scene);
    },
    WHOLE_FRAME_TIMEOUT
  );
});

const PAIR = `[gd_scene format=3]
[sub_resource type="BoxMesh" id="Box"]
[node name="Root" type="Node3D"]
[node name="Sun" type="DirectionalLight3D" parent="."]
shadow_enabled = true
directional_shadow_mode = 0
[node name="First" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")
[node name="Second" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0.25, 0, 0)
mesh = SubResource("Box")`;

it(
  'adds and removes a real instanced shadow draw as the open scene changes',
  async () => {
    const frame = await mountWholeFrame(PAIR);
    onTestFinished(frame.unmount);
    const camera = cameraOnScene();
    const draws = () =>
      frame.recorder
        .drawsOf(() => frame.renderer.render(frame.scene, camera))
        .filter((draw) => SHADOW_TRANSFORMS in draw.blocks);
    const before = draws();
    expect(before).toHaveLength(1);
    expect(before[0]!.call.at(-1)).toBe(2);
    await frame.open(PAIR + '\ncast_shadow = 0');
    expect(draws()).toHaveLength(0);
    await frame.open(PAIR.replace('0.25, 0, 0)', '0.375, 0, 0)'));
    const after = draws();
    expect(after).toHaveLength(1);
    expect(after[0]!.blocks[SHADOW_TRANSFORMS]).not.toBe(before[0]!.blocks[SHADOW_TRANSFORMS]);
  },
  WHOLE_FRAME_TIMEOUT
);
