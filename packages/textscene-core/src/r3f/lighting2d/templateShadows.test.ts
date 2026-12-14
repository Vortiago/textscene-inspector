// @vitest-environment happy-dom
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasShadowAtlas } from '../../shaders/canvas/canvasShadowAtlas';
import type { PointLightTerm } from './CanvasLight2D';
import type { CanvasLightDeclaration } from './itemLightList';
import type { ShadowedLight } from './lightRows';
import type { ShadowCaster } from './shadowCasterRegistry';
import { TemplateShadows } from './templateShadows';
import { SHADOW_ATLAS_KIT } from '../../shaders/canvas/shadowAtlasKit';
import * as frameProfile from '../frameProfile/frameProfile';

const LIT_DRAW = {};
const GL = { extensions: { has: () => true } } as unknown as THREE.WebGLRenderer;
const VIEW = { camera: new THREE.Camera(), size: { width: 100, height: 100 }, viewport: undefined };
const SHADOW = { matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, zFar: 10, yOffset: 0 };
const TERM = {
  shadow: { enabled: true, itemCullMask: 1, color: { r: 0, g: 0, b: 0, a: 1 }, filter: 0, filterSmooth: 0 },
} as PointLightTerm;

function pointAt(tx: number, rectX = 0): ShadowedLight {
  const onScreen = { a: 1, b: 0, c: 0, d: 1, tx, ty: 0 };
  const corner = { x: rectX, y: 0 };
  return { kind: 'point', onScreen, radius: 10, rect: [corner, corner, corner, corner], term: TERM };
}

function casterOf(): ShadowCaster {
  const edges = new Float32Array([0, 0, 1, 0]);
  return { edges, cullMode: 0, occluderLightMask: 1, object: new THREE.Object3D(), sdf: null };
}

function lightsOf(...lights: ShadowedLight[]): ReadonlyMap<number, CanvasLightDeclaration> {
  const declarations = new Map<number, CanvasLightDeclaration>();
  lights.forEach((light, ordinal) => {
    const rowSource = { shadowedLight: () => light } as unknown as CanvasLightDeclaration['rowSource'];
    declarations.set(ordinal, { rowSource } as CanvasLightDeclaration);
  });
  return declarations;
}

describe('TemplateShadows', () => {
  let drawPositional: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(CanvasShadowAtlas.prototype, 'drawing').mockImplementation((_gl, work) => work());
    vi.spyOn(CanvasShadowAtlas.prototype, 'setOccluders').mockImplementation(() => {});
    drawPositional = vi.spyOn(CanvasShadowAtlas.prototype, 'drawPositional').mockReturnValue(SHADOW);
  });

  function shadowsDrawn(): TemplateShadows {
    const shadows = new TemplateShadows();
    shadows.addLitDraw(LIT_DRAW, SHADOW_ATLAS_KIT);
    return shadows;
  }

  it('keeps the atlas of a still frame instead of drawing it again', () => {
    const shadows = shadowsDrawn();
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    expect(drawPositional).toHaveBeenCalledTimes(1);
    expect(shadows.rowOf(0)).not.toBeNull();
  });

  it('draws the atlas again when a light moves', () => {
    const shadows = shadowsDrawn();
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    shadows.draw(GL, VIEW, lightsOf(pointAt(6)), [], 256);
    expect(drawPositional).toHaveBeenCalledTimes(2);
  });

  it('checks a retained caster when the object, parent, camera, mask or visibility changes', () => {
    const shadows = shadowsDrawn();
    const lights = lightsOf(pointAt(5));
    const caster = casterOf();
    const parent = new THREE.Group();
    parent.add(caster.object);
    const camera = new THREE.OrthographicCamera(-50, 50, 50, -50);
    const view = { ...VIEW, camera };
    const render = () => shadows.draw(GL, view, lights, [caster], 256);
    for (const change of [
      () => {},
      () => (caster.object.position.x = 21),
      () => (parent.rotation.z = 0.5),
      () => {
        camera.position.x = 19;
        camera.updateMatrixWorld();
      },
      () => (caster.occluderLightMask = 2),
      () => (caster.cullMode = 1),
      () => (parent.visible = false),
      () => (parent.visible = true),
      () => (view.size = { width: 40, height: 40 }),
    ]) {
      const before = drawPositional.mock.calls.length;
      change();
      render();
      render();
      expect(drawPositional).toHaveBeenCalledTimes(before + 1);
    }
  });

  it('updates bounds before culling, including a caster moved while hidden', () => {
    const shadows = shadowsDrawn();
    const lights = lightsOf({
      kind: 'point',
      onScreen: { ...SHADOW.matrix, tx: 50, ty: 50 },
      radius: 10,
      term: TERM,
      rect: [
        { x: 45, y: 45 },
        { x: 55, y: 45 },
        { x: 55, y: 55 },
        { x: 45, y: 55 },
      ],
    });
    const caster = casterOf();
    const camera = new THREE.OrthographicCamera(-50, 50, 50, -50);
    const view = { ...VIEW, camera };
    const selected = () => {
      shadows.draw(GL, view, lights, [caster], 256);
      return drawPositional.mock.calls.at(-1)?.[4];
    };
    expect(selected()).toEqual([0]);
    caster.object.visible = false;
    expect(selected()).toEqual([]);
    caster.object.position.x = 15;
    caster.object.visible = true;
    expect(selected()).toEqual([]);
    caster.object.position.x = 0;
    expect(selected()).toEqual([0]);
  });

  it('tracks ordered geometry replacements and shorter and longer visible lists', () => {
    const shadows = shadowsDrawn();
    const lights = lightsOf(pointAt(5));
    const a = casterOf();
    const b = casterOf();
    const c = casterOf();
    for (const casters of [[a, b], [b, a], [b], [b, c], [b, c]]) shadows.draw(GL, VIEW, lights, casters, 256);
    expect(drawPositional).toHaveBeenCalledTimes(4);
  });

  it('retries the old light placement after an interrupted draw changed the same texture', () => {
    const shadows = shadowsDrawn();
    const first = lightsOf(pointAt(5));
    shadows.draw(GL, VIEW, first, [], 256);
    drawPositional.mockImplementationOnce(() => {
      throw new Error('interrupted');
    });
    expect(() => shadows.draw(GL, VIEW, lightsOf(pointAt(6)), [], 256)).toThrow('interrupted');
    shadows.draw(GL, VIEW, first, [], 256);
    expect(drawPositional).toHaveBeenCalledTimes(3);
  });

  it('keeps values of the last draw when a light reuses the same objects', () => {
    const shadows = shadowsDrawn();
    const position = { a: 1, b: 0, c: 0, d: 1, tx: 4, ty: 0 };
    const color = { ...TERM.shadow.color };
    const shadow = { ...TERM.shadow, color };
    const lamp = { ...pointAt(5), onScreen: position, term: { ...TERM, shadow } } as ShadowedLight;
    const lights = lightsOf(lamp);
    for (const change of [
      () => {},
      () => (position.tx += 1e-8),
      () => (color.r = 0.375),
      () => (shadow.filterSmooth = 1.5),
      () => (shadow.itemCullMask = 3),
    ]) {
      change();
      shadows.draw(GL, VIEW, lights, [], 256);
      shadows.draw(GL, VIEW, lights, [], 256);
    }
    expect(drawPositional).toHaveBeenCalledTimes(5);
  });

  it('tracks additions, removals and a change of light kind in reused shadow slots', () => {
    const directional = vi.spyOn(CanvasShadowAtlas.prototype, 'drawDirectional').mockReturnValue(SHADOW);
    const shadows = shadowsDrawn();
    const lamp = pointAt(0);
    const sun: ShadowedLight = {
      kind: 'directional',
      onScreen: lamp.onScreen,
      term: { ...TERM, kind: 'directional', maxDistance: 10 },
    };
    const draw = (...lights: ShadowedLight[]) => {
      const list = lightsOf(...lights);
      shadows.draw(GL, VIEW, list, [], 256);
      shadows.draw(GL, VIEW, list, [], 256);
    };
    draw(lamp);
    draw(sun);
    draw(sun, lamp);
    expect(shadows.rowOf(1)).not.toBeNull();
    draw(sun);
    expect(shadows.rowOf(1)).toBeNull();
    draw(sun, lamp);
    expect(drawPositional).toHaveBeenCalledTimes(3);
    expect(directional).toHaveBeenCalledTimes(4);
  });

  it('draws nothing while no lit draw reads the pass', () => {
    const shadows = new TemplateShadows();
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    expect(drawPositional).not.toHaveBeenCalled();
    expect(shadows.atlasRead.texture).toBeNull();
  });

  it('draws no atlas and binds none while a recording draws without shadows', () => {
    vi.spyOn(frameProfile, 'drawsWithout').mockReturnValue(true);
    const shadows = shadowsDrawn();
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    expect([drawPositional.mock.calls.length, shadows.rowOf(0), shadows.atlasRead.texture]).toEqual([
      0,
      null,
      null,
    ]);
  });

  it('times the atlas draw as its own step', () => {
    const steps: string[] = [];
    vi.spyOn(frameProfile, 'withFrameStep').mockImplementation((_gl, step, draw, arg) => {
      steps.push(`+${step}`);
      draw(arg);
      steps.push(`-${step}`);
    });
    shadowsDrawn().draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    expect(steps).toEqual(['+2D shadow atlas', '-2D shadow atlas']);
  });

  it("draws the atlas again when a light's rect moves with no other number", () => {
    const shadows = shadowsDrawn();
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    shadows.draw(GL, VIEW, lightsOf(pointAt(5, 40)), [], 256);
    expect(drawPositional).toHaveBeenCalledTimes(2);
  });

  it('frees the atlas and the quads once no lit draw reads the pass', () => {
    const shadows = shadowsDrawn();
    const disposeAtlas = vi.spyOn(CanvasShadowAtlas.prototype, 'dispose');
    const disposeQuads = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [casterOf()], 256);
    shadows.removeLitDraw(LIT_DRAW);
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [casterOf()], 256);
    expect([disposeAtlas.mock.calls.length, disposeQuads.mock.calls.length]).toEqual([1, 1]);
  });

  it('disposes the quads of a caster once it is gone', () => {
    const shadows = shadowsDrawn();
    const dispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [casterOf()], 256);
    shadows.draw(GL, VIEW, lightsOf(pointAt(5)), [], 256);
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
