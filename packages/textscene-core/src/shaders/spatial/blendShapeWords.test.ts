import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { blendShapeWeightWords, blendShapesOf } from './blendShapeWords';

/** Two vertices, with one shape that moves the second up by one as glTF's offsets. */
function shapedGeometry({ withNormal = true, shapeNormal = true } = {}): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));
  if (withNormal) geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 3));
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3)];
  if (shapeNormal)
    geometry.morphAttributes.normal = [new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3)];
  geometry.morphTargetsRelative = true;
  return geometry;
}

function shapedMesh(weight: number, geometry = shapedGeometry()): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry);
  mesh.updateMorphTargets();
  mesh.morphTargetInfluences![0] = weight;
  return mesh;
}

const floatsOf = (words: Uint32Array) => [...new Float32Array(words.buffer, words.byteOffset, words.length)];

/** The floats of the shape texture a draw of `geometry` binds. */
function shapeFloats(geometry: THREE.BufferGeometry): number[] {
  const texture = blendShapesOf(shapedMesh(0, geometry))!;
  return floatsOf((texture.image as { data: Uint32Array }).data);
}

describe('blendShapeWeightWords', () => {
  it("writes the shape count, the vertex count and the normal flag, then the draw's weights", () => {
    expect(floatsOf(blendShapeWeightWords(shapedMesh(0.25)))).toEqual([1, 2, 1, 0.25]);
  });

  it('flags a surface with no normal as having none', () => {
    const mesh = shapedMesh(0.5, shapedGeometry({ withNormal: false, shapeNormal: false }));
    expect(floatsOf(blendShapeWeightWords(mesh))[2]).toBe(0);
  });

  it('reads the weights of the surface a point draw is a child of', () => {
    const host = shapedMesh(0.75);
    const points = new THREE.Mesh(new THREE.BufferGeometry());
    host.add(points);
    expect(floatsOf(blendShapeWeightWords(points))).toEqual([1, 2, 1, 0.75]);
  });

  it('reads the weights of the surface a native point draw shares, not its own zero weights', () => {
    const host = shapedMesh(0.75);
    host.add(new THREE.Points(host.geometry));
    expect(floatsOf(blendShapeWeightWords(host.children[0]!))).toEqual([1, 2, 1, 0.75]);
  });

  it('reads the weights of the surface a next-pass draw covers, not its own zero weights', () => {
    const host = shapedMesh(0.75);
    host.add(new THREE.Mesh(host.geometry));
    expect(floatsOf(blendShapeWeightWords(host.children[0]!))).toEqual([1, 2, 1, 0.75]);
  });

  it('counts the shapes of a surface whose shapes move only normals', () => {
    const geometry = shapedGeometry();
    delete geometry.morphAttributes.position;
    expect(floatsOf(blendShapeWeightWords(shapedMesh(0.5, geometry)))[0]).toBe(1);
  });

  it('keeps the weights of a child that draws a shaped surface of its own', () => {
    const host = shapedMesh(0.75);
    host.add(shapedMesh(0.25));
    expect(floatsOf(blendShapeWeightWords(host.children[0]!))).toEqual([1, 2, 1, 0.25]);
  });
});

describe('blendShapesOf', () => {
  it("holds each shape's vertices whole, as glTF's offsets added to the base", () => {
    expect(shapeFloats(shapedGeometry()).slice(0, 8)).toEqual([0, 0, 0, 0, 1, 1, 0, 0]);
  });

  it("holds each shape's normals whole and of unit length, after its vertices", () => {
    const normals = shapeFloats(shapedGeometry()).slice(8, 16);
    const half = Math.SQRT1_2;
    [0, 0, 1, 0, 0, half, half, 0].forEach((value, index) => expect(normals[index]).toBeCloseTo(value, 6));
  });

  it("gives a shape with no normals the base's", () => {
    const normals = shapeFloats(shapedGeometry({ shapeNormal: false })).slice(8, 16);
    expect(normals).toEqual([0, 0, 1, 0, 0, 0, 1, 0]);
  });

  it('holds no normals for a surface with none', () => {
    const floats = shapeFloats(shapedGeometry({ withNormal: false, shapeNormal: false }));
    expect(floats.slice(4, 8)).toEqual([1, 1, 0, 0]);
  });

  it('keeps the base vertices of a shape that moves only normals', () => {
    const geometry = shapedGeometry();
    delete geometry.morphAttributes.position;
    expect(shapeFloats(geometry).slice(0, 8)).toEqual([0, 0, 0, 0, 1, 0, 0, 0]);
  });

  it('binds nothing for a surface with no shapes', () => {
    expect(blendShapesOf(new THREE.Mesh(new THREE.BufferGeometry()))).toBeNull();
  });
});
