// @vitest-environment happy-dom
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasSdf } from '../../shaders/canvas/canvasSdf';
import { sdfShape, type SdfOccluder } from '../../shaders/canvas/sdfShape';
import type { ShadowCaster } from './shadowCasterRegistry';
import { TemplateSdf } from './templateSdf';

const GL = { extensions: { has: () => true } } as unknown as THREE.WebGLRenderer;
const VIEW = { camera: new THREE.Camera(), size: { width: 100, height: 80 } };
const SETTINGS = { oversize: 1, scale: 1 };
const SQUARE = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 4 },
  { x: 0, y: 4 },
];

const newSdf = () => new CanvasSdf();

function casterAt(x: number, isCollider = true): ShadowCaster {
  const object = new THREE.Object3D();
  object.position.x = x;
  return {
    edges: new Float32Array(0),
    cullMode: 0,
    occluderLightMask: 1,
    object,
    sdf: isCollider ? sdfShape([SQUARE], true) : null,
  };
}

function readSdf(): TemplateSdf {
  const sdf = new TemplateSdf();
  sdf.addReader(new THREE.Object3D(), newSdf);
  return sdf;
}

describe('TemplateSdf', () => {
  let drawn: SdfOccluder[][];

  beforeEach(() => {
    vi.restoreAllMocks();
    drawn = [];
    vi.spyOn(CanvasSdf.prototype, 'draw').mockImplementation((_gl, _size, _settings, occluders) => {
      drawn.push(occluders.map(({ shape, onScreen }) => ({ shape, onScreen: { ...onScreen } })));
    });
  });

  it('draws no SDF and binds none while no item reads it', () => {
    const sdf = new TemplateSdf();
    sdf.draw(GL, VIEW, [casterAt(0)], SETTINGS);
    expect([drawn.length, sdf.texture]).toEqual([0, null]);
  });

  it('draws no SDF while every item that reads it is hidden', () => {
    const sdf = new TemplateSdf();
    const reader = new THREE.Object3D();
    reader.visible = false;
    sdf.addReader(reader, newSdf);
    sdf.draw(GL, VIEW, [casterAt(0)], SETTINGS);
    expect(drawn).toHaveLength(0);
  });

  it('draws the occluders with sdf_collision, and binds the SDF', () => {
    const sdf = readSdf();
    const collider = casterAt(0);
    sdf.draw(GL, VIEW, [collider, casterAt(10, false)], SETTINGS);
    expect(drawn.map((occluders) => occluders.map(({ shape }) => shape))).toEqual([[collider.sdf]]);
    expect(sdf.texture).not.toBeNull();
  });

  it('keeps the SDF of a still frame instead of drawing it again', () => {
    const sdf = readSdf();
    const casters = [casterAt(0)];
    sdf.draw(GL, VIEW, casters, SETTINGS);
    sdf.draw(GL, VIEW, casters, SETTINGS);
    expect(drawn).toHaveLength(1);
  });

  it('draws the SDF again when an occluder moves', () => {
    const sdf = readSdf();
    const caster = casterAt(0);
    sdf.draw(GL, VIEW, [caster], SETTINGS);
    caster.object.position.x = 3;
    caster.object.updateMatrix();
    sdf.draw(GL, VIEW, [caster], SETTINGS);
    expect(drawn).toHaveLength(2);
  });

  it('draws the SDF again when the settings change, and keeps the oversize the canvas data reads', () => {
    const sdf = readSdf();
    const casters = [casterAt(0)];
    sdf.draw(GL, VIEW, casters, SETTINGS);
    sdf.draw(GL, VIEW, casters, { oversize: 3, scale: 1 });
    expect([drawn.length, sdf.oversize]).toEqual([2, 3]);
  });

  it('draws a still frame again once a restored context forgets the SDF', () => {
    const sdf = readSdf();
    const casters = [casterAt(0)];
    sdf.draw(GL, VIEW, casters, SETTINGS);
    sdf.forget();
    sdf.draw(GL, VIEW, casters, SETTINGS);
    expect(drawn).toHaveLength(2);
  });

  it('draws the inputs it kept again once a draw of other inputs throws', () => {
    const sdf = readSdf();
    const casters = [casterAt(0)];
    sdf.draw(GL, VIEW, casters, SETTINGS);
    vi.mocked(CanvasSdf.prototype.draw).mockImplementationOnce(() => {
      throw new Error('context lost');
    });
    expect(() => sdf.draw(GL, VIEW, casters, { oversize: 3, scale: 1 })).toThrow('context lost');

    sdf.draw(GL, VIEW, casters, SETTINGS);

    expect(drawn).toHaveLength(2);
  });

  it('stops binding the SDF once its last reader goes', () => {
    const sdf = new TemplateSdf();
    const remove = sdf.addReader(new THREE.Object3D(), newSdf);
    sdf.draw(GL, VIEW, [casterAt(0)], SETTINGS);
    remove();
    sdf.draw(GL, VIEW, [casterAt(0)], SETTINGS);
    expect(sdf.texture).toBeNull();
  });
});
