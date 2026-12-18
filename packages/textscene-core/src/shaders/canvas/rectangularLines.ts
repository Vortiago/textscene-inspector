import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { storedLanes, writeStoredLanes } from '../storedLanes.js';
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
 * @notPerFrame a line geometry builds its quads once, in a memo or a batch build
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

/**
 * Writes the quads of `lines` again in place, for lines whose vertices moved and kept their order.
 * @perFrame
 */
export function rewriteRectangularLines(lines: THREE.BufferGeometry, quads: THREE.BufferGeometry): void {
  const cornerEnds = (quads.getAttribute(VERTEX_ID_ATTRIBUTE) as THREE.BufferAttribute).array;
  const towardEnds = (quads.getAttribute(towardAttribute(VERTEX_ID_ATTRIBUTE)) as THREE.BufferAttribute)
    .array;
  for (const name in lines.attributes) {
    const source = lines.attributes[name]!;
    rewriteLanes(source, cornerEnds, quads.getAttribute(name) as THREE.BufferAttribute);
    rewriteLanes(source, towardEnds, quads.getAttribute(towardAttribute(name)) as THREE.BufferAttribute);
  }
}

/** @perFrame */
function rewriteLanes(
  source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertices: ArrayLike<number>,
  into: THREE.BufferAttribute
): void {
  writeStoredLanes(source, vertices, into.array);
  into.needsUpdate = true;
}

/** A line quad mesh's `raycast`: its quads have no width before the vertex stage, so it hits segments. */
export function lineQuadsRaycast(positionName: string): THREE.Mesh['raycast'] {
  const segmentsOf = perObject((quads: THREE.BufferGeometry) => segmentsAlong(quads, positionName));
  return function (this: THREE.Mesh, raycaster, hits) {
    const segments = segmentsOf(this.geometry);
    segments.matrixWorld.copy(this.matrixWorld);
    const found: THREE.Intersection[] = [];
    segments.raycast(raycaster, found);
    for (const hit of found) hits.push({ ...hit, object: this });
  };
}

function segmentsAlong(quads: THREE.BufferGeometry, positionName: string): THREE.LineSegments {
  const ends = quads.getAttribute(positionName);
  const toward = quads.getAttribute(towardAttribute(positionName));
  const points: number[] = [];
  for (let corner = 0; corner < ends.count; corner += CORNERS.length)
    points.push(...pointAt(ends, corner), ...pointAt(toward, corner));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geometry);
}

/** The point at `vertex` of a position of two or three lanes. */
function pointAt(
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertex: number
): number[] {
  return [position.getX(vertex), position.getY(vertex), position.itemSize > 2 ? position.getZ(vertex) : 0];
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
