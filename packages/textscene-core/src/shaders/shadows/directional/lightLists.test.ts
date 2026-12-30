import { afterEach, describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { directionalShadowUserData, type DirectionalShadowDeclaration } from './declaration';
import { setShadowPassHooks, shadowPassHooks } from '../shadowPassHooks';
import { attachSplitSun } from './splitSun';
import { declaredDirectionalLights, declaredLights, directionalLightLists, sceneLights } from './lightLists';

const DECLARATION: DirectionalShadowDeclaration = {
  maxDistance: 80,
  pancakeSize: 20,
  flattensNearCasters: true,
  fadeStart: 0.8,
  depthBias: -0.002,
  casterBias: 0,
  normalBias: 2,
  transmittanceBias: 0,
  filterRadius: 2,
  softShadowAngle: 0,
  drawsSoftShadow: false,
  splitCount: 1,
  splitOffsets: [0.1, 0.2, 0.5],
  blendSplits: false,
  sharesAtlas: true,
};

/** A declared, casting light, added to `parent`. */
function addDeclaredLight(
  parent: THREE.Object3D,
  overrides: Partial<DirectionalShadowDeclaration> = {}
): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight();
  light.castShadow = true;
  light.userData = directionalShadowUserData({ ...DECLARATION, ...overrides });
  parent.add(light);
  return light;
}

function listsOf(scene: THREE.Scene, atlasSide = 4096) {
  return directionalLightLists(declaredDirectionalLights(sceneLights(scene)), atlasSide);
}

describe('sceneLights', () => {
  it('refreshes a scene’s own list through reordering, visibility and a removed light', () => {
    const scene = new THREE.Scene();
    const first = addDeclaredLight(scene);
    const second = addDeclaredLight(scene);
    const lights = sceneLights(scene);
    scene.add(first);
    second.visible = false;
    expect(sceneLights(scene)).toBe(lights);
    expect(lights).toEqual([
      { light: second, isVisible: false, isVisibleInTree: false },
      { light: first, isVisible: true, isVisibleInTree: true },
    ]);
    expect(sceneLights(new THREE.Scene())).not.toBe(lights);
    first.removeFromParent();
    expect(sceneLights(scene)).toEqual([{ light: second, isVisible: false, isVisibleInTree: false }]);
  });

  it('lists every light in pre-order, as three visits them', () => {
    const scene = new THREE.Scene();
    const [first, nested, last] = [
      new THREE.DirectionalLight(),
      new THREE.SpotLight(),
      new THREE.PointLight(),
    ];
    const group = new THREE.Group();
    group.add(nested);
    scene.add(first, group, last, new THREE.Mesh());
    expect(sceneLights(scene).map(({ light }) => light)).toEqual([first, nested, last]);
  });

  it('marks a light under a hidden parent as one the render does not reach (edge case)', () => {
    const scene = new THREE.Scene();
    const parent = new THREE.Group();
    parent.visible = false;
    const hidden = new THREE.DirectionalLight();
    parent.add(hidden);
    const shown = new THREE.DirectionalLight();
    scene.add(parent, shown);
    expect(sceneLights(scene)).toEqual([
      { light: hidden, isVisible: false, isVisibleInTree: false },
      { light: shown, isVisible: true, isVisibleInTree: true },
    ]);
  });

  it('answers no light for a scene without one (error case)', () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(), new THREE.Group());
    expect(sceneLights(scene)).toEqual([]);
  });
});

describe('sceneLights through a camera', () => {
  const plainHooks = shadowPassHooks();
  afterEach(() => setShadowPassHooks(plainHooks));

  /** A host that keeps `cullMask` on the camera and `layers` on each light. */
  function useMasks(): void {
    setShadowPassHooks({
      ...plainHooks,
      layers: (object) => object.userData.layers ?? 1,
      cameraMask: (camera) => camera.userData.cullMask,
    });
  }

  function viewOf(cullMask: number): THREE.Camera {
    const camera = new THREE.Camera();
    camera.userData.cullMask = cullMask;
    return camera;
  }

  function lightOn(layers: number): THREE.DirectionalLight {
    const light = new THREE.DirectionalLight();
    light.userData.layers = layers;
    return light;
  }

  it('hides a light off the mask of the camera, and keeps it visible in the tree', () => {
    useMasks();
    const scene = new THREE.Scene().add(lightOn(1), lightOn(2));
    const [first, second] = sceneLights(scene, viewOf(2));
    expect([first!.isVisible, second!.isVisible]).toEqual([false, true]);
    expect([first!.isVisibleInTree, second!.isVisibleInTree]).toEqual([true, true]);
  });

  it('gives a split sun the layers of the light it shades for', () => {
    useMasks();
    const light = lightOn(2);
    attachSplitSun(light);
    const scene = new THREE.Scene().add(light);
    expect(sceneLights(scene, viewOf(2)).map(({ isVisible }) => isVisible)).toEqual([true, true]);
    expect(sceneLights(scene, viewOf(1)).map(({ isVisible }) => isVisible)).toEqual([false, false]);
  });

  it('draws every light in a host with no camera mask (edge case)', () => {
    const scene = new THREE.Scene().add(lightOn(2));
    expect(sceneLights(scene, viewOf(1))[0]!.isVisible).toBe(true);
  });

  it('keeps eight lights on the mask, whatever lights off it come first', () => {
    useMasks();
    const scene = new THREE.Scene();
    for (let index = 0; index < 8; index++) addDeclaredLight(scene).userData.layers = 2;
    const seen = addDeclaredLight(scene);
    const lights = declaredDirectionalLights(sceneLights(scene, viewOf(1)));
    expect([...directionalLightLists(lights, 4096).drawn]).toEqual([seen]);
  });
});

describe('declaredDirectionalLights', () => {
  it('reuses its entries and rereads changed declarations', () => {
    const scene = new THREE.Scene();
    const light = addDeclaredLight(scene);
    const declared = declaredDirectionalLights(sceneLights(scene));
    const saved = declared[0];
    light.userData = directionalShadowUserData({ ...DECLARATION, splitCount: 2 });
    expect(declaredDirectionalLights(sceneLights(scene))).toBe(declared);
    expect(declared[0]).toBe(saved);
    expect(declared[0]?.declaration.splitCount).toBe(2);
    light.userData = {};
    expect(declaredDirectionalLights(sceneLights(scene))).toEqual([]);
  });

  it('keeps the declared directional lights with their declarations', () => {
    const scene = new THREE.Scene();
    const light = addDeclaredLight(scene);
    expect(declaredDirectionalLights(sceneLights(scene))).toEqual([
      { light, declaration: DECLARATION, isVisible: true, isVisibleInTree: true },
    ]);
  });

  it('keeps a hidden declared light, so the fitter can release its sun (edge case)', () => {
    const scene = new THREE.Scene();
    const light = addDeclaredLight(scene);
    light.visible = false;
    expect(declaredDirectionalLights(sceneLights(scene)).map(({ isVisible }) => isVisible)).toEqual([false]);
  });

  it('leaves out an undeclared light and a light of another kind (error case)', () => {
    const scene = new THREE.Scene();
    const spot = new THREE.SpotLight();
    spot.userData = directionalShadowUserData(DECLARATION);
    scene.add(new THREE.DirectionalLight(), spot);
    expect(declaredDirectionalLights(sceneLights(scene))).toEqual([]);
  });
});

describe('declaredLights', () => {
  const isSpotLight = (light: THREE.Light): light is THREE.SpotLight =>
    (light as THREE.SpotLight).isSpotLight === true;
  const readName = (light: THREE.SpotLight) => (light.name === '' ? null : light.name);

  it('keeps the lights of the kind that made a declaration, in order', () => {
    const scene = new THREE.Scene();
    const [first, second] = [new THREE.SpotLight(), new THREE.SpotLight()];
    first.name = 'first';
    second.name = 'second';
    scene.add(first, second);
    expect(declaredLights(sceneLights(scene), isSpotLight, readName, [])).toEqual([
      { light: first, declaration: 'first', isVisible: true, isVisibleInTree: true },
      { light: second, declaration: 'second', isVisible: true, isVisibleInTree: true },
    ]);
  });

  it('keeps a hidden light with its visibility (edge case)', () => {
    const scene = new THREE.Scene();
    const light = new THREE.SpotLight();
    light.name = 'hidden';
    light.visible = false;
    scene.add(light);
    expect(declaredLights(sceneLights(scene), isSpotLight, readName, [])).toEqual([
      { light, declaration: 'hidden', isVisible: false, isVisibleInTree: false },
    ]);
  });

  it('leaves out a light of another kind and a light the reader declines (error case)', () => {
    const scene = new THREE.Scene();
    const point = new THREE.PointLight();
    point.name = 'point';
    scene.add(point, new THREE.SpotLight());
    expect(declaredLights(sceneLights(scene), isSpotLight, readName, [])).toEqual([]);
  });
});

describe('directionalLightLists', () => {
  it('keeps the atlas shares for another scene separate from a nested fit', () => {
    const outer = new THREE.Scene();
    const inner = new THREE.Scene();
    const first = addDeclaredLight(outer);
    const second = addDeclaredLight(inner);
    const outerLists = listsOf(outer);
    const firstRect = outerLists.shares.get(first);
    const innerLists = listsOf(inner);
    expect(innerLists.shares.has(second)).toBe(true);
    expect(outerLists.shares.has(first)).toBe(true);
    expect(listsOf(outer).shares.get(first)).toBe(firstRect);
  });

  it('moves the shares when two shadowed lights change order', () => {
    const scene = new THREE.Scene();
    const first = addDeclaredLight(scene);
    const second = addDeclaredLight(scene);
    expect(listsOf(scene).shares.get(first)?.x).toBe(0);
    scene.add(first);
    const { drawn, shares } = listsOf(scene);
    expect([...drawn]).toEqual([second, first]);
    expect([...shares.keys()]).toEqual([second, first]);
    expect(shares.get(first)?.x).toBe(2048);
  });

  it('resizes a share when only the second light starts or stops sharing', () => {
    const scene = new THREE.Scene();
    const first = addDeclaredLight(scene);
    const second = addDeclaredLight(scene, { sharesAtlas: false });
    expect(listsOf(scene).shares.get(first)?.width).toBe(4096);
    second.userData = directionalShadowUserData({ ...DECLARATION, sharesAtlas: true });
    const { shares } = listsOf(scene);
    expect(shares.get(first)?.width).toBe(2048);
    expect(shares.get(second)?.x).toBe(2048);
    second.userData = directionalShadowUserData({ ...DECLARATION, sharesAtlas: false });
    expect(listsOf(scene).shares.get(first)?.width).toBe(4096);
  });

  it('resizes the same light’s share after only the atlas side changes', () => {
    const scene = new THREE.Scene();
    const light = addDeclaredLight(scene);
    expect(listsOf(scene, 4096).shares.get(light)?.width).toBe(4096);
    expect(listsOf(scene, 1024).shares.get(light)?.width).toBe(1024);
  });

  it('gives the shadowed lights their shares in visible pre-order', () => {
    const scene = new THREE.Scene();
    const first = addDeclaredLight(scene);
    const group = new THREE.Group();
    const nested = addDeclaredLight(group);
    scene.add(group);
    const { shares } = listsOf(scene);
    expect(shares.get(first)).toEqual({ x: 0, y: 0, width: 2048, height: 4096 });
    expect(shares.get(nested)).toEqual({ x: 2048, y: 0, width: 2048, height: 4096 });
  });

  it.each([1024, 8192])('shares an atlas of side %s out as Godot does (light_storage.cpp:2577)', (side) => {
    const scene = new THREE.Scene();
    const [first, second, third] = [
      addDeclaredLight(scene),
      addDeclaredLight(scene),
      addDeclaredLight(scene),
    ];
    const { shares } = listsOf(scene, side);
    expect(shares.get(first)).toEqual({ x: 0, y: 0, width: side / 2, height: side / 2 });
    expect(shares.get(second)).toEqual({ x: side / 2, y: 0, width: side / 2, height: side / 2 });
    expect(shares.get(third)).toEqual({ x: 0, y: side / 2, width: side / 2, height: side / 2 });
  });

  it('names the first drawn light, and none for a scene without a declared light', () => {
    const scene = new THREE.Scene();
    expect(listsOf(scene).first).toBeNull();
    const first = addDeclaredLight(scene);
    addDeclaredLight(scene);
    expect(listsOf(scene).first).toBe(first);
  });

  it('draws the first eight visible lights, shadowed or not', () => {
    const scene = new THREE.Scene();
    const lights = Array.from({ length: 9 }, (_, index) =>
      addDeclaredLight(scene, { sharesAtlas: index > 0 })
    );
    const { drawn, shares } = listsOf(scene);
    expect([...drawn]).toEqual(lights.slice(0, 8));
    expect(shares.size).toBe(7);
    expect(shares.has(lights[8]!)).toBe(false);
  });

  it('draws a light that lights only the sky, and gives it no share', () => {
    const scene = new THREE.Scene();
    const skyOnly = addDeclaredLight(scene, { sharesAtlas: false });
    const light = addDeclaredLight(scene);
    const { drawn, shares } = listsOf(scene);
    expect(drawn.has(skyOnly)).toBe(true);
    expect(shares.has(skyOnly)).toBe(false);
    expect(shares.get(light)).toEqual({ x: 0, y: 0, width: 4096, height: 4096 });
  });

  it('counts a hidden light in neither list, so the ninth visible light is drawn (edge case)', () => {
    const scene = new THREE.Scene();
    const lights = Array.from({ length: 9 }, () => addDeclaredLight(scene));
    lights[0]!.visible = false;
    const { drawn, shares } = listsOf(scene);
    expect(drawn.has(lights[0]!)).toBe(false);
    expect(shares.has(lights[0]!)).toBe(false);
    expect(drawn.has(lights[8]!)).toBe(true);
  });

  it('counts a light whatever its layers, so every camera gets the same lists (edge case)', () => {
    const scene = new THREE.Scene();
    const otherLayer = addDeclaredLight(scene);
    otherLayer.layers.set(5);
    const hiddenByFitter = addDeclaredLight(scene);
    hiddenByFitter.layers.disableAll();
    const { shares } = listsOf(scene);
    expect(shares.get(otherLayer)).toEqual({ x: 0, y: 0, width: 2048, height: 4096 });
    expect(shares.get(hiddenByFitter)).toEqual({ x: 2048, y: 0, width: 2048, height: 4096 });
  });

  it('ignores an undeclared light (error case)', () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.DirectionalLight());
    const light = addDeclaredLight(scene);
    const { drawn, shares } = listsOf(scene);
    expect([...drawn]).toEqual([light]);
    expect(shares.get(light)?.width).toBe(4096);
  });
});
