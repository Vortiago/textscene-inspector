import * as THREE from 'three';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLRenderLists } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { describe, expect, it } from 'vitest';
import { ShadowCastingSetting } from '../../godot/rendering/rendering.js';
import { cameraFrustum } from '../../shaders/pipeline/cameraFrustum.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { CasterVolume, measuredCasterBox } from '../../shaders/shadows/casterVolume.js';
import { sceneLights } from '../../shaders/shadows/directional/lightLists.js';
import { SceneCasters } from '../../shaders/shadows/sceneCasters.js';
import { CasterChanges } from '../../shaders/shadows/positional/casterChanges.js';
import { positionalShadowUserData } from '../../shaders/shadows/positional/declaration.js';
import { fitScenePositionalShadows } from '../../shaders/shadows/positional/fitScenePositionalShadows.js';
import { PositionalUpdates } from '../../shaders/shadows/positional/positionalUpdates.js';
import { ViewportShadowAtlas } from '../../shaders/shadows/positional/viewportShadowAtlas.js';
import { uncullEveryObject } from '../firstLoad/unculledFrame.js';
import { applyShadowCasting, rangedShadowCastingEffects } from '../shadowCasting.js';
import { castsFrom, castsSunShadowFrom, drawsColour } from '../testing/threePasses.js';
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
  function render(check?: () => void, view: THREE.Camera = camera) {
    world.update();
    projection.begin(view, lists, world);
    try {
      cameraFrustum(view, frustum);
      packed.cull(frustum);
      const list = lists.get(scene, 0);
      list.init();
      const visible = !mesh.frustumCulled || mesh.intersectsFrustum(frustum);
      list.finish();
      check?.();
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
    render(() => expect(packed).toMatchObject({ tested: 1, inside: 0, updates: 1 }));
    render(() => expect(packed.updates).toBe(0));
    outside.position.x = 0;
    outside.updateMatrixWorld();
    render(() => expect(packed).toMatchObject({ tested: 1, inside: 1, updates: 1 }));
  });

  it('retests the same world box without rewriting it when the camera moves', () => {
    const { camera, packed, render } = sceneWithBox();
    expect(render()).toBe(true);
    expect(packed.updates).toBe(1);
    expect(render()).toBe(true);
    expect(packed.updates).toBe(0);
    camera.position.x = 4;
    camera.updateMatrixWorld();
    expect(render()).toBe(false);
    expect(packed.updates).toBe(0);
  });

  it('moves the world box when its parent leaves the view', () => {
    const { parent, packed, render } = sceneWithBox();
    expect(render()).toBe(true);
    parent.position.x = 4;
    expect(render()).toBe(false);
    expect(packed.updates).toBe(1);
  });

  it('uses the new geometry when a mesh resource grows into the view', () => {
    const { mesh, packed, render } = sceneWithBox();
    mesh.position.x = 1.6;
    expect(render()).toBe(false);
    mesh.geometry = new THREE.BoxGeometry(2, 2, 2);
    expect(render()).toBe(true);
    expect(packed.updates).toBe(1);
  });

  it('repacks an unchanged instance when it rejoins the scene', () => {
    const { instance, packed, render, remove } = sceneWithBox();
    expect(render()).toBe(true);
    remove();
    render();
    expect(packed.tested).toBe(0);
    packed.add(instance.bounds);
    expect(render()).toBe(true);
    expect(packed).toMatchObject({ tested: 1, updates: 1 });
  });

  it('clears the box once when an instance loses its placement', () => {
    const { instance, packed, render } = sceneWithBox();
    const { bounds } = instance;
    expect(render(() => expect(bounds.currentWorldBox).toBe(bounds.world))).toBe(true);
    expect(bounds.currentWorldBox).toBeNull();
    instance.placement = UNPLACED;
    render(() => expect(bounds.currentWorldBox).toBeNull());
    expect(packed).toMatchObject({ tested: 0, updates: 1 });
    expect(instance.bounds.world.isEmpty()).toBe(true);
    render();
    expect(packed).toMatchObject({ tested: 0, updates: 0 });
  });

  it('counts a box a different pass measured before the camera packed it', () => {
    const { mesh, instance, packed, render } = sceneWithBox();
    const box = new THREE.Box3();
    render(() => expect(packed.updates).toBe(1));
    mesh.position.x = 8;
    mesh.updateMatrixWorld();
    instance.worldBox(box);
    expect(box.min.x).toBe(7.5);
    expect(render(() => expect(packed.updates).toBe(1))).toBe(false);
    expect(render(() => expect(packed.updates).toBe(0))).toBe(false);
  });

  it('keeps each settled shadow when two viewports see disjoint light volumes', () => {
    const { scene, camera, mesh, render } = sceneWithBox();
    const right = camera.clone();
    right.position.x = 24;
    right.updateMatrixWorld();
    const lights = [camera, right].map((view) => {
      const light = new THREE.PointLight(0xffffff, 1, 4);
      light.castShadow = true;
      light.position.set(view.position.x, 0, 1);
      light.userData = positionalShadowUserData({ normalBias: 1, qualityRadius: 1 });
      scene.add(light);
      return light;
    });
    const atlas = () => new ViewportShadowAtlas({ size: 1024, quadrantShadows: [16, 16, 4, 4] });
    const leftAtlas = atlas();
    const rightAtlas = atlas();
    const updates = new PositionalUpdates();
    let frame = 0;
    function draw(view: THREE.Camera, target: ViewportShadowAtlas) {
      render(() => {
        fitScenePositionalShadows(sceneLights(scene), view, target, frame * 16);
        expect(target.ownerCount).toBe(1);
        updates.select(lights, scene, view, frame, false);
      }, view);
      const counts = { redraws: updates.redraws, reused: updates.reused };
      updates.completePass(true);
      return counts;
    }
    function pair() {
      frame++;
      return [draw(camera, leftAtlas), draw(right, rightAtlas)];
    }
    const cached = { redraws: 0, reused: 1 };
    const dirty = { redraws: 1, reused: 0 };
    try {
      pair();
      pair();
      expect(pair()).toEqual([cached, cached]);
      for (const view of [right, camera]) {
        expect(pair()).toEqual([cached, cached]);
        mesh.position.x = view.position.x;
        expect(pair()).toEqual([dirty, dirty]);
        pair();
        pair();
        expect(pair()).toEqual([cached, cached]);
        for (const offset of [0.1, 0.2, 0.3]) {
          mesh.position.x = view.position.x + offset;
          expect(pair()).toEqual(view === right ? [cached, dirty] : [dirty, cached]);
        }
        pair();
        expect(pair()).toEqual([cached, cached]);
      }
    } finally {
      leftAtlas.dispose();
      rightAtlas.dispose();
    }
  });

  it('uses the authored custom box until the override is cleared', () => {
    const { mesh, instance, render } = sceneWithBox();
    mesh.position.x = 4;
    expect(render()).toBe(false);
    instance.customAabb = { position: { x: -4, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } };
    expect(render()).toBe(true);
    instance.customAabb = null;
    expect(render()).toBe(false);
  });

  it('skips a point box until an edit gives it a positive side', () => {
    const { mesh, instance, packed, render } = sceneWithBox();
    mesh.position.x = 4;
    const position = { x: -4, y: 0, z: 0 };
    instance.customAabb = { position, size: { x: 0, y: 0, z: 0 } };
    expect(render()).toBe(false);
    expect(packed).toMatchObject({ tested: 0, inside: 0 });
    instance.extraCullMargin = 0.25;
    expect(render()).toBe(true);
    instance.extraCullMargin = 0;
    expect(render()).toBe(false);
    expect(packed).toMatchObject({ tested: 0, inside: 0, updates: 1 });
    expect(render()).toBe(false);
    expect(packed.updates).toBe(0);
    instance.customAabb = { position, size: { x: 0, y: 0.2, z: 0 } };
    expect(render()).toBe(true);
    expect(packed).toMatchObject({ tested: 1, inside: 1, updates: 1 });
  });

  it('only falls back to the mesh while its own bounds are missing', () => {
    const { instance, mesh, camera, render } = sceneWithBox();
    const shadow = cameraFrustum(camera, new CasterVolume());
    const position = { x: 0.1, y: 0, z: 0 };
    for (const side of [0, -1]) {
      instance.customAabb = { position, size: { x: side, y: side, z: side } };
      expect(render(() => expect(mesh.intersectsFrustum(shadow)).toBe(false))).toBe(false);
    }
    const placement = instance.placement;
    instance.placement = UNPLACED;
    expect(render()).toBe(true);
    instance.placement = placement;
    expect(render()).toBe(false);
    instance.customAabb = null;
    expect(render(() => expect(mesh.intersectsFrustum(shadow)).toBe(true))).toBe(true);
    instance.placement = livePlacement({ current: mesh }, { current: null });
    expect(render()).toBe(true);
  });

  it('tests the grown size before rounding the endpoints of a custom box', () => {
    const { instance, render } = sceneWithBox();
    instance.customAabb = { position: { x: 0.3, y: 0.3, z: 0.3 }, size: { x: -1, y: -1, z: -1 } };
    instance.extraCullMargin = 0.5;
    expect(instance.isIndexed).toBe(false);
    expect(render()).toBe(false);
    instance.extraCullMargin = 0.51;
    expect(render()).toBe(true);
  });

  it('invalidates the old shadow once when a moving caster loses its surface', () => {
    const { scene, mesh, instance, render } = sceneWithBox();
    const volume = new THREE.Box3(new THREE.Vector3(-2, -2, -2), new THREE.Vector3(2, 2, 2));
    const changes = new CasterChanges();
    const casters = new SceneCasters();
    let frame = 0;
    function check(touches: boolean) {
      render(() => {
        const since = changes.revision;
        changes.update(casters.collect(scene), volume, ++frame);
        expect(changes.touches(volume, mesh.layers.mask, since)).toBe(touches);
      });
    }
    check(true);
    check(false);
    instance.customAabb = { position: { x: 0.1, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };
    check(true);
    mesh.position.x = 0.2;
    check(false);
    instance.extraCullMargin = 0.1;
    check(true);
    check(false);
  });

  it('includes the extra cull margin until the margin is reset', () => {
    const { mesh, instance, render } = sceneWithBox();
    mesh.position.x = 4;
    expect(render()).toBe(false);
    instance.extraCullMargin = 3;
    expect(render()).toBe(true);
    instance.extraCullMargin = 0;
    expect(render()).toBe(false);
  });

  it('leaves an occluded mesh out of the colour pass', () => {
    const { instance, render } = sceneWithBox();
    expect(render()).toBe(true);
    instance.isOccluded = true;
    expect(render()).toBe(false);
    instance.isOccluded = false;
    expect(render()).toBe(true);
  });

  it('leaves a mesh outside its visibility range out of the colour pass', () => {
    const { instance, render } = sceneWithBox();
    expect(render()).toBe(true);
    instance.isVisible = false;
    expect(render()).toBe(false);
    instance.isVisible = true;
    expect(render()).toBe(true);
  });

  it('keeps an unindexed mesh out of both views during the unculled opening frame', () => {
    const { scene, mesh, instance, camera, render } = sceneWithBox();
    const other = camera.clone();
    const restore = uncullEveryObject(scene);
    const draws = () => [drawsColour(mesh), castsFrom(mesh), castsSunShadowFrom(mesh)];
    instance.customAabb = { position: { x: 0.1, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };
    try {
      for (const view of [camera, other]) {
        expect(render(() => expect(draws()).toEqual([false, false, false]), view)).toBe(true);
      }
      instance.extraCullMargin = 0.5;
      expect(render(() => expect(draws()).toEqual([true, true, true]))).toBe(true);
    } finally {
      restore();
    }
    expect(render()).toBe(true);
  });

  it('retains a SHADOWS_ONLY caster box for the current view without drawing colour', () => {
    const { mesh, instance, render } = sceneWithBox();
    expect(render()).toBe(true);
    applyShadowCasting(mesh, rangedShadowCastingEffects(ShadowCastingSetting.SHADOWS_ONLY, instance));
    expect(render(() => expect(measuredCasterBox(mesh)).toBe(instance.bounds.world))).toBe(false);
    expect(measuredCasterBox(mesh)).toBeNull();
  });

  it('keeps a shadow for an unrelated tree edit and invalidates it when the cull margin changes', () => {
    const { scene, instance, render } = sceneWithBox();
    instance.customAabb = { position: { x: 4, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } };
    instance.extraCullMargin = 1;
    // Only the margin of the custom box reaches this light.
    const volume = new THREE.Box3(new THREE.Vector3(3, -1, -1), new THREE.Vector3(3.5, 1, 1));
    const changes = new CasterChanges();
    const casters = new SceneCasters();
    let frame = 0;
    const check = (dirty: boolean) => {
      const since = changes.revision;
      changes.update(casters.collect(scene), volume, ++frame);
      expect(changes.touches(volume, 1, since)).toBe(dirty);
    };
    render(() => check(true));
    render(() => {
      // Editing after the camera scan forces the shadow pass to walk the changed tree.
      scene.add(new THREE.Group());
      check(false);
    });
    render(() => check(false));
    check(false);
    instance.extraCullMargin = 0;
    render(() => check(true));
    render(() => check(false));
  });

  it('keeps off-camera casters, including exits and returns across the light boundary', () => {
    const { scene, mesh, parent, render } = sceneWithBox();
    const changes = new CasterChanges();
    const casters = new SceneCasters();
    let frame = 0;
    const volume = new THREE.Box3(new THREE.Vector3(4, -1, -1), new THREE.Vector3(6, 1, 1));
    const light = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    light.position.set(5, 0, 5);
    light.updateMatrixWorld();
    const shadow = new CasterVolume();
    cameraFrustum(light, shadow);
    const draw = (changed: boolean) =>
      render(() => {
        expect(measuredCasterBox(mesh)).toBeInstanceOf(THREE.Box3);
        const since = changes.revision;
        changes.update(casters.collect(scene), volume, ++frame);
        expect(changes.touches(volume, 1, since)).toBe(changed);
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
