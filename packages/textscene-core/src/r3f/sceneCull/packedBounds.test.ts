import * as THREE from 'three';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLRenderLists } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { describe, expect, it } from 'vitest';
import { ShadowCastingSetting } from '../../godot/rendering/rendering.js';
import { cameraFrustum } from '../../shaders/pipeline/cameraFrustum.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { CasterVolume, measuredCasterBox } from '../../shaders/shadows/casterVolume.js';
import { CasterChanges } from '../../shaders/shadows/positional/casterChanges.js';
import { applyShadowCasting, rangedShadowCastingEffects } from '../shadowCasting.js';
import { CulledInstance } from '../visibilityRange/culledInstance.js';
import { livePlacement, UNPLACED } from '../visibilityRange/placements.js';
import { PackedBounds } from './packedBounds.js';
import { WorldTransforms } from './worldTransforms.js';

function sceneWithBox() {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const parent = new THREE.Group().add(mesh);
  const scene = new THREE.Scene().add(parent);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const frustum = cameraFrustum(camera, new THREE.Frustum());
  const instance = new CulledInstance();
  instance.hasBase = true;
  instance.placement = livePlacement({ current: mesh }, { current: mesh });
  applyShadowCasting(mesh, rangedShadowCastingEffects(ShadowCastingSetting.ON, instance));
  const packed = new PackedBounds();
  const remove = packed.add(instance.bounds);
  const world = new WorldTransforms(scene);
  const projection = new ProjectedObjects(scene);
  const lists = new WebGLRenderLists(new WebGLProperties());
  function render(check: () => void) {
    world.update();
    projection.begin(camera, lists, world);
    try {
      cameraFrustum(camera, frustum);
      packed.cull(frustum);
      const list = lists.get(scene, 0);
      list.init();
      const visible = mesh.intersectsFrustum(frustum);
      list.finish();
      check();
      return visible;
    } finally {
      projection.end();
    }
  }
  return { scene, mesh, parent, camera, instance, packed, render, remove };
}

describe('PackedBounds', () => {
  it('keeps the last row valid after removing a different object and shrinking the array', () => {
    const { packed, render, remove } = sceneWithBox();
    const outside = new THREE.Mesh(new THREE.BoxGeometry());
    outside.position.x = 20;
    outside.updateMatrixWorld();
    const drops = Array.from({ length: 40 }, () => {
      const instance = new CulledInstance();
      instance.placement = livePlacement({ current: outside }, { current: outside });
      return packed.add(instance.bounds);
    });
    render(() => expect(packed).toMatchObject({ tested: 41, inside: 1 }));
    remove();
    for (const drop of drops.slice(0, -1)) drop();
    render(() => expect(packed).toMatchObject({ tested: 1, inside: 0, updates: 0 }));
    outside.position.x = 0;
    outside.updateMatrixWorld();
    render(() => expect(packed).toMatchObject({ tested: 1, inside: 1, updates: 1 }));
  });

  it('reuses boxes between cameras and invalidates them after transform, resource and membership edits', () => {
    const { mesh, parent, camera, instance, packed, render, remove } = sceneWithBox();
    const updates = (count: number) => () => expect(packed.updates).toBe(count);
    expect(render(updates(1))).toBe(true);
    expect(render(updates(0))).toBe(true);
    camera.position.x = 4;
    camera.updateMatrixWorld();
    expect(render(updates(0))).toBe(false);
    parent.position.x = 5.6;
    expect(render(updates(1))).toBe(false);
    mesh.geometry = new THREE.BoxGeometry(2, 2, 2);
    expect(render(updates(1))).toBe(true);
    remove();
    render(() => expect(packed.tested).toBe(0));
    packed.add(instance.bounds);
    expect(render(updates(0))).toBe(true);
    instance.placement = UNPLACED;
    render(() => expect(packed.tested).toBe(0));
    expect(instance.bounds.world.isEmpty()).toBe(true);
  });

  it('uses the authored custom box and margin and respects colour-only exclusions', () => {
    const { mesh, instance, render } = sceneWithBox();
    mesh.position.x = 4;
    const check = () => expect(instance.bounds.currentWorldBox).not.toBeNull();
    expect(render(check)).toBe(false);
    instance.customAabb = { position: { x: -4, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } };
    expect(render(check)).toBe(true);
    instance.customAabb = null;
    instance.extraCullMargin = 3;
    expect(render(check)).toBe(true);
    instance.extraCullMargin = 0;
    expect(render(check)).toBe(false);
    mesh.position.x = 0;
    expect(render(check)).toBe(true);
    instance.isOccluded = true;
    expect(render(check)).toBe(false);
    instance.isOccluded = false;
    instance.isVisible = false;
    expect(render(check)).toBe(false);
    instance.isVisible = true;
    applyShadowCasting(mesh, rangedShadowCastingEffects(ShadowCastingSetting.SHADOWS_ONLY, instance));
    expect(render(check)).toBe(false);
    expect(measuredCasterBox(mesh)).toBeNull();
  });

  it('keeps off-camera casters, including exits and returns across the light boundary', () => {
    const { scene, mesh, parent, render } = sceneWithBox();
    const changes = new CasterChanges();
    const volume = new THREE.Box3(new THREE.Vector3(4, -1, -1), new THREE.Vector3(6, 1, 1));
    const light = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    light.position.set(5, 0, 5);
    light.updateMatrixWorld();
    const shadow = new CasterVolume();
    cameraFrustum(light, shadow);
    const draw = (changed: boolean) =>
      render(() => {
        expect(measuredCasterBox(mesh)).not.toBeNull();
        changes.update(scene, volume);
        expect(changes.touches(volume, 1)).toBe(changed);
      });
    mesh.position.x = 9;
    expect(draw(false)).toBe(false);
    expect(changes.revision).toBe(0);
    mesh.position.x = 5;
    expect(draw(true)).toBe(false);
    expect(mesh.intersectsFrustum(shadow)).toBe(true);
    draw(false);
    parent.visible = false;
    draw(true);
    parent.visible = true;
    draw(true);
    mesh.position.x = 9;
    draw(true);
    mesh.material.visible = false;
    draw(false);
    mesh.material.visible = true;
    mesh.position.x = 5;
    draw(true);
    draw(false);
  });
});
