import * as THREE from 'three';
import { NodeMaterial } from 'three/webgpu';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import { expect, it, onTestFinished, vi } from 'vitest';
import { collectGarbage } from '../../utils/collectGarbage.testkit';
import {
  cameraOnScene,
  EVERY_SURFACE,
  mountWholeFrame,
  WHOLE_FRAME_TIMEOUT,
  type WholeFrame,
} from './wholeFrame.testkit';

/** Draws nothing and casts nothing, so its frames refill no list that the scene before it filled. */
const BARE = `[gd_scene format=3]

[sub_resource type="Environment" id="Env"]

[node name="Root" type="Node3D"]

[node name="Sun" type="DirectionalLight3D" parent="."]
visible = false

[node name="World" type="WorldEnvironment" parent="."]
environment = SubResource("Env")
`;

/** three's one distance material keeps the last light it drew for (`WebGLShadowMap.js:512`). */
const KEPT_BY_THREE = ['PointLight Omni'];

/** The objects of the open scene with their geometries and materials, by what a failure calls them. */
function objectsOf(scene: THREE.Scene): Map<object, string> {
  const names = new Map<object, string>();
  scene.traverse((object) => {
    if (object === scene) return;
    const name = [object.type, object.name || object.parent?.name].filter(Boolean).join(' ');
    names.set(object, name);
    const { geometry, material } = object as Partial<THREE.Mesh>;
    if (geometry) names.set(geometry, `geometry of ${name}`);
    for (const drawn of [material ?? []].flat()) names.set(drawn, `material of ${name}`);
  });
  return names;
}

/** Draws the open scene, and gives a weak hold on all it is made of and on the camera it drew with. */
function drawnThenLetGo({ renderer, scene }: WholeFrame): { name: string; ref: WeakRef<object> }[] {
  const camera = cameraOnScene();
  for (let frame = 0; frame < 2; frame++) renderer.render(scene, camera);
  return [...objectsOf(scene).set(camera, 'camera')].map(([object, name]) => ({
    name,
    ref: new WeakRef(object),
  }));
}

it(
  'holds nothing of a closed scene once another scene draws',
  async () => {
    const canvas = await mountWholeFrame(EVERY_SURFACE);
    onTestFinished(canvas.unmount);
    const drawn = drawnThenLetGo(canvas);
    await canvas.open(BARE);
    canvas.renderer.render(canvas.scene, cameraOnScene());

    await collectGarbage(drawn.map(({ ref }) => ref));

    // A geometry the module of an icon keeps draws in both scenes.
    const shared = objectsOf(canvas.scene);
    const held = drawn.filter(({ ref }) => ref.deref() && !shared.has(ref.deref()!));
    expect(held.map(({ name }) => name)).toEqual(KEPT_BY_THREE);
  },
  WHOLE_FRAME_TIMEOUT
);

/** Fails each program of `material`. A renderer binds the build as it mounts, so call this before. */
function failBuildsOf(material: THREE.Material): void {
  const { build } = WebGLNodesHandler.prototype;
  const spy = vi.spyOn(WebGLNodesHandler.prototype, 'build');
  spy.mockImplementation(function (this: WebGLNodesHandler, ...drawn) {
    if (drawn[0] === material) throw new Error('a build that fails');
    build.apply(this, drawn);
  });
  onTestFinished(() => spy.mockRestore());
}

/** Disposes `material`, and tells whether three drops its shader stages (r187 `WebGLRenderer.js:1188`). */
function dropsStagesAtDispose(material: THREE.Material & { isShaderMaterial?: boolean }): boolean {
  let isShaderMaterial = false;
  material.addEventListener('dispose', () => (isShaderMaterial = material.isShaderMaterial === true));
  material.dispose();
  return isShaderMaterial;
}

// A render that throws leaves three's own lists full, so a weak hold on the material tells nothing here.
it(
  'drops the shader stages of a material whose program failed to build (error path)',
  async () => {
    const material = new NodeMaterial();
    failBuildsOf(material);
    const { renderer, unmount } = await mountWholeFrame(BARE);
    onTestFinished(unmount);
    const scene = new THREE.Scene().add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    expect(() => renderer.render(scene, cameraOnScene())).toThrow('a build that fails');

    expect(dropsStagesAtDispose(material)).toBe(true);
  },
  WHOLE_FRAME_TIMEOUT
);
