import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { VERTEX_ID_ATTRIBUTE } from '../template/surfaceAttributes';
import {
  LINE_SIDE_ATTRIBUTE,
  lineQuadsRaycast,
  rectangularLines,
  rewriteRectangularLines,
  towardAttribute,
} from './rectangularLines';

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
    const quads = rectangularLines(twoSegments());

    expect(lanes(quads, 'color')).toEqual([1, 1, 2, 2, 2, 2, 3, 3]);
    expect(lanes(quads, 'position')).toEqual([0, 0, 0, 0, 4, 0, 4, 0, 4, 0, 4, 0, 4, 3, 4, 3]);
  });

  it('gives each corner every attribute of the other end of its segment', () => {
    const quads = rectangularLines(twoSegments());

    expect(lanes(quads, towardAttribute('position')).slice(0, 8)).toEqual([4, 0, 4, 0, 0, 0, 0, 0]);
    expect(lanes(quads, towardAttribute('color'))).toEqual([2, 2, 1, 1, 3, 3, 2, 2]);
  });

  it("gives each corner its end's vertex id, and the other end's", () => {
    const quads = rectangularLines(twoSegments());

    expect(lanes(quads, VERTEX_ID_ATTRIBUTE)).toEqual([0, 0, 1, 1, 1, 1, 2, 2]);
    expect(lanes(quads, towardAttribute(VERTEX_ID_ATTRIBUTE))).toEqual([1, 1, 0, 0, 2, 2, 1, 1]);
  });

  it('gives each corner its side of the segment', () => {
    expect(lanes(rectangularLines(twoSegments()), LINE_SIDE_ATTRIBUTE)).toEqual([1, -1, 1, -1, 1, -1, 1, -1]);
  });

  it('draws each rectangle as two triangles around its four corners', () => {
    const quads = rectangularLines(twoSegments());

    expect(Array.from(quads.getIndex()!.array)).toEqual([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  });

  it('reads the vertices of a geometry with no index in pairs', () => {
    const lines = twoSegments().setIndex(null);

    expect(lanes(rectangularLines(lines), 'color')).toEqual([1, 1, 2, 2]);
  });

  it('draws nothing for a lone vertex, as an odd index count leaves it', () => {
    const lines = twoSegments().setIndex([0, 1, 2]);

    expect(rectangularLines(lines).getIndex()!.count).toBe(6);
  });

  it('hits the mesh of its rectangles on its segments, which have no width before the vertex stage', () => {
    const mesh = new THREE.Mesh(rectangularLines(twoSegments()));
    mesh.raycast = lineQuadsRaycast('position');
    const rayAt = (x: number, y: number) =>
      new THREE.Raycaster(new THREE.Vector3(x, y, 10), new THREE.Vector3(0, 0, -1)).intersectObject(mesh);

    expect([rayAt(2, 0.05).map((hit) => hit.object), rayAt(2, 2)]).toEqual([[mesh], []]);
  });

  it("hits the segments of a template draw's quads, whose position is `vertex_attrib`", () => {
    const lines = twoSegments();
    lines.setAttribute('vertex_attrib', lines.getAttribute('position'));
    lines.deleteAttribute('position');
    const mesh = new THREE.Mesh(rectangularLines(lines));
    mesh.raycast = lineQuadsRaycast('vertex_attrib');
    const ray = new THREE.Raycaster(new THREE.Vector3(4.05, 2, 10), new THREE.Vector3(0, 0, -1));

    expect(ray.intersectObject(mesh).map((hit) => hit.object)).toEqual([mesh]);
  });
});

describe('rewriteRectangularLines', () => {
  it('moves the corners and their other ends with the vertices, in the same attributes', () => {
    const lines = twoSegments();
    const quads = rectangularLines(lines);
    const position = quads.getAttribute('position');
    lines.getAttribute('position').array.set([0, 1, 4, 1, 4, 4]);

    rewriteRectangularLines(lines, quads);

    expect(quads.getAttribute('position')).toBe(position);
    expect(lanes(quads, 'position')).toEqual([0, 1, 0, 1, 4, 1, 4, 1, 4, 1, 4, 1, 4, 4, 4, 4]);
    expect(lanes(quads, towardAttribute('position')).slice(0, 4)).toEqual([4, 1, 4, 1]);
  });

  it('keeps the vertex ids and sides', () => {
    const lines = twoSegments();
    const quads = rectangularLines(lines);

    rewriteRectangularLines(lines, quads);

    expect(lanes(quads, VERTEX_ID_ATTRIBUTE)).toEqual([0, 0, 1, 1, 1, 1, 2, 2]);
    expect(lanes(quads, LINE_SIDE_ATTRIBUTE)).toEqual([1, -1, 1, -1, 1, -1, 1, -1]);
  });

  it('flags each rewritten attribute for upload', () => {
    const lines = twoSegments();
    const quads = rectangularLines(lines);
    const color = quads.getAttribute('color') as THREE.BufferAttribute;
    const versionBefore = color.version;

    rewriteRectangularLines(lines, quads);

    expect(color.version).toBe(versionBefore + 1);
  });

  it('refuses quads that were not built from lines, which have no vertex ids to follow', () => {
    expect(() => rewriteRectangularLines(twoSegments(), new THREE.BufferGeometry())).toThrow(TypeError);
  });

  it('leaves the quads of lines with no segments empty', () => {
    const lines = twoSegments().setIndex([]);
    const quads = rectangularLines(lines);

    rewriteRectangularLines(lines, quads);

    expect(quads.getAttribute('position').count).toBe(0);
  });
});
