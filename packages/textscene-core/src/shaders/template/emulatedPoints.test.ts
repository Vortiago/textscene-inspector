import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { withGodotAttributes } from '../spatial/meshAttributes.js';
import { SKIN_ATTRIBUTES } from '../spatial/skinnedVertex.js';
import { emulatedPointGeometry, instancedPoints } from './emulatedPoints.js';
import { INSTANCE_ID_ATTRIBUTE, VERTEX_ID_ATTRIBUTE } from './surfaceAttributes.js';

/** The name `scene_forward_clustered.glsl` gives its first vertex input. */
const VERTEX_ANGLE_ATTRIBUTE = 'vertex_angle_attrib';

function triangle(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return geometry;
}

describe('emulatedPointGeometry', () => {
  const emulated = () => emulatedPointGeometry(withGodotAttributes(triangle()));

  it('draws six vertices for each point, one point an instance', () => {
    const geometry = emulated();
    expect(geometry.instanceCount).toBe(3);
    expect(geometry.getAttribute('position').count).toBe(6);
    expect(geometry.getIndex()).toBeNull();
  });

  it("reads each of Godot's arrays once a point, by instance, in Godot's order before the loader's swap", () => {
    const vertex = emulated().getAttribute(VERTEX_ANGLE_ATTRIBUTE) as THREE.InstancedBufferAttribute;
    expect(vertex.isInstancedBufferAttribute).toBe(true);
    expect([...vertex.array]).toEqual([0, 0, 0, 0, 1, 0, 1, 0, 0]);
  });

  it('carries each attribute the skin stage reads, so skinned points deform with their surface', () => {
    const skinned = triangle();
    skinned.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12).fill(1), 4));
    skinned.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(12).fill(0.25), 4));
    const geometry = emulatedPointGeometry(withGodotAttributes(skinned));
    for (const name of SKIN_ATTRIBUTES) expect(geometry.getAttribute(name), name).toBeDefined();
  });

  it('shares the one value of an array the surface lacks across every point', () => {
    const color = emulated().getAttribute('color_attrib') as THREE.InstancedBufferAttribute;
    expect([color.count, color.meshPerAttribute]).toEqual([1, 3]);
    expect([...color.array]).toEqual([1, 1, 1, 1]);
  });

  it("keeps the source's bounds, which three culls by", () => {
    const source = withGodotAttributes(triangle());
    source.computeBoundingSphere();
    expect(emulatedPointGeometry(source).boundingSphere).toEqual(source.boundingSphere);
  });

  it("follows a recompute of the source's box, which three writes in place", () => {
    const source = withGodotAttributes(triangle());
    const geometry = emulatedPointGeometry(source);
    source.getAttribute('position').setX(0, 9);
    source.computeBoundingBox();

    expect(geometry.boundingBox!.max.x).toBe(9);
  });

  it("leaves the box of a surface with no position null, so three's lazy compute still bounds its later points", () => {
    const surface = new THREE.BufferGeometry();
    emulatedPointGeometry(surface);

    expect(surface.boundingBox).toBeNull();
  });
});

describe('emulatedPointGeometry of an indexed surface', () => {
  /** Two triangles sharing the vertices 0 and 2, loaded with each triangle's last two corners swapped. */
  function quad(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    return withGodotAttributes(geometry);
  }
  const pointVertices = (geometry: THREE.BufferGeometry) => [
    ...geometry.getAttribute(VERTEX_ID_ATTRIBUTE).array,
  ];

  it('draws a point for each index, so a shared vertex draws once for each corner', () => {
    expect(pointVertices(emulatedPointGeometry(quad()))).toEqual([0, 2, 1, 0, 3, 2]);
  });

  it('draws only the corners of the range', () => {
    expect(pointVertices(emulatedPointGeometry(quad(), { start: 3, count: 3 }))).toEqual([0, 3, 2]);
  });

  it("reads each point's arrays from the vertex it draws", () => {
    const vertex = emulatedPointGeometry(quad(), { start: 3, count: 3 }).getAttribute(VERTEX_ANGLE_ATTRIBUTE);
    expect([...vertex.array]).toEqual([0, 0, 0, 0, 1, 0, 1, 1, 0]);
  });
});

describe('instancedPoints', () => {
  function pointsOf(vertices: number) {
    const surface = new THREE.BufferGeometry();
    surface.setAttribute('vertex_attrib', new THREE.BufferAttribute(new Float32Array(vertices * 2), 2));
    surface.setAttribute(
      'vertex_id_attrib',
      new THREE.BufferAttribute(
        Float32Array.from({ length: vertices }, (_, i) => i),
        1
      )
    );
    surface.setAttribute('instance_id_attrib', new THREE.BufferAttribute(new Float32Array(vertices), 1));
    // A canvas draw always has an index (`attributesGeometry`), which the emulated points read.
    surface.setIndex([...Array(vertices).keys()]);
    return emulatedPointGeometry(surface);
  }

  it('draws every point of instance 0, then of instance 1, with the instance each belongs to', () => {
    const instanced = instancedPoints(pointsOf(3), 2);

    expect([
      instanced.instanceCount,
      [...instanced.getAttribute('vertex_id_attrib').array],
      [...instanced.getAttribute('instance_id_attrib').array],
    ]).toEqual([6, [0, 1, 2, 0, 1, 2], [0, 0, 0, 1, 1, 1]]);
  });

  it('reads instance 0 at every point of a surface that holds no instance ids', () => {
    const surface = new THREE.BufferGeometry();
    surface.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));
    const ids = emulatedPointGeometry(surface).getAttribute(
      INSTANCE_ID_ATTRIBUTE
    ) as THREE.InstancedBufferAttribute;
    expect([[...ids.array], ids.meshPerAttribute]).toEqual([[0], 2]);
  });

  it('keeps the points as they are for one instance', () => {
    const points = pointsOf(3);

    expect(instancedPoints(points, 1)).toBe(points);
  });
});
