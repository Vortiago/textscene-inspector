import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawPlaceOf, setDrawPlace, surfaceIndexAt } from './drawPlace';

const groupAt = (materialIndex: number): THREE.GeometryGroup => ({ start: 0, count: 3, materialIndex });

describe('drawPlaceOf', () => {
  it('reads the place a draw was given', () => {
    const link = new THREE.Mesh();
    const place = { pass: 2 };
    setDrawPlace(link, place);

    expect(drawPlaceOf(link)).toBe(place);
  });

  it('reads pass 0 for a draw no instance placed', () => {
    expect(drawPlaceOf(new THREE.Mesh()).pass).toBe(0);
  });

  it('reads the place set last', () => {
    const draw = new THREE.Mesh();
    setDrawPlace(draw, { pass: 1 });
    setDrawPlace(draw, { pass: 3 });

    expect(drawPlaceOf(draw).pass).toBe(3);
  });
});

describe('surfaceIndexAt', () => {
  it("maps a draw group to Godot's index of its surface", () => {
    expect(surfaceIndexAt({ pass: 0, surfaceIndices: [4, 7] }, groupAt(1))).toBe(7);
  });

  it("keeps the group's own index where the place maps none", () => {
    expect(surfaceIndexAt({ pass: 0 }, groupAt(2))).toBe(2);
  });

  it('reads surface 0 for every group of a draw no instance placed, which keeps the push order', () => {
    expect(surfaceIndexAt(drawPlaceOf(new THREE.Mesh()), groupAt(3))).toBe(0);
  });

  it('maps a draw of the whole geometry as its first group', () => {
    expect(surfaceIndexAt({ pass: 0, surfaceIndices: [1] }, null)).toBe(1);
  });
});

describe('setDrawPlace', () => {
  it('places nothing for the null a released ref passes', () => {
    expect(() => setDrawPlace(null, { pass: 1 })).not.toThrow();
  });
});
