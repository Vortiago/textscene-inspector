import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import { castsShadowUserData } from '../../pipeline/castsShadow.js';
import { sceneLights } from '../directional/lightLists.js';
import { shadowCameraMask, type PositionalCasterVolume } from '../casterVolume.js';
import { installMaskHost, withMask } from '../shadowPassHooks.testkit.js';
import { AtlasAreaShadow, type AreaShadowLight } from './atlasAreaShadow.js';
import { positionalShadowUserData } from './declaration.js';
import { fitScenePositionalShadows } from './fitScenePositionalShadows.js';
import { PositionalUpdates } from './positionalUpdates.js';
import { ViewportShadowAtlas, type PositionalLight } from './viewportShadowAtlas.js';

const atlases: ViewportShadowAtlas[] = [];

function viewport(size = 1024): ViewportShadowAtlas {
  const atlas = new ViewportShadowAtlas({ size, quadrantShadows: [16, 16, 4, 4] });
  atlases.push(atlas);
  return atlas;
}

afterEach(() => {
  for (const atlas of atlases) atlas.dispose();
  atlases.length = 0;
});

function cast<T extends PositionalLight>(light: T, dual = false): T {
  light.castShadow = true;
  light.userData = positionalShadowUserData({ normalBias: 1, qualityRadius: 2, isDualParaboloid: dual });
  return light;
}

const omni = (dual = false) => cast(new THREE.PointLight(0xffffff, 1, 4), dual);
const spot = () => cast(new THREE.SpotLight(0xffffff, 1, 6));

function area(): AreaShadowLight {
  const light = new THREE.RectAreaLight() as AreaShadowLight;
  light.shadow = new AtlasAreaShadow();
  light.shadow.range = 5;
  light.shadow.size.set(2, 1);
  return cast(light);
}

function stage(...lights: PositionalLight[]) {
  const scene = new THREE.Scene();
  const view = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  view.position.z = 10;
  const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  caster.castShadow = true;
  caster.position.z = -2;
  scene.add(caster, ...lights);
  const updates = new PositionalUpdates();
  const first = viewport();
  let frame = 0;
  const copies: THREE.Box2[] = [];
  let read = false;

  function render(atlas = first, camera: THREE.Camera = view, next = true, success = true, tighter = true) {
    if (next) frame++;
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    fitScenePositionalShadows(sceneLights(scene, camera), camera, atlas, frame * 16, tighter);
    const visible = lights.filter((light) => light.visible && light.castShadow && light.parent);
    const selected = updates.select(visible, scene, camera, frame, read);
    const copy = updates.colourCopy();
    if (copy) copies.push(copy.clone());
    const draws = selected.map((light) => light.id);
    const clearsWhole = updates.clearsWhole;
    updates.completePass(success);
    return { draws, clearsWhole };
  }

  function settle() {
    render();
    render();
    expect(render().draws).toEqual([]);
  }

  return {
    scene,
    view,
    caster,
    render,
    atlas: first,
    settle,
    copies,
    updates,
    readColour: (value: boolean) => {
      read = value;
    },
  };
}

describe('positional shadow slots', () => {
  it.each([omni(), omni(true), spot(), area()])(
    'fills missing colour once on the first raw read and keeps it when the reader leaves, case %#',
    (light) => {
      const { render, settle, readColour } = stage(light);
      settle();
      readColour(true);
      expect(render().draws).toEqual([light.id]);
      expect(render().draws).toEqual([]);
      readColour(false);
      expect(render().draws).toEqual([]);
      readColour(true);
      expect(render().draws).toEqual([]);
    }
  );

  it('requests one copy for a partial Dual Paraboloid refill with a hidden neighbour', () => {
    const lamp = omni(true);
    const hidden = spot();
    const { render, settle, readColour, copies } = stage(lamp, hidden);
    settle();
    hidden.visible = false;
    readColour(true);
    expect(render()).toEqual({ draws: [lamp.id], clearsWhole: false });
    expect(copies).toHaveLength(1);
    // The depth-only pass cleared even the texels outside the two lights' slots.
    expect(copies[0]!.min.toArray()).toEqual([0, 0]);
    expect(copies[0]!.max.toArray()).toEqual([1023, 1023]);
    readColour(false);
    render();
    readColour(true);
    expect(render().draws).toEqual([]);
    expect(copies).toHaveLength(1);
  });

  it('counts the first raw read as a redraw and the next as a reuse', () => {
    const lamp = spot();
    const { scene, view, settle, updates } = stage(lamp);
    settle();
    updates.select([lamp], scene, view, 4, true);
    expect([updates.redraws, updates.reused]).toEqual([1, 0]);
    updates.completePass(true);
    updates.select([lamp], scene, view, 5, true);
    expect([updates.redraws, updates.reused]).toEqual([0, 1]);
    updates.completePass(true);
  });

  it('copies only the cube’s two slots when no light cleared the atlas', () => {
    const lamp = omni();
    const { render, settle, atlas, readColour, copies } = stage(lamp);
    settle();
    readColour(true);
    expect(render()).toEqual({ draws: [lamp.id], clearsWhole: false });
    const { x, y, size } = atlas.slot(lamp)!;
    expect(copies).toHaveLength(1);
    expect(copies[0]!.min.toArray()).toEqual([x, y]);
    expect(copies[0]!.max.toArray()).toEqual([x + 2 * size - 1, y + size - 1]);
  });

  it('keeps a cube with updates off out of the spot’s clear and colour refill', () => {
    const cube = omni();
    const cone = spot();
    const { scene, view, atlas, updates, settle, readColour } = stage(cube, cone);
    readColour(true);
    settle();
    cube.shadow.autoUpdate = false;
    const bias = cube.shadow.bias;
    cube.shadow.bias += 0.01;
    cone.shadow.bias += 0.01;
    const lights = [cube, cone];
    expect(updates.select(lights, scene, view, 4, false).map((light) => light.id)).toEqual([cone.id]);
    expect(updates.clearsWhole).toBe(false);
    expect([updates.redraws, updates.reused]).toEqual([1, 0]);
    updates.completePass(true);
    cube.shadow.autoUpdate = true;
    cube.shadow.bias = bias;
    const draws = updates.select(lights, scene, view, 5, true);
    const { x, y, size } = atlas.slot(cone)!;
    expect(atlas.slot(cube)!.paraboloidStep?.[1]).toBe(1);
    expect(draws.map((light) => light.id)).toEqual([cone.id]);
    const copy = updates.colourCopy()!;
    expect(copy.min.toArray()).toEqual([x, y]);
    expect(copy.max.toArray()).toEqual([x + size - 1, y + size - 1]);
    updates.completePass(true);
    cube.shadow.autoUpdate = false;
    cube.shadow.needsUpdate = true;
    expect(updates.select(lights, scene, view, 6, true)).toContain(cube);
    updates.completePass(true);
  });

  it.each([spot(), omni(), omni(true)])('limits a partial refill to the changed map, case %#', (moved) => {
    const fixed = spot();
    const { render, settle, readColour, copies, atlas } = stage(fixed, moved);
    readColour(true);
    settle();
    readColour(false);
    moved.position.x++;
    settle();
    readColour(true);
    expect(render()).toEqual({ draws: [moved.id], clearsWhole: false });
    const { x, y, size, paraboloidStep } = atlas.slot(moved)!;
    expect(copies).toHaveLength(1);
    expect(copies[0]!.min.toArray()).toEqual([x, y]);
    expect(copies[0]!.max.toArray()).toEqual([x + (paraboloidStep ? 2 : 1) * size - 1, y + size - 1]);
    expect(render().draws).toEqual([]);
  });

  it('includes the second half when the changed omni pair wraps to the next row', () => {
    const moved = omni(true);
    const fixed = spot();
    const atlas = new ViewportShadowAtlas({ size: 1024, quadrantShadows: [4, 0, 0, 0] });
    atlases.push(atlas);
    const { render, readColour, copies } = stage(moved, fixed);
    readColour(true);
    render(atlas);
    render(atlas);
    expect(render(atlas).draws).toEqual([]);
    expect(atlas.slot(moved)?.paraboloidStep).toEqual([-1, 1]);
    readColour(false);
    fixed.visible = false;
    moved.position.x++;
    expect(render(atlas).draws).toEqual([moved.id]);
    readColour(true);
    render(atlas);
    expect(copies).toHaveLength(1);
    expect(copies[0]!.min.toArray()).toEqual([0, 0]);
    expect(copies[0]!.max.toArray()).toEqual([511, 511]);
  });

  it('does not copy when a full redraw replaces the atlas', () => {
    const { render, settle, readColour, copies } = stage(spot(), omni());
    settle();
    readColour(true);
    expect(render().clearsWhole).toBe(true);
    expect(copies).toHaveLength(0);
  });

  it('retries a failed colour draw before reusing a slot', () => {
    const light = omni();
    const { render, settle, readColour, copies } = stage(light);
    settle();
    readColour(true);
    expect(render(undefined, undefined, true, false).draws).toEqual([light.id]);
    expect(render().draws).toEqual([light.id]);
    settle();
    expect(copies).toHaveLength(2);
  });

  it('fills every missing raw depth on the first read even when the kept maps span more than 512 faces', () => {
    const lights = Array.from({ length: 86 }, () => omni());
    const atlas = new ViewportShadowAtlas({ size: 4096, quadrantShadows: [256, 256, 256, 256] });
    atlases.push(atlas);
    const { render, readColour } = stage(...lights);
    for (let frame = 0; frame < 4; frame++) render(atlas);
    expect(render(atlas).draws).toEqual([]);
    readColour(true);
    expect(render(atlas).draws).toEqual(lights.map((light) => light.id));
    expect(render(atlas).draws).toEqual([]);
  });

  it.each([omni(), omni(true), spot(), area()])(
    'keeps a settled map when only the view moves, case %#',
    (light) => {
      const { view, render } = stage(light);
      expect(render().draws).toEqual([light.id]);
      expect(render().draws).toEqual([light.id]);
      view.position.x = 1;
      view.lookAt(0, 0, 0);
      expect(render().draws).toEqual([]);
      light.position.y += 1;
      expect(render().draws).toEqual([light.id]);
      expect(render().draws).toEqual([light.id]);
      expect(render().draws).toEqual([]);
    }
  );

  it('separates light pairing from caster layers and invalidates a changed mask', () => {
    const cone = spot();
    cone.userData = positionalShadowUserData({
      normalBias: 1,
      qualityRadius: 1,
      cullMask: 2,
      casterMask: 2,
    });
    const { caster, render, settle } = stage(cone);
    settle();
    caster.position.x++;
    expect(render().draws).toEqual([]);
    caster.layers.set(1);
    expect(render().draws).toEqual([cone.id]);
    settle();
    caster.layers.set(0);
    expect(render().draws).toEqual([cone.id]);
    settle();
    cone.userData = positionalShadowUserData({
      normalBias: 1,
      qualityRadius: 1,
      cullMask: 2,
      casterMask: 1,
    });
    expect(render().draws).toEqual([cone.id]);
  });

  it.each([omni(true), spot(), area()])(
    'draws the casters both the camera and shadow_caster_mask show, case %#',
    (lamp) => {
      installMaskHost(onTestFinished);
      Object.assign(
        lamp.userData,
        positionalShadowUserData({ normalBias: 1, qualityRadius: 1, casterMask: 6 })
      );
      const { caster, render, view } = stage(lamp);
      withMask(view, 3);
      render();
      const { shadow } = lamp as THREE.SpotLight;
      const half = (shadow as unknown as { halfLights?: THREE.SpotLight[] | null }).halfLights?.[0];
      const drawn = half?.shadow ?? shadow;
      const volume = drawn.getFrustum() as PositionalCasterVolume;
      volume.tight = null;
      volume.planes.forEach((plane) => plane.setComponents(0, 0, 0, 1));
      const masked = [1, 2, 4].map((layers) => {
        caster.userData.layers = layers;
        return volume.intersectsObject(caster);
      });
      expect(masked).toEqual([false, true, false]);
      expect([shadowCameraMask(drawn.camera), drawn.camera.layers.mask]).toEqual([2, 1]);
    }
  );

  it('draws a map again for a camera mask that shows other casters, as a fresh frame would', () => {
    installMaskHost(onTestFinished);
    const lamp = spot();
    const { render, view, settle } = stage(lamp);
    withMask(view, 3);
    settle();
    lamp.userData.layers = 3;
    expect(render().draws).toEqual([]);
    withMask(view, 2);
    expect(render().draws).toEqual([lamp.id]);
    expect(render().draws).toEqual([]);
  });

  it('reads the camera mask last drawn into the slot even if a nested view wrote it', () => {
    installMaskHost(onTestFinished);
    const lamp = spot();
    const { render, view, settle, updates, scene } = stage(lamp);
    withMask(view, 3);
    settle();
    const nested = new PositionalUpdates(updates);
    withMask(view, 1);
    expect(nested.select([lamp], scene, view, 4, false)).toEqual([lamp]);
    nested.completePass(true);
    withMask(view, 3);
    expect(render().draws).toEqual([lamp.id]);
    expect(render().draws).toEqual([]);
  });

  it('keeps a settled slot across render depths until the shadow map type changes', () => {
    const lamp = spot();
    const { view, updates, scene, render } = stage(lamp);
    render();
    const other = new PositionalUpdates(updates);
    const draws = (pass: PositionalUpdates, frame: number, type: THREE.ShadowMapType) => {
      const lights = [...pass.select([lamp], scene, view, frame, false, type)];
      pass.completePass(true);
      return lights;
    };
    expect(draws(updates, 2, THREE.PCFShadowMap)).toEqual([lamp]);
    expect(draws(other, 3, THREE.PCFShadowMap)).toEqual([]);
    expect(draws(updates, 4, THREE.BasicShadowMap)).toEqual([lamp]);
    expect(draws(other, 5, THREE.BasicShadowMap)).toEqual([]);
  });

  it('never publishes a map while two cameras write the same slot', () => {
    const lamp = spot();
    const { view, scene, updates, settle } = stage(lamp);
    settle();
    const nested = new PositionalUpdates(updates);
    const draws = updates.select([lamp], scene, view, 4, false, THREE.BasicShadowMap);
    expect(draws).toEqual([lamp]);
    expect(nested.select([lamp], scene, view, 4, false, THREE.BasicShadowMap)).toEqual([lamp]);
    nested.completePass(true);
    expect(draws).toEqual([lamp]);
    updates.completePass(true);
    expect(updates.select([lamp], scene, view, 5, false, THREE.BasicShadowMap)).toEqual([lamp]);
    updates.completePass(true);
  });

  it('draws a map again for a caster that moves to other layers', () => {
    installMaskHost(onTestFinished);
    const lamp = spot();
    const { caster, render, view, settle } = stage(lamp);
    withMask(view, 3);
    settle();
    caster.userData.layers = 2;
    expect(render().draws).toEqual([lamp.id]);
  });

  it('leaves the slot of a light off the camera mask intact', () => {
    installMaskHost(onTestFinished);
    const lamp = spot();
    const { render, view, settle } = stage(lamp);
    withMask(view, 1);
    settle();
    withMask(view, 2);
    expect(render().draws).toEqual([]);
    withMask(view, 1);
    expect(render().draws).toEqual([]);
  });

  it('admits only whole shadow maps into the 512-view budget and retries the rest', () => {
    const cubes = Array.from({ length: 86 }, () => omni());
    const dual = omni(true);
    const visible = cubes.slice(0, 85).map((light) => light.id);
    const atlas = new ViewportShadowAtlas({ size: 4096, quadrantShadows: [256, 256, 256, 256] });
    atlases.push(atlas);
    const { render } = stage(...cubes, dual);
    // 85 complete cubes leave room for the two halves, but never a partial cube.
    expect(render(atlas).draws).toEqual([...visible, dual.id]);
    expect(render(atlas).draws).toEqual([...visible, dual.id]);
    expect(render(atlas).draws).toEqual([cubes[85]!.id]);
    expect(render(atlas).draws).toEqual([cubes[85]!.id]);
    expect(render(atlas).draws).toEqual([]);
  });

  it('restores the raw depth of a previous frame even when 85 cubes take this frame’s budget', () => {
    const cubes = Array.from({ length: 86 }, () => omni());
    const atlas = new ViewportShadowAtlas({ size: 4096, quadrantShadows: [256, 256, 256, 256] });
    atlases.push(atlas);
    const { render, caster, readColour, copies, updates } = stage(...cubes);
    for (let frame = 0; frame < 4; frame++) render(atlas);
    expect(render(atlas).draws).toEqual([]);

    readColour(true);
    caster.position.x += 0.05;
    const { draws, clearsWhole } = render(atlas);
    expect(draws).toEqual(cubes.slice(0, 85).map((light) => light.id));
    expect(clearsWhole).toBe(false);
    expect(updates.reused).toBe(0);
    expect(copies).toHaveLength(1);
    caster.position.x += 0.05;
    render(atlas);
    expect(copies).toHaveLength(1);
  });

  it('changes spot angle, range, shadow bias and mode independently of colour and energy', () => {
    const cone = spot();
    const bulb = omni();
    const { render, settle } = stage(cone, bulb);
    settle();
    cone.color.set(0xff0000);
    bulb.intensity++;
    expect(render().draws).toEqual([]);
    cone.angle /= 2;
    expect(render()).toEqual({ draws: [cone.id], clearsWhole: false });
    settle();
    bulb.distance++;
    expect(render().draws).toEqual([bulb.id]);
    settle();
    cone.shadow.bias += 0.001;
    expect(render().draws).toEqual([cone.id]);
    settle();
    cast(bulb, true);
    expect(render().draws).toEqual([bulb.id]);
  });

  it('leaves a hidden light’s slot intact while drawing its neighbour', () => {
    const a = omni();
    const b = spot();
    const { render, settle } = stage(a, b);
    settle();
    a.visible = false;
    b.rotation.y += 0.1;
    expect(render()).toEqual({ draws: [b.id], clearsWhole: false });
    settle();
    a.visible = true;
    expect(render().draws).toEqual([a.id]);
  });

  it('invalidates only lights at the old and new ends of a move', () => {
    const a = omni();
    const middle = omni();
    const b = omni();
    a.position.x = -9;
    b.position.x = 9;
    const { caster, render, settle } = stage(a, middle, b);
    caster.position.x = -9;
    settle();
    caster.position.x = -8;
    expect(render().draws).toEqual([a.id]);
    settle();
    caster.position.x = 9;
    expect(render().draws).toEqual([a.id, b.id]);
    settle();
    caster.position.x = 20;
    expect(render().draws).toEqual([b.id]);
    settle();
    caster.position.x = 25;
    expect(render().draws).toEqual([]);
  });

  it('detects removal, addition and visibility through a parent', () => {
    const light = spot();
    const { caster, render, scene, settle } = stage(light);
    const group = new THREE.Group();
    group.add(caster);
    scene.add(group);
    settle();
    scene.remove(group);
    expect(render().draws).toEqual([light.id]);
    settle();
    scene.add(group);
    expect(render().draws).toEqual([light.id]);
    settle();
    group.visible = false;
    expect(render().draws).toEqual([light.id]);
    settle();
    group.visible = true;
    expect(render().draws).toEqual([light.id]);
  });

  it('sees both cast-mode changes and a surface ceasing to draw shadows', () => {
    const light = omni();
    const { caster, render, settle } = stage(light);
    settle();
    caster.castShadow = false;
    expect(render().draws).toEqual([light.id]);
    settle();
    caster.castShadow = true;
    expect(render().draws).toEqual([light.id]);
    settle();
    caster.material.shadowSide = THREE.DoubleSide;
    expect(render().draws).toEqual([light.id]);
    settle();
    caster.material.userData = castsShadowUserData(false);
    expect(render().draws).toEqual([light.id]);
    settle();
    caster.position.x++;
    expect(render().draws).toEqual([]);
  });

  it('keeps a missed change pending when the box grazes the view but the light sphere misses', () => {
    const light = omni();
    const { view, render, settle } = stage(light);
    settle();
    light.position.x = 16;
    expect(render().draws).toEqual([]);
    expect(render().draws).toEqual([]);
    view.position.x = 10;
    expect(render().draws).toEqual([light.id]);
    expect(render().draws).toEqual([light.id]);
    expect(render().draws).toEqual([]);
  });

  it('culls a caster outside the camera for one draw, then admits it to the complete spot map', () => {
    const light = spot();
    light.position.z = 2;
    const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    camera.position.z = 10;
    const { caster, render } = stage(light);
    caster.position.x = 4;
    const acceptsCaster = (tighter = true) => {
      expect(render(undefined, camera, true, true, tighter).draws).toEqual([light.id]);
      light.shadow.updateMatrices(light);
      return light.shadow.getFrustum().intersectsObject(caster);
    };
    expect(acceptsCaster()).toBe(false);
    expect(acceptsCaster()).toBe(true);
    caster.position.y++;
    expect(acceptsCaster(false)).toBe(true);
  });

  it('retains two viewport maps and refreshes both once after the next edit', () => {
    const light = spot();
    const { caster, render } = stage(light);
    const other = viewport(512);
    expect(render().draws).toEqual([light.id]);
    const first = light.shadow.map;
    expect(render(other, undefined, false).draws).toEqual([light.id]);
    expect(light.shadow.map).not.toBe(first);
    expect(render().draws).toEqual([light.id]);
    expect(light.shadow.map).toBe(first);
    expect(render(other, undefined, false).draws).toEqual([]);
    expect(render().draws).toEqual([]);
    caster.position.x++;
    expect(render().draws).toEqual([light.id]);
    expect(render(other, undefined, false).draws).toEqual([light.id]);
    expect(render().draws).toEqual([]);
    expect(render(other, undefined, false).draws).toEqual([]);
    expect(render(viewport()).draws).toEqual([light.id]);
  });

  it('redraws a settled map after another viewport used its target', () => {
    const main = stage(spot());
    const root = viewport(4096);
    main.render(root);
    main.render(root);
    expect(main.render(root).draws).toEqual([]);
    const light = spot();
    const first = stage(light);
    const sub = viewport(2048);
    first.render(sub);
    first.render(sub);
    expect(first.render(sub).draws).toEqual([]);
    const other = spot();
    stage(other).render(viewport(2048));
    expect(other.shadow.map).toBe(light.shadow.map);
    expect(first.render(sub).draws).toEqual([light.id]);
    expect(first.render(sub).draws).toEqual([]);
    expect(main.render(root).draws).toEqual([]);
  });

  it('retains separate clean maps again after a large viewport leaves', () => {
    const main = stage(spot());
    const root = viewport(4096);
    main.render(root);
    const first = stage(spot());
    const second = stage(spot());
    const a = viewport(2048);
    const b = viewport(1024);
    for (let tick = 0; tick < 3; tick++) {
      first.render(a);
      second.render(b);
    }
    root.dispose();
    first.render(a);
    second.render(b);
    expect(first.render(a).draws).toEqual([]);
    expect(second.render(b).draws).toEqual([]);
  });

  it('retries a draw which failed partway through the full map', () => {
    const light = spot();
    const { render } = stage(light);
    render();
    expect(render(undefined, undefined, true, false).draws).toEqual([light.id]);
    expect(render().draws).toEqual([light.id]);
    expect(render().draws).toEqual([light.id]);
    expect(render().draws).toEqual([]);
  });
});
