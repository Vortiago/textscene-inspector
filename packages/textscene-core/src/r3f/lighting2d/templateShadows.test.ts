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

function lightsOf(light: ShadowedLight): ReadonlyMap<number, CanvasLightDeclaration> {
  const rowSource = { shadowedLight: () => light } as unknown as CanvasLightDeclaration['rowSource'];
  return new Map([[0, { rowSource } as CanvasLightDeclaration]]);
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
