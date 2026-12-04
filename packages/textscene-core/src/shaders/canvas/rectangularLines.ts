import * as THREE from 'three';
import { storedLanes } from '../storedLanes.js';

/** The other end of a corner's segment, in the frame of the position attribute. */
export const LINE_TOWARD_ATTRIBUTE = 'godot_line_toward';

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
 * Each segment of `lines`, index or vertex pairs, as the rectangle Vulkan rasterises a 1 px line as
 * (`strictLines`). Each corner keeps its end's attributes, with `positionName` of the other end beside.
 *
 * @canonical Godot's 1 px lines as the rectangles Vulkan rasterises
 */
export function rectangularLines(lines: THREE.BufferGeometry, positionName: string): THREE.BufferGeometry {
  const ends = segmentEnds(lines, positionName);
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
  for (const [name, attribute] of Object.entries(lines.attributes))
    quads.setAttribute(name, lanesAt(attribute, cornerEnds));
  quads.setAttribute(LINE_TOWARD_ATTRIBUTE, lanesAt(lines.getAttribute(positionName), towardEnds));
  quads.setAttribute(LINE_SIDE_ATTRIBUTE, new THREE.BufferAttribute(sides, 1));
  quads.setIndex(indices);
  return quads;
}

/** The ends of each segment in pairs: the index, or each vertex in turn for a geometry with none. */
function segmentEnds(lines: THREE.BufferGeometry, positionName: string): ArrayLike<number> {
  const index = lines.getIndex();
  if (index) return index.array;
  return Uint32Array.from({ length: lines.getAttribute(positionName)?.count ?? 0 }, (_, vertex) => vertex);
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
