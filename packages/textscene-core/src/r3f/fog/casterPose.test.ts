import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { directionalShadowUserData } from '../../shaders/shadows/directional/declaration';
import { directionalShadowDeclaration } from '../../shaders/shadows/directional/godotShadowDeclaration';
import { positionalShadowUserData } from '../../shaders/shadows/positional/declaration';
import { setVisualLayers } from '../visualLayers';
import { CasterPose } from './casterPose';

function caster(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  mesh.castShadow = true;
  mesh.updateMatrixWorld();
  return mesh;
}

/** A pose that has taken `meshes` once. */
function posed(meshes: THREE.Mesh[]): CasterPose {
  const pose = new CasterPose();
  pose.update(meshes, NO_LIGHTS);
  return pose;
}

const NO_LIGHTS: readonly THREE.Light[] = [];

/** What a light of each kind declares with a `shadow_caster_mask` of `casterMask`. */
const declared = {
  omni: (casterMask: number) => positionalShadowUserData({ normalBias: 1, qualityRadius: 1, casterMask }),
  sun: (casterMask: number) =>
    directionalShadowUserData(
      directionalShadowDeclaration(
        { shadow_enabled: true, shadow_caster_mask: casterMask },
        'forward_plus',
        2
      )
    ),
};

describe('CasterPose.update', () => {
  it('answers that nothing changed while every caster holds still', () => {
    const meshes = [caster(), caster()];

    expect(posed(meshes).update(meshes, NO_LIGHTS)).toBe(false);
  });

  it('answers that the pose changed when a caster moves', () => {
    const meshes = [caster()];
    const pose = posed(meshes);
    meshes[0]!.position.x = 1;
    meshes[0]!.updateMatrixWorld();

    expect(pose.update(meshes, NO_LIGHTS)).toBe(true);
  });

  it('answers that the pose changed when a caster is hidden', () => {
    const meshes = [caster(), caster()];
    const pose = posed(meshes);
    meshes[1]!.visible = false;

    expect(pose.update(meshes, NO_LIGHTS)).toBe(true);
  });

  it('answers that the pose changed when a caster takes another geometry', () => {
    const meshes = [caster()];
    const pose = posed(meshes);
    meshes[0]!.geometry = new THREE.SphereGeometry();

    expect(pose.update(meshes, NO_LIGHTS)).toBe(true);
  });

  it('answers that the pose changed when a caster takes another material', () => {
    const meshes = [caster()];
    const pose = posed(meshes);
    meshes[0]!.material = new THREE.MeshStandardMaterial();

    expect(pose.update(meshes, NO_LIGHTS)).toBe(true);
  });

  it("answers that the pose changed when a caster's texture arrives", () => {
    const meshes = [caster()];
    const map = new THREE.Texture();
    meshes[0]!.material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5 });
    const pose = posed(meshes);
    map.needsUpdate = true;

    expect(pose.update(meshes, NO_LIGHTS)).toBe(true);
  });

  it('answers that the pose changed when a caster takes other layers, which a caster mask tests', () => {
    const meshes = [caster()];
    const pose = posed(meshes);
    setVisualLayers(meshes[0]!, 2);

    expect(pose.update(meshes, NO_LIGHTS)).toBe(true);
  });

  it.each(['omni', 'sun'] as const)(
    'answers that the pose changed when an %s takes another caster mask',
    (kind) => {
      const lights = [new THREE.PointLight()];
      lights[0]!.userData = declared[kind](1);
      const pose = new CasterPose();
      pose.update([], lights);
      lights[0]!.userData = declared[kind](2);

      expect([pose.update([], lights), pose.update([], lights)]).toEqual([true, false]);
    }
  );

  it('ignores a mesh that casts no shadow (edge case)', () => {
    const still = caster();
    const receiver = caster();
    receiver.castShadow = false;
    const pose = posed([still, receiver]);
    receiver.position.y = 3;
    receiver.updateMatrixWorld();

    expect(pose.update([still, receiver], NO_LIGHTS)).toBe(false);
  });

  it("answers that the pose changed when an instanced caster's instances move", () => {
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 2);
    instanced.castShadow = true;
    const pose = posed([instanced]);
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0, 0));
    instanced.instanceMatrix.needsUpdate = true;

    expect(pose.update([instanced], NO_LIGHTS)).toBe(true);
  });

  it("answers that the pose changed when a skinned caster's bones move", () => {
    const bone = new THREE.Bone();
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry());
    skinned.add(bone);
    skinned.bind(new THREE.Skeleton([bone]));
    skinned.castShadow = true;
    skinned.updateMatrixWorld();
    skinned.skeleton.update();
    const pose = posed([skinned]);
    bone.position.y = 1;
    skinned.updateMatrixWorld();
    skinned.skeleton.update();

    expect(pose.update([skinned], NO_LIGHTS)).toBe(true);
  });
});
