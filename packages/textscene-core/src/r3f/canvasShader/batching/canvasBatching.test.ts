import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CANVAS_SHADER } from '../../../shaders/canvas/defaultCanvasShader';
import { CanvasTextureBinding, GODOT_CANVAS_TEXTURE_STATE } from '../../../shaders/canvas/canvasTexture';
import { transpileCanvasItem } from '../../../shaders/canvas/transpileCanvas';
import { quadBatchGeometry } from '../../../shaders/canvas/canvasRect';
import { WHITE } from '../../../shaders/canvas/canvasInstance';
import { createCanvasFrameSteps, runCanvasFrame } from '../../world2D/canvasFrameSequence';
import { joinBatches } from './canvasBatching';
import type { BatchMember } from './batchMember';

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
  /** One canvas frame: three lists the objects with their geometry now, then sorts the list. */
  const render = (objects: THREE.Mesh[]) => {
    const scene = new THREE.Scene();
    const drawn = gl.renderLists.get(scene, 0) as unknown as typeof list;
    runCanvasFrame(createCanvasFrameSteps(), scene, () => {
      drawn.transparent = objects.map((object) => ({
        object,
        geometry: object.geometry,
        material: object.material as THREE.Material,
      }));
      drawn.sort();
    });
    return drawn.transparent;
  };
  return { gl, render };
}

function memberOf(): BatchMember {
  const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
  new CanvasTextureBinding(draw).bind(sprite, GODOT_CANVAS_TEXTURE_STATE);
  const object = new THREE.Mesh(quadBatchGeometry([new ArrayBuffer(128)]), draw.material);
  const canvas = { canvasModulate: WHITE, usesLinearColors: false };
  return { object, draw, material: NO_MATERIAL, canvas, lighting: () => null };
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

  it("draws the first member's records alone when its run breaks, as three uploaded the batch for it", () => {
    const { gl, render } = fakeRenderer();
    const members = [memberOf(), memberOf()];
    members.forEach((member) => joinBatches(gl, member));
    render(members.map(({ object }) => object));

    const [alone] = render([members[0]!.object]);

    expect((alone!.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(1);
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
