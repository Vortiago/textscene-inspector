import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LINE_SIDE_ATTRIBUTE, LINE_TOWARD_ATTRIBUTE, rectangularLines } from './rectangularLines';

/** Two segments, (0,0)-(4,0) and (4,0)-(4,3), with a colour at each vertex. */
function twoSegments(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 4, 0, 4, 3]), 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 2, 3]), 1));
  geometry.setIndex([0, 1, 1, 2]);
  return geometry;
}

const lanes = (geometry: THREE.BufferGeometry, name: string) => Array.from(geometry.getAttribute(name).array);

describe('rectangularLines', () => {
  it("gives each corner its end's attributes, two corners an end", () => {
    const quads = rectangularLines(twoSegments(), 'position');

    expect(lanes(quads, 'color')).toEqual([1, 1, 2, 2, 2, 2, 3, 3]);
    expect(lanes(quads, 'position')).toEqual([0, 0, 0, 0, 4, 0, 4, 0, 4, 0, 4, 0, 4, 3, 4, 3]);
  });

  it('gives each corner the other end of its segment, and its side', () => {
    const quads = rectangularLines(twoSegments(), 'position');

    expect(lanes(quads, LINE_TOWARD_ATTRIBUTE).slice(0, 8)).toEqual([4, 0, 4, 0, 0, 0, 0, 0]);
    expect(lanes(quads, LINE_SIDE_ATTRIBUTE)).toEqual([1, -1, 1, -1, 1, -1, 1, -1]);
  });

  it('draws each rectangle as two triangles around its four corners', () => {
    const quads = rectangularLines(twoSegments(), 'position');

    expect(Array.from(quads.getIndex()!.array)).toEqual([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  });

  it('reads the vertices of a geometry with no index in pairs', () => {
    const lines = twoSegments().setIndex(null);

    expect(lanes(rectangularLines(lines, 'position'), 'color')).toEqual([1, 1, 2, 2]);
  });

  it('draws nothing for a lone vertex, as an odd index count leaves it', () => {
    const lines = twoSegments().setIndex([0, 1, 2]);

    expect(rectangularLines(lines, 'position').getIndex()!.count).toBe(6);
  });
});
