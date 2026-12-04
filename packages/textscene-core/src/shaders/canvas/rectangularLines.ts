import * as THREE from 'three';
import { storedLanes } from '../storedLanes.js';
import { VERTEX_ID_ATTRIBUTE } from '../template/surfaceAttributes.js';

/** The attribute `name` of the other end of a corner's segment. */
export const towardAttribute = (name: string) => `godot_line_toward_${name}`;

/** The side of its segment a corner lies on, 1 or -1, measured from its end toward the other. */
export const LINE_SIDE_ATTRIBUTE = 'godot_line_side';

/** The end and the side of each corner, in turn around the rectangle: a+, a-, b+ and b-. */
const CORNERS: readonly (readonly [end: 0 | 1, side: number])[] = [
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
];

const CORNER_TRIANGLES = [0, 1, 2, 0, 2, 3];

/**
 * Each segment of `lines` as the rectangle Vulkan rasterises a 1 px line as, with the other end beside.
 *
 * @canonical Godot's 1 px lines as the rectangles Vulkan rasterises
 */
export function rectangularLines(lines: THREE.BufferGeometry): THREE.BufferGeometry {
  const ends = segmentEnds(lines);
  const segmentCount = Math.floor(ends.length / 2);
  const cornerEnds = new Uint32Array(segmentCount * CORNERS.length);
  const towardEnds = new Uint32Array(cornerEnds.length);
  const sides = new Float32Array(cornerEnds.length);
  const indices: number[] = [];
  for (let segment = 0; segment < segmentCount; segment++) {
    const first = segment * CORNERS.length;
    CORNERS.forEach(([end, side], corner) => {
      cornerEnds[first + corner] = ends[segment * 2 + end]!;
      towardEnds[first + corner] = ends[segment * 2 + 1 - end]!;
      sides[first + corner] = side;
    });
    for (const corner of CORNER_TRIANGLES) indices.push(first + corner);
  }
  const quads = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(withVertexIds(lines))) {
    quads.setAttribute(name, lanesAt(attribute, cornerEnds));
    quads.setAttribute(towardAttribute(name), lanesAt(attribute, towardEnds));
  }
  quads.setAttribute(LINE_SIDE_ATTRIBUTE, new THREE.BufferAttribute(sides, 1));
  quads.setIndex(indices);
  return quads;
}

/** The ends of each segment in pairs: the index, or each vertex in turn for a geometry with none. */
function segmentEnds(lines: THREE.BufferGeometry): ArrayLike<number> {
  return lines.getIndex()?.array ?? vertexIds(lines);
}

/** `gl_VertexIndex` of a corner is its end's, as Godot draws the line's own vertices. */
function withVertexIds(
  lines: THREE.BufferGeometry
): Record<string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute> {
  const ids = new THREE.BufferAttribute(Float32Array.from(vertexIds(lines)), 1);
  return { ...lines.attributes, [VERTEX_ID_ATTRIBUTE]: ids };
}

function vertexIds(lines: THREE.BufferGeometry): Uint32Array {
  const count = Object.values(lines.attributes)[0]?.count ?? 0;
  return Uint32Array.from({ length: count }, (_, vertex) => vertex);
}

function lanesAt(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertices: Uint32Array
): THREE.BufferAttribute {
  return new THREE.BufferAttribute(
    storedLanes(attribute, vertices),
    attribute.itemSize,
    attribute.normalized
  );
}
