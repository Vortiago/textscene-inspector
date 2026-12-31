import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { GizmoVariant } from '../../../r3f/gizmo/gizmoVariant';
import { GizmoScene } from '../../../r3f/testing/GizmoScene';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { albedoHex, shaderTextOf } from '../testing/surfaceUniforms';
import { BoneGizmo } from './BoneGizmo';
import { drawnBoneGizmos, SELECTED_DEPTH_PULL } from './boneGizmo.testkit';

/** One line from bone 0 to bone 1. */
const LINE = {
  positions: new Float32Array([0, 0, 0, 0, 1, 0]),
  colors: new Float32Array(6).fill(1),
  bones: new Uint16Array([0, 1]),
};

function twoBones(): THREE.Skeleton {
  const bones = [new THREE.Bone(), new THREE.Bone()];
  return new THREE.Skeleton(
    bones,
    bones.map(() => new THREE.Matrix4())
  );
}

async function mount(skeleton: THREE.Skeleton, variant: GizmoVariant = 'unselected') {
  const renderer = await ReactThreeTestRenderer.create(
    <GizmoScene nodePath="Root" selectedPath={null}>
      <BoneGizmo lines={LINE} skeleton={skeleton} variant={variant} />
    </GizmoScene>
  );
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  return renderer;
}

async function materialOf(variant: GizmoVariant) {
  const [gizmo] = drawnBoneGizmos(await mount(twoBones(), variant));
  return gizmo!.material;
}

describe('<BoneGizmo>', () => {
  it('moves each end of a line with its own bone', async () => {
    const skeleton = twoBones();
    const renderer = await mount(skeleton);
    skeleton.bones[1]!.position.set(3, 0, 0);
    expect(drawnBoneGizmos(renderer)[0]!.ends).toEqual([
      [0, 0, 0],
      [3, 1, 0],
    ]);
  });

  // skeleton_3d_editor_plugin.cpp:1781
  it('takes no click, so the mesh behind a bone is picked', async () => {
    const renderer = await mount(twoBones());
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0.5, 5), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(renderer.scene.instance as unknown as THREE.Object3D)).toEqual([]);
  });

  it('reads the bones again at each draw', async () => {
    const skeleton = twoBones();
    const renderer = await mount(skeleton);
    const [lines] = renderer.scene.findAllByType('LineSegments');
    skeleton.bones[1]!.matrixWorld.makeTranslation(3, 0, 0);
    (lines!.instance as unknown as { onBeforeRender(): void }).onBeforeRender();
    expect(skeleton.boneMatrices![16 + 12]).toBe(3);
  });

  // skeleton_3d_editor_plugin.cpp:1592
  it('draws in the skeleton colour with no fog while it is not selected', async () => {
    const material = await materialOf('unselected');
    expect(albedoHex(material)).toBe('ffcc66');
    expect(shaderTextOf(material)).toContain('fog_disabled');
  });

  // skeleton_3d_editor_plugin.cpp:1601
  it('draws with the shader that pulls it over the scene while it is selected', async () => {
    expect(shaderTextOf(await materialOf('selected'))).toContain(SELECTED_DEPTH_PULL);
  });
});
