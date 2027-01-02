import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { repeatedDrawOf } from '../pipeline/repeats/repeatedDraw';
import { UniformRanges } from '../uniforms/uniformBlock';
import { sceneLights } from './directional/lightLists';
import { SplitSunLight } from './directional/splitSun';
import { AtlasAreaShadow, type AreaShadowLight } from './positional/atlasAreaShadow';
import { AtlasOmniShadow } from './positional/atlasOmniShadow';
import { positionalShadowUserData } from './positional/declaration';
import { fitScenePositionalShadows } from './positional/fitScenePositionalShadows';
import { holdPositionalShadowAtlas, releasePositionalShadowAtlas } from './positional/shadowAtlasTarget';
import { ViewportShadowAtlas, type PositionalLight } from './positional/viewportShadowAtlas';
import { boxes } from './shadowList.testkit';
import { ShadowRecords } from './shadowRecords';
import { ShadowViews } from './shadowViews';

function area(): AreaShadowLight {
  const light = new THREE.RectAreaLight() as AreaShadowLight;
  light.shadow = new AtlasAreaShadow();
  light.shadow.range = 5;
  light.shadow.size.set(2, 1);
  return light;
}

function positional(light: PositionalLight, dual = false, casters = boxes()) {
  const atlas = new ViewportShadowAtlas({ size: 1024, quadrantShadows: [16, 16, 4, 4] });
  const main = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  main.position.z = 10;
  main.updateMatrixWorld();
  holdPositionalShadowAtlas(main, 4096);
  onTestFinished(() => {
    atlas.dispose();
    releasePositionalShadowAtlas(main);
  });
  light.castShadow = true;
  light.userData = positionalShadowUserData({ normalBias: 1, qualityRadius: 2, isDualParaboloid: dual });
  const scene = new THREE.Scene().add(light, ...casters);
  scene.updateMatrixWorld();
  fitScenePositionalShadows(sceneLights(scene, main), main, atlas, 16, false);
  const views = new ShadowViews();
  const records = new ShadowRecords(new UniformRanges(256));
  expect(views.prepare([light], scene, main, casters, 800, false, records)).toBe(true);
  return { views, records, casters };
}

describe('ShadowViews', () => {
  it.each([1, 2, 4])('draws an independent list in each of %i sun splits', (count) => {
    const sun = new SplitSunLight();
    onTestFinished(() => sun.dispose());
    const { shadow } = sun;
    shadow.setSplits(count, { x: 0, y: 0, width: 1024, height: 1024 });
    const frusta = Array.from({ length: count }, (_, slot) => {
      const camera = shadow.getCamera(slot);
      camera.right = 2 + slot;
      camera.updateProjectionMatrix();
      return new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
    });
    shadow.placeSplitFrusta(frusta);
    const casters = boxes(3);
    casters[2]!.position.x = 3;
    const scene = new THREE.Scene().add(...casters);
    scene.updateMatrixWorld();
    const views = new ShadowViews();
    const records = new ShadowRecords(new UniformRanges(256));
    expect(views.prepare([sun], scene, new THREE.Camera(), casters, 800, false, records)).toBe(true);
    expect(views.active).toHaveLength(count);
    for (let slot = 0; slot < count; slot++) {
      const list = views.list(shadow.getCamera(slot), 0)!;
      expect(list.draws).toHaveLength(1);
      expect(repeatedDrawOf(list.draws[0]!.geometry)!.members).toEqual(slot ? casters : casters.slice(0, 2));
    }
    views.clear();
    expect(views.active).toHaveLength(0);
    expect(views.list(shadow.getCamera(0), 0)!.draws).toHaveLength(0);
  });

  it.each([
    [
      'spot',
      () => {
        const light = new THREE.SpotLight(0xffffff, 1, 6);
        light.target.position.z = -1;
        light.target.updateMatrixWorld();
        return light;
      },
    ],
    ['area', area],
  ] as const)('draws one run in the %s slot', (_, make) => {
    const light = make();
    const { views, casters } = positional(light);
    const list = views.list(light.shadow.camera, 0)!;
    expect(list.draws).toHaveLength(1);
    expect(repeatedDrawOf(list.draws[0]!.geometry)!.members).toEqual(casters);
  });

  it('uses each cube face direction even though three reuses one camera', () => {
    const casters = boxes(12);
    const axes = ['x', 'y', 'z'] as const;
    casters.forEach((mesh, index) => {
      mesh.position.set(0, 0, 0);
      mesh.position[axes[Math.floor(index / 4)]!] = index % 4 < 2 ? 4 : -4;
    });
    const light = new THREE.PointLight(0xffffff, 1, 8);
    const { views, records } = positional(light, false, casters);
    expect(views.active).toHaveLength(6);
    for (let face = 0; face < 6; face++) {
      const list = views.list(light.shadow.camera, face)!;
      expect(list.draws).toHaveLength(1);
      expect(repeatedDrawOf(list.draws[0]!.geometry)!.members).toEqual(casters.slice(face * 2, face * 2 + 2));
    }
    expect(records.extra).toBe(6);
  });

  it('builds a run for each side of an omni with dual paraboloid shadows', () => {
    const casters = boxes(4);
    for (const box of casters.slice(2)) box.position.z = 4;
    const light = new THREE.PointLight(0xffffff, 1, 8);
    const { views } = positional(light, true, casters);
    const halves = (light.shadow as AtlasOmniShadow).halfLights!;
    expect(views.active).toHaveLength(2);
    const members = halves.map((half) => {
      const list = views.list(half.shadow.camera, 0)!;
      expect(list.draws).toHaveLength(1);
      return repeatedDrawOf(list.draws[0]!.geometry)!.members.map((member) => member.id);
    });
    const ids = casters.map((caster) => caster.id);
    expect(members).toEqual([ids.slice(0, 2), ids.slice(2)]);
  });

  it('leaves a foreign light with its original shadow path', () => {
    const records = new ShadowRecords(new UniformRanges(256));
    expect(
      new ShadowViews().prepare(
        [new THREE.DirectionalLight()],
        new THREE.Scene(),
        new THREE.Camera(),
        boxes(),
        800,
        false,
        records
      )
    ).toBe(false);
  });
});
