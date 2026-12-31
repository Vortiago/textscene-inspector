import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CanvasTextureBinding, GODOT_CANVAS_TEXTURE_STATE } from '../../../shaders/canvas/canvasTexture';
import { transpileCanvasItem } from '../../../shaders/canvas/transpileCanvas';
import { quadBatchGeometry } from '../../../shaders/canvas/canvasRect';
import { batchRecordsOf, WHITE } from '../../../shaders/canvas/canvasInstance';
import { createCanvasFrameSteps, runCanvasFrame } from '../../world2D/canvasFrameSequence';
import { joinBatches } from './canvasBatching';
import { cpuOnlyRenderer } from '../../frameProfile/frameProfile.testkit';
import type { BatchMember } from './batchMember';
import { drawableLocalBox, type Drawable } from '../../../shaders/pipeline/drawable';
import { DEFAULT_CANVAS_SHADER } from '../../../godot/rendering/defaultCanvasShader';

const RENDERER = cpuOnlyRenderer();

const sprite = new THREE.DataTexture(new Uint8Array(4), 1, 1);
const NO_MATERIAL = {};

/** A renderer as the batching reads it: one render list, and one program for every material. */
function fakeRenderer() {
  type Item = { object: THREE.Object3D; geometry: THREE.BufferGeometry; material: THREE.Material };
  const list = { transparent: [] as Item[], sort() {} };
  const program = {};
  const gl = {
    renderLists: { get: () => list },
    properties: {
      get: (material: THREE.Material) => ({ currentProgram: program, __version: material.version }),
    },
  } as unknown as THREE.WebGLRenderer;
  /** One render inside a frame: three lists the objects with their geometry now and sorts. */
  const draw = (objects: THREE.Mesh[]) => {
    const drawn = gl.renderLists.get(new THREE.Scene(), 0) as unknown as typeof list;
    drawn.transparent = objects.map((object) => ({
      object,
      geometry: object.geometry,
      material: object.material as THREE.Material,
    }));
    drawn.sort();
    return [...drawn.transparent];
  };
  /** One canvas frame: `inner` draws, then the frame draws `objects`. */
  const render = (objects: THREE.Mesh[], inner = () => {}) => {
    let listed: Item[] = [];
    runCanvasFrame(RENDERER, createCanvasFrameSteps(), new THREE.Scene(), () => {
      inner();
      listed = draw(objects);
    });
    return listed;
  };
  return { gl, render, draw };
}

/** A member of one record, whose first float is `mark`. */
function memberOf(mark = 0): BatchMember {
  const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
  new CanvasTextureBinding(draw).bind(sprite, GODOT_CANVAS_TEXTURE_STATE);
  const record = new ArrayBuffer(128);
  new Float32Array(record)[0] = mark;
  const object = new THREE.Mesh(quadBatchGeometry([record]), draw.material);
  const canvas = { canvasModulate: WHITE, usesLinearColors: false, snapsVerticesToPixel: false };
  return { object, draw, material: NO_MATERIAL, canvas, lighting: () => null };
}

/** The first float of each record `geometry` draws. */
function marksOf(geometry: THREE.BufferGeometry): number[] {
  const { floats } = batchRecordsOf(geometry);
  return Array.from(floats.array as Float32Array).filter((_, lane) => lane % floats.stride === 0);
}

describe('joinBatches', () => {
  it("draws a run as one draw of every member's records from the next frame on, through the first member", () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(), memberOf()];
    members.forEach((member) => joinBatches(gl, member));
    const objects = members.map(({ object }) => object);

    const first = render(objects);
    const next = render(objects);

    expect([
      first.length,
      next.length,
      next[0]!.object,
      (next[0]!.geometry as THREE.InstancedBufferGeometry).instanceCount,
    ]).toEqual([2, 1, objects[0], 2]);
  });

  it("gives the first member its own geometry back after the frame's draw", () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(), memberOf()];
    members.forEach((member) => joinBatches(gl, member));
    const own = members[0]!.object.geometry;

    render(members.map(({ object }) => object));
    render(members.map(({ object }) => object));

    expect(members[0]!.object.geometry).toBe(own);
  });

  it('keeps the box of the first member while it draws its batch, which a CanvasGroup measures', () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(), memberOf()];
    members.forEach((member) => joinBatches(gl, member));
    const first = members[0]!.object;
    first.geometry.boundingBox = new THREE.Box3(new THREE.Vector3(1, 2, 0), new THREE.Vector3(3, 4, 0));
    const objects = members.map(({ object }) => object);
    render(objects);
    let measured: THREE.Box3 | null = null;

    render(objects, () => (measured = drawableLocalBox(first as Drawable).clone()));

    expect(measured).toEqual(first.geometry.boundingBox);
  });

  it("draws the first member's records alone when its run breaks, as three uploaded the batch for it", () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(), memberOf()];
    members.forEach((member) => joinBatches(gl, member));
    render(members.map(({ object }) => object));

    const [alone] = render([members[0]!.object]);

    expect((alone!.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(1);
  });

  it("draws a grown run from its members' own records, while the first member draws the old batch", () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(1), memberOf(2), memberOf(3)];
    members.forEach((member) => joinBatches(gl, member));
    const objects = members.map(({ object }) => object);
    render(objects.slice(0, 2));
    render(objects.slice(0, 2));
    render(objects);

    const [batch] = render(objects);

    expect(marksOf(batch!.geometry)).toEqual([1, 2, 3]);
  });

  it("draws its members' own records after a frame drawn inside another", () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(1), memberOf(2)];
    members.forEach((member) => joinBatches(gl, member));
    const objects = members.map(({ object }) => object);
    render(objects);
    render(objects);

    const [batch] = render(objects, () =>
      runCanvasFrame(RENDERER, createCanvasFrameSteps(), new THREE.Scene(), () => {})
    );

    expect(marksOf(batch!.geometry)).toEqual([1, 2]);
  });

  it('keeps a batch through a canvas frame that draws none of its members', () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(), memberOf()];
    members.forEach((member) => joinBatches(gl, member));
    const objects = members.map(({ object }) => object);
    render(objects);
    const [batched] = render(objects);

    render([]);
    const [again] = render(objects);

    expect(again!.geometry).toBe(batched!.geometry);
  });

  it('draws apart a later run of a batched member in the same frame, so a member is in one batch', () => {
    const { gl, render, draw } = fakeRenderer();
    const members = [memberOf(), memberOf(), memberOf()];
    members.forEach((member) => joinBatches(gl, member));
    const objects = members.map(({ object }) => object);
    let inner: unknown[] = [];
    const frame = () => render(objects.slice(0, 2), () => (inner = draw(objects.slice(1))));
    frame();
    frame();

    const outer = frame();

    expect([inner.length, outer.length]).toEqual([1, 2]);
  });

  it('draws a member alone once it leaves', () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(), memberOf()];
    const leave = members.map((member) => joinBatches(gl, member));
    render(members.map(({ object }) => object));

    leave[1]!();

    expect(render(members.map(({ object }) => object)).map(({ object }) => object)).toEqual(
      members.map(({ object }) => object)
    );
  });
});
