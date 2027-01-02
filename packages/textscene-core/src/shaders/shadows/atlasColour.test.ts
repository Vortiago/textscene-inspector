import * as THREE from 'three';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLRenderList } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { describe, expect, it, onTestFinished } from 'vitest';
import { drawWithDebugSurfaces, setDebugReplacements } from '../pipeline/debugSurfaces.js';
import { ENGINE_DRAW_FLAG } from '../pipeline/engineDraw.js';
import { VolumetricFogProcess } from '../fog/volumetric/volumetricFogProcess.js';
import { transpileSpatial } from '../spatial/transpileSpatial.js';
import { AtlasColour, KeptAtlasColour } from './atlasColour.js';
import { declarePositionalShadow, declareSunShadow } from './declareGodotShadows.js';
import { attachSplitSun } from './directional/splitSun.js';
import { lightSizeUserData } from './lightSize.js';
import { adoptAtlasShadow } from './positional/adoptAtlasShadow.js';
import { AtlasAreaShadow, type AreaShadowLight } from './positional/atlasAreaShadow.js';
import { positionalShadowUserData } from './positional/declaration.js';
import { holdPositionalShadowAtlas, releasePositionalShadowAtlas } from './positional/shadowAtlasTarget.js';

const TRANSMIT = 'SSS_STRENGTH = 0.7; SSS_TRANSMITTANCE_DEPTH = 0.5;';

describe('retained atlas colour', () => {
  function hold() {
    const view = {};
    holdPositionalShadowAtlas(view, 512);
    onTestFinished(() => releasePositionalShadowAtlas(view));
    return view;
  }

  const first = { x: 128, y: 0, size: 64, paraboloidStep: null };
  const last = { x: 256, y: 256, size: 128, paraboloidStep: null };

  it('joins changes from successive depth passes and leaves the adjacent texels alone', () => {
    hold();
    const colour = new KeptAtlasColour();
    for (const slot of [first, last]) {
      colour.begin(false);
      colour.record(slot);
      colour.complete(true, false);
    }
    colour.begin(true);
    expect(colour.refill?.min.toArray()).toEqual([128, 0]);
    expect(colour.refill?.max.toArray()).toEqual([383, 383]);
    expect(colour.touches(first)).toBe(true);
    expect(colour.touches({ ...first, x: 64 })).toBe(false);
    colour.complete(true, false);
    expect(colour.refill).toBeNull();
  });

  it('keeps a failed depth clear until the colour pass succeeds', () => {
    hold();
    const colour = new KeptAtlasColour();
    colour.begin(false);
    colour.record(first);
    colour.complete(false, true);
    colour.begin(true);
    expect(colour.touches(last)).toBe(true);
    colour.complete(false, false);
    colour.begin(true);
    expect(colour.refill?.max.toArray()).toEqual([511, 511]);
    colour.complete(true, true);
    expect(colour.refill).toBeNull();
  });

  it('tests each square of a wrapped cube and leaves the intervening slots alone', () => {
    hold();
    const colour = new KeptAtlasColour();
    const cube = { x: 192, y: 0, size: 64, paraboloidStep: [-3, 1] as const };
    for (const [x, y, touches] of [
      [192, 0, true],
      [0, 64, true],
      [128, 0, false],
      [64, 64, false],
    ] as const) {
      colour.begin(false);
      colour.record({ ...first, x, y });
      colour.complete(true, false);
      colour.begin(true);
      expect(colour.touches(cube, true)).toBe(touches);
      colour.complete(true, false);
    }
  });

  it.each([true, false])('keeps nested depth writes that overlap a refill, outer reader %s', (reads) => {
    hold();
    const outer = new KeptAtlasColour();
    const nested = new KeptAtlasColour(outer);
    outer.begin(false);
    outer.record(first);
    outer.complete(true, false);
    outer.begin(reads);
    if (!reads) outer.record(last);
    nested.begin(!reads);
    if (reads) nested.record(last);
    else expect(nested.touches(first)).toBe(true);
    nested.complete(true, false);
    outer.complete(true, false);
    outer.begin(true);
    expect(outer.touches(last)).toBe(true);
    outer.complete(true, false);
    nested.begin(true);
    expect(nested.refill).toBeNull();
    nested.complete(true, false);
  });

  it('drops the old rectangle when a view shrinks its storage', () => {
    const view = hold();
    const colour = new KeptAtlasColour();
    colour.begin(false);
    colour.record(last);
    colour.complete(true, false);
    holdPositionalShadowAtlas(view, 128);
    colour.begin(true);
    expect(colour.refill).toBeNull();
  });
});

function surface(fragment = '', modes = '') {
  return transpileSpatial(`shader_type spatial; ${modes} void fragment() { ${fragment} }`).material;
}

function draw(material: THREE.Material) {
  const scene = new THREE.Scene();
  const list = new WebGLRenderList(new WebGLProperties());
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  scene.add(mesh);
  list.unshift(mesh, mesh.geometry, material, 0, 0, null);
  return { list, scene, mesh };
}

function sun(size: number, blur: number) {
  const light = new THREE.DirectionalLight();
  declareSunShadow(light, { shadow_enabled: true, light_angular_distance: size, shadow_blur: blur });
  return attachSplitSun(light);
}

function positional(light: THREE.PointLight | THREE.SpotLight, size: number, blur: number) {
  declarePositionalShadow(light, { shadow_enabled: true, light_size: size, shadow_blur: blur });
  Object.assign(light.userData, lightSizeUserData(size));
  const fitted = adoptAtlasShadow(light);
  fitted.shadow.place({
    x: 0,
    y: 0,
    size: 1,
    paraboloidStep: light instanceof THREE.PointLight ? [1, 0] : null,
  });
  return fitted;
}

function area(size: number, blur: number) {
  const light = new THREE.RectAreaLight() as AreaShadowLight;
  light.castShadow = true;
  light.shadow = new AtlasAreaShadow();
  light.shadow.place({ x: 0, y: 0, size: 1, paraboloidStep: null });
  light.userData = {
    ...lightSizeUserData(size),
    ...positionalShadowUserData({ normalBias: 1, qualityRadius: 2, blur }),
  };
  return light;
}

const omni = (size: number, blur: number) => positional(new THREE.PointLight(), size, blur);
const spot = (size: number, blur: number) => positional(new THREE.SpotLight(), size, blur);

describe.each([
  { name: 'sun', light: sun },
  { name: 'omni', light: omni },
  { name: 'spot', light: spot },
  { name: 'area', light: area },
])('atlas colour for $name', ({ light }) => {
  it.each([
    { size: 0, blur: 1, shader: '', reads: false },
    { size: 0.5, blur: 1, shader: '', reads: true },
    { size: 0, blur: 1, shader: TRANSMIT, reads: true },
    { size: 2, blur: 0, shader: '', reads: false },
    { size: 0, blur: 1, shader: 'SSS_STRENGTH = 0.7;', reads: false },
    { size: 0, blur: 1, shader: 'SSS_TRANSMITTANCE_DEPTH = 1.0;', reads: false },
  ])('size $size, blur $blur, fragment "$shader"', ({ size, blur, shader, reads }) => {
    const { scene, list } = draw(surface(shader));
    const colour = new AtlasColour();
    colour.select([light(size, blur)], scene, list);
    expect(colour.writesDirectionalColour).toBe(light === sun && reads);
    expect(colour.writesPositionalColour).toBe(light !== sun && reads);
  });

  it('ignores opacity zero and lights with no surface receiving shadows', () => {
    const lamp = light(1, 1);
    const colour = new AtlasColour();
    const { scene, list, mesh } = draw(surface(TRANSMIT));
    lamp.shadow.intensity = 0;
    colour.select([lamp], scene, list);
    expect(colour.writesDirectionalColour || colour.writesPositionalColour).toBe(false);
    lamp.shadow.intensity = 0.5;
    scene.overrideMaterial = surface('', 'render_mode shadows_disabled;');
    colour.select([lamp], scene, list);
    expect(colour.writesDirectionalColour || colour.writesPositionalColour).toBe(false);
    mesh.material.allowOverride = false;
    colour.select([lamp], scene, list);
    expect(colour.writesDirectionalColour || colour.writesPositionalColour).toBe(true);
    mesh.userData[ENGINE_DRAW_FLAG] = true;
    colour.select([lamp], scene, list);
    expect(colour.writesDirectionalColour || colour.writesPositionalColour).toBe(false);
  });

  it('starts reading raw depth above the shader’s opacity threshold', () => {
    const lamp = light(0, 1);
    const { list, scene } = draw(surface(TRANSMIT));
    const colour = new AtlasColour();
    lamp.shadow.intensity = 0.001;
    colour.select([lamp], scene, list);
    expect(colour.writesDirectionalColour || colour.writesPositionalColour).toBe(false);
    lamp.shadow.intensity = 0.0011;
    colour.select([lamp], scene, list);
    expect(colour.writesDirectionalColour || colour.writesPositionalColour).toBe(true);
  });
});

describe('atlas colour for a render', () => {
  it('reads what the debug replacement of an unshaded surface reads', () => {
    const { scene, list, mesh } = draw(surface('', 'render_mode unshaded;'));
    setDebugReplacements(mesh.material, () => ({ material: surface(''), dispose: () => {} }));
    const select = () => new AtlasColour().select([sun(0, 1)], scene, list);
    expect([select(), drawWithDebugSurfaces('lighting', select, undefined)]).toEqual([false, true]);
  });

  it('recognises the fog pass as a reader until it leaves the render list', () => {
    const fog = new VolumetricFogProcess();
    const pass = fog.createPass(() => {
      throw new Error('Reading the list must not run the fog');
    });
    try {
      const { scene, list } = draw(surface('', 'render_mode unshaded;'));
      const colour = new AtlasColour();
      const lights = [sun(0, 1), spot(0, 1)];
      scene.add(pass);
      scene.overrideMaterial = new THREE.MeshNormalMaterial();
      list.unshift(pass.mesh, pass.mesh.geometry, pass.mesh.material, 0, 0, null);
      expect(colour.select(lights, scene, list)).toBe(true);
      expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([true, true]);
      scene.remove(pass);
      list.opaque.shift();
      expect(colour.select(lights, scene, list)).toBe(false);
      expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([false, false]);
    } finally {
      pass.dispose();
      fog.dispose();
    }
  });

  it('uses the angle of the fitted shadow even before the declaration changes', () => {
    const { scene, list } = draw(surface());
    const split = sun(0, 1);
    const colour = new AtlasColour();
    colour.select([split], scene, list);
    expect(colour.writesDirectionalColour).toBe(false);
    split.shadow.softShadowAngle = 0.01;
    colour.select([split], scene, list);
    expect(colour.writesDirectionalColour).toBe(true);
  });

  it('keeps transmittance when a cloned surface replaces the original, until copied over', () => {
    const clone = surface(TRANSMIT).clone();
    const { scene, list } = draw(clone);
    const lights = [sun(0, 1), spot(0, 1)];
    const colour = new AtlasColour();
    colour.select(lights, scene, list);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([true, true]);
    clone.copy(surface());
    colour.select(lights, scene, list);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([false, false]);
  });

  it('does not carry reader state into an empty render or a pass without shadow lights', () => {
    const { scene, list, mesh } = draw(surface(TRANSMIT));
    const colour = new AtlasColour();
    colour.select([sun(0, 1), omni(0, 1)], scene, list);
    expect(colour.select([], scene, list)).toBe(true);
    expect(colour).toMatchObject({
      hasDirectional: false,
      writesDirectionalColour: false,
      hasPositional: false,
      writesPositionalColour: false,
    });
    scene.remove(mesh);
    list.init();
    expect(colour.select([], scene, list)).toBe(false);
  });

  it.each([
    ['forward_plus', true],
    ['mobile', true],
    ['gl_compatibility', false],
  ] as const)('reads the active %s template before compiling a program', (renderingMethod, reads) => {
    const shader = `shader_type spatial; void fragment() { ${TRANSMIT} }`;
    const { scene, list } = draw(transpileSpatial(shader, { renderingMethod }).material);
    const colour = new AtlasColour();
    colour.select([sun(0, 1), omni(0, 1)], scene, list);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([reads, reads]);
  });

  it('does not count a light whose mask admits no receiver', () => {
    const { scene, list } = draw(surface(TRANSMIT));
    const light = new THREE.SpotLight();
    positional(light, 1, 1);
    declarePositionalShadow(light, { shadow_enabled: true, light_cull_mask: 0 });
    const colour = new AtlasColour();
    colour.select([light], scene, list);
    expect(colour.writesPositionalColour).toBe(false);
  });

  it('picks the atlas with the soft shadow again for every draw', () => {
    const { scene, list } = draw(surface());
    const colour = new AtlasColour();
    colour.select([sun(0, 1), omni(1, 1)], scene, list);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([false, true]);
    colour.select([sun(1, 1), omni(0, 1)], scene, list);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([true, false]);
  });

  it('reads both atlases from a transparent surface, even with an opaque item first', () => {
    const { scene, list } = draw(surface('ALPHA = 0.5; ' + TRANSMIT));
    const opaque = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(opaque);
    list.unshift(opaque, opaque.geometry, opaque.material, 0, 0, null);
    const colour = new AtlasColour();
    colour.select([sun(0, 1), spot(0, 1)], scene, list);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([true, true]);
  });

  it('keeps both attachments for an unknown list and neither for an unshaded one', () => {
    const lights = [sun(1, 1), spot(1, 1)];
    const { scene, list } = draw(surface('', 'render_mode unshaded;'));
    const colour = new AtlasColour();
    colour.select(lights, scene, undefined);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([true, true]);
    colour.select(lights, scene, list);
    expect([colour.writesDirectionalColour, colour.writesPositionalColour]).toEqual([false, false]);
  });
});
