import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawPassOf, drawSurfaceIndexOf, setDrawPlace } from './drawPlace';

const groupAt = (materialIndex: number): THREE.GeometryGroup => ({ start: 0, count: 3, materialIndex });

describe('drawPassOf', () => {
  it('reads the pass a draw was placed at', () => {
    const link = new THREE.Mesh();
    setDrawPlace(link, { pass: 2 });

    expect(drawPassOf(link)).toBe(2);
  });

  it('reads pass 0 for a draw no instance placed', () => {
    expect(drawPassOf(new THREE.Mesh())).toBe(0);
  });

  it('reads the place set last', () => {
    const draw = new THREE.Mesh();
    setDrawPlace(draw, { pass: 1 });
    setDrawPlace(draw, { pass: 3 });

    expect(drawPassOf(draw)).toBe(3);
  });
});

describe('drawSurfaceIndexOf', () => {
  it("maps a draw group to Godot's index of its surface", () => {
    const part = new THREE.Mesh();
    setDrawPlace(part, { pass: 0, surfaceIndices: [4, 7] });

    expect(drawSurfaceIndexOf(part, groupAt(1))).toBe(7);
  });

  it("keeps the group's own index where the place maps none", () => {
    const mesh = new THREE.Mesh();
    setDrawPlace(mesh, { pass: 0 });

    expect(drawSurfaceIndexOf(mesh, groupAt(2))).toBe(2);
  });

  it('reads surface 0 for every group of a draw no instance placed, which keeps the push order', () => {
    expect(drawSurfaceIndexOf(new THREE.Mesh(), groupAt(3))).toBe(0);
  });

  it('maps a draw of the whole geometry as its first group', () => {
    const glyphs = new THREE.Mesh();
    setDrawPlace(glyphs, { pass: 0, surfaceIndices: [1] });

    expect(drawSurfaceIndexOf(glyphs, null)).toBe(1);
  });
});

describe('setDrawPlace', () => {
  it('places nothing for the null a released ref passes', () => {
    expect(() => setDrawPlace(null, { pass: 1 })).not.toThrow();
  });
});
