import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DrawnScene } from '../../shaders/spatial/drawnScene';
import type { DebugDrawRules } from './debugDrawRules';
import { emptyScene } from './emptiedScene';

/** A scene whose every list and texture is `LISTED`, so an emptied one shows by its absence. */
const LISTED = { isListed: true } as never;

const LISTS = {
  directionalLights: [LISTED],
  directionalShadowAtlas: LISTED,
  positionalLights: [LISTED],
  positionalShadowAtlas: LISTED,
  areaLightTextures: LISTED,
  lightProjectorAtlas: LISTED,
  reflectionProbes: LISTED,
  lightmaps: [LISTED],
  decals: LISTED,
  sky: LISTED,
  fog: LISTED,
  screenSpaceEffects: LISTED,
};

const drawnScene = (): DrawnScene =>
  ({
    ...LISTS,
    hasEnvironment: false,
    ambientLight: new THREE.Color(0.1, 0.2, 0.3),
    volumetricFog: LISTED,
  }) as unknown as DrawnScene;

function emptied(lists: DebugDrawRules['sceneLists']): DrawnScene {
  const scene = drawnScene();
  emptyScene(scene, lists);
  return scene;
}

/** The lists of `scene` that still hold something. */
const heldLists = (scene: DrawnScene): string[] =>
  Object.keys(LISTS).filter((name) => {
    const list = scene[name as keyof typeof LISTS];
    return list !== undefined && !(Array.isArray(list) && list.length === 0);
  });

describe('emptyScene', () => {
  it('leaves a whole scene as it is', () => {
    expect(emptied('whole')).toEqual(drawnScene());
  });

  it('empties the decals alone of an undecaled scene (renderer_scene_render_rd.cpp:1457-1462)', () => {
    expect(emptied('undecaled')).toEqual({ ...drawnScene(), decals: undefined });
  });

  it('empties every list of an unlit scene (renderer_scene_render_rd.cpp:1450-1455)', () => {
    expect(heldLists(emptied('unlit'))).toEqual([]);
  });

  it('lights an unlit scene by white ambient light (render_scene_data_rd.cpp:157-163)', () => {
    const { ambientLight, hasEnvironment } = emptied('unlit');
    expect(ambientLight.getHex()).toBe(0xffffff);
    expect(hasEnvironment).toBe(true);
  });

  it('keeps the volumetric fog of an unlit scene', () => {
    expect(emptied('unlit').volumetricFog).toBe(LISTED);
  });
});
