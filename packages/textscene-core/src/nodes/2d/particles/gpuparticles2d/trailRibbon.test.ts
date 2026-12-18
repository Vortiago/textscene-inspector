import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PARTICLE_COLOR_OFFSET, PARTICLE_CUSTOM_OFFSET } from '../../../shared/particles3d/particleBuffer';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
} from '../../../../shaders/spatial/meshAttributes';
import { CanvasTrails, trailRibbon } from './trailRibbon';
import type { ParticlesFlipbook } from '../../../../r3f/particlesFlipbook';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';

const components = (geometry: ReturnType<typeof trailRibbon>, name: string) =>
  Array.from(geometry.getAttribute(name).array);

describe('trailRibbon', () => {
  const ribbon = trailRibbon(4, 2, 2);

  it('puts two vertices at y 0 on each of `sections * subdivisions + 1` rows (`gpu_particles_2d.cpp:625-640`)', () => {
    expect(components(ribbon, 'position')).toEqual([
      -2, 0, 0, 2, 0, 0, -2, 0, 0, 2, 0, 0, -2, 0, 0, 2, 0, 0, -2, 0, 0, 2, 0, 0, -2, 0, 0, 2, 0, 0,
    ]);
  });

  it("runs Godot's V down the rows, which three holds turned up", () => {
    expect(components(ribbon, 'uv')).toEqual([
      0, 1, 1, 1, 0, 0.75, 1, 0.75, 0, 0.5, 1, 0.5, 0, 0.25, 1, 0.25, 0, 0, 1, 0,
    ]);
  });

  it('binds each row to its section and the next, blended down the subdivisions', () => {
    const bones = components(ribbon, VERTEX_STAGE_BONES_ATTRIBUTE);
    const weights = components(ribbon, VERTEX_STAGE_WEIGHTS_ATTRIBUTE);
    expect(bones.slice(0, 4)).toEqual([0, 1, 0, 0]);
    expect(weights.slice(0, 4)).toEqual([1, 0, 0, 0]);
    expect(bones.slice(8, 12)).toEqual([0, 1, 0, 0]);
    expect(weights.slice(8, 12)).toEqual([Math.fround(32767 / 65535), Math.fround(32767 / 65535), 0, 0]);
    expect(bones.slice(32, 36)).toEqual([2, 2, 0, 0]);
  });

  it('stores each weight as the unorm16 the vertex stage reads (`rendering_server.cpp:846`)', () => {
    const weights = components(trailRibbon(4, 1, 4), VERTEX_STAGE_WEIGHTS_ATTRIBUTE);
    expect(weights.slice(8, 10)).toEqual([Math.fround(49151 / 65535), Math.fround(16383 / 65535)]);
  });

  it('joins each row to the one before with two triangles', () => {
    expect(Array.from(ribbon.getIndex()!.array).slice(0, 6)).toEqual([0, 1, 2, 1, 3, 2]);
    expect(ribbon.getIndex()!.count).toBe(4 * 6);
  });
});

/** A particle row at `x` with colour `red` and custom z `frame`. */
function sectionRow(x: number, red: number, frame = 0): Float32Array {
  const row = new Float32Array(PARTICLE_INSTANCE_FLOATS);
  row.set([1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0]);
  row.set([red, 1, 1, 1], PARTICLE_COLOR_OFFSET);
  row[PARTICLE_CUSTOM_OFFSET + 2] = frame;
  return row;
}

function copiesOf(rows: Float32Array[]): Float32Array {
  const copies = new Float32Array(rows.length * PARTICLE_INSTANCE_FLOATS);
  rows.forEach((row, index) => copies.set(row, index * PARTICLE_INSTANCE_FLOATS));
  return copies;
}

/** The trails of `copies`, written once. */
function canvasTrailsGeometry(
  ribbon: THREE.BufferGeometry,
  copies: Float32Array,
  sections: number,
  flipbook: ParticlesFlipbook | null
): THREE.BufferGeometry {
  const particles = copies.length / (sections * PARTICLE_INSTANCE_FLOATS);
  const trails = new CanvasTrails(ribbon, particles, sections, flipbook);
  trails.write(copies);
  return trails.geometry;
}

describe('CanvasTrails', () => {
  const ribbon = trailRibbon(2, 2, 1);

  it('places each row through its sections and blends their colours (`canvas.glsl:211-245`)', () => {
    const copies = copiesOf([sectionRow(0, 1), sectionRow(10, 0.5), sectionRow(20, 0)]);
    const trails = canvasTrailsGeometry(ribbon, copies, 3, null);
    const positions = Array.from(trails.getAttribute('position').array);
    expect(positions.slice(0, 6)).toEqual([-1, -0, 0, 1, -0, 0]);
    expect(positions.slice(12, 18)).toEqual([19, -0, 0, 21, -0, 0]);
    const colours = Array.from(trails.getAttribute('color').array);
    expect(colours.slice(8, 12)).toEqual([0.5, 1, 1, 1]);
  });

  it("turns Godot's y down into the world's y up", () => {
    const tilted = sectionRow(0, 1);
    tilted.set([1, 0, 0, 0, 1, 1, 0, 5], 0);
    const trails = canvasTrailsGeometry(ribbon, copiesOf([tilted, tilted, tilted]), 3, null);
    expect(Array.from(trails.getAttribute('position').array).slice(0, 3)).toEqual([-1, -4, 0]);
  });

  it("shrinks each trail to the flipbook cell of its head's custom z", () => {
    const copies = copiesOf([sectionRow(0, 1, 0.5), sectionRow(0, 1), sectionRow(0, 1)]);
    const trails = canvasTrailsGeometry(ribbon, copies, 3, { hFrames: 2, vFrames: 1, loop: false });
    expect(Array.from(trails.getAttribute('position').array).slice(0, 3)).toEqual([-0.5, -0, 0]);
    expect(Array.from(trails.getAttribute('uv').array).slice(0, 4)).toEqual([0.5, 1, 1, 1]);
  });

  it('places the same ribbons again in place for new rows', () => {
    const trails = new CanvasTrails(ribbon, 1, 3, { hFrames: 2, vFrames: 1, loop: false });
    trails.write(copiesOf([sectionRow(0, 1, 0.5), sectionRow(10, 1), sectionRow(20, 1)]));
    const { geometry } = trails;
    trails.write(copiesOf([sectionRow(5, 1), sectionRow(10, 1), sectionRow(20, 1)]));
    expect(trails.geometry).toBe(geometry);
    expect(Array.from(geometry.getAttribute('position').array).slice(0, 3)).toEqual([2, -0, 0]);
    expect(Array.from(geometry.getAttribute('uv').array).slice(0, 2)).toEqual([0, 1]);
  });

  it('draws nothing for no particle (edge case)', () => {
    expect(canvasTrailsGeometry(ribbon, new Float32Array(0), 3, null).getAttribute('position').count).toBe(0);
  });
});
