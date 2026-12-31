import * as THREE from 'three';
import { vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { POINT_CORNERS } from '../../../godot/rendering/emulatedPoints.js';
import { passMesh } from './passMesh.js';
import { MAX_COPY_REGIONS, TexelQuads } from './texelQuads.js';

const view = { width: 7, height: 5 };
const triangle = () => passMesh(vec4(1) as unknown as Node);
const box = new THREE.Box2(new THREE.Vector2(1, 0), new THREE.Vector2(4, 2));
const tile = new THREE.Box2(new THREE.Vector2(5, 4), new THREE.Vector2(7, 5));

function expectTexels({ x, y, z, w }: THREE.Vector4, box: THREE.Box2, { width, height } = view) {
  expect(((x + 1) * width) / 2).toBeCloseTo(box.min.x, 5);
  expect(((y + 1) * height) / 2).toBeCloseTo(box.min.y, 5);
  expect(((z + 1) * width) / 2).toBeCloseTo(box.max.x, 5);
  expect(((w + 1) * height) / 2).toBeCloseTo(box.max.y, 5);
}

it('covers each texel of each rectangle from the bottom of an odd-sized viewport', () => {
  const quads = new TexelQuads(triangle());
  expect(quads.cover(view, [box, tile]).drawRange.count).toBe(12);
  expectTexels(quads.bounds[0]!, box);
  expectTexels(quads.bounds[1]!, tile);
});

describe('reuse of the rectangle uniforms', () => {
  it('stops drawing regions a later dispatch no longer needs', () => {
    const quads = new TexelQuads(triangle());
    const both = quads.cover(view, [box, tile]);
    expect(both.drawRange.count).toBe(12);
    expect(quads.cover(view, [box])).toBe(both);
    expect(both.drawRange.count).toBe(6);
    expectTexels(quads.bounds[0]!, box);
    expect(quads.cover(view, []).drawRange.count).toBe(0);
  });

  it('moves a rectangle after a resize without replacing a bound uniform or a buffer', () => {
    const quads = new TexelQuads(triangle());
    const moved = box.clone();
    const tiles = quads.cover(view, [moved]);
    const first = quads.bounds[0]!;
    expectTexels(first, box);
    moved.translate(new THREE.Vector2(2, 3));
    const larger = { width: 15, height: 11 };
    expect(quads.cover(larger, [moved, tile])).toBe(tiles);
    expect(quads.bounds[0]).toBe(first);
    expectTexels(first, moved, larger);
    expect(tiles.getAttribute('position')).toBeUndefined();
  });
});

it('covers the whole target again when a copy needs more rectangles than the shader accepts', () => {
  const mesh = triangle();
  const quads = new TexelQuads(mesh);
  const limit = Array.from({ length: MAX_COPY_REGIONS }, () => tile);
  expect(quads.cover(view, limit).drawRange.count).toBe(MAX_COPY_REGIONS * 6);
  expect(quads.cover(view, [...limit, box])).toBe(mesh.geometry);
  const { x: left, y: bottom, z: right, w: top } = quads.bounds[0]!;
  const points = POINT_CORNERS.map(([x, y]) => new THREE.Vector3(x ? right : left, y ? top : bottom));
  const face = new THREE.Triangle().setFromPointsAndIndices(points, 0, 1, 2);
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) expect(face.containsPoint(new THREE.Vector3(x, y))).toBe(true);
  }
});
