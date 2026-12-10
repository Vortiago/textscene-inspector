import * as THREE from 'three';
import { QUAD_VERTICES } from '../../godot/rendering/emulatedPoints.js';
import { storedLanes } from '../storedLanes.js';
import { INSTANCE_ID_ATTRIBUTE } from './surfaceAttributes.js';

/** The `userData` key of turned corners, which `clone` carries. A caller that sets a new index deletes it. */
export const FIRST_CORNER_LAST = 'godotFirstCornerLast';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** The corners of a surface that one draw reads, as a three.js draw group holds them. */
export interface DrawRange {
  readonly start: number;
  readonly count: number;
}

/**
 * A point for each index in `range`, as Vulkan's indexed points: `render_forward_clustered.cpp:603`.
 * @notPerFrame a surface builds its quads once, and again when its surface is written
 */
export function emulatedPointGeometry(
  surface: THREE.BufferGeometry,
  range?: DrawRange
): THREE.InstancedBufferGeometry {
  const vertices = drawnVertices(surface, range);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.instanceCount = vertices.length;
  // three counts a draw's vertices by `position`, which the template does not read.
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(QUAD_VERTICES * 3), 3));
  for (const [name, attribute] of Object.entries(surface.attributes))
    if (name.endsWith('_attrib')) geometry.setAttribute(name, perPoint(attribute, vertices));
  if (!geometry.getAttribute(INSTANCE_ID_ATTRIBUTE))
    geometry.setAttribute(INSTANCE_ID_ATTRIBUTE, firstInstance(vertices));
  // The quads' own positions are all zero, so bounds three computed from them would cull at the origin.
  if (surface.getAttribute('position')) {
    if (!surface.boundingSphere) surface.computeBoundingSphere();
    if (!surface.boundingBox) surface.computeBoundingBox();
  }
  // Shared, not copied: three recomputes a box in place, so a new box of the surface reaches the quads.
  geometry.boundingSphere = surface.boundingSphere;
  // A positionless surface keeps a null box for three's lazy compute. The quads bound nothing till a rebuild.
  geometry.boundingBox = surface.boundingBox ?? new THREE.Box3();
  return geometry;
}

/** Instance 0 at every point of a draw of no instances, which `instancedPoints` numbers. */
function firstInstance(vertices: Float32Array): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(new Float32Array(1), 1, false, Math.max(1, vertices.length));
}

/** The vertex of each corner in `range`, in draw order: every vertex once for a surface with no index. */
function drawnVertices(surface: THREE.BufferGeometry, range: DrawRange | undefined): Float32Array {
  const index = surface.getIndex();
  // No corners for a surface with no position yet, as a mesh has before its geometry attaches.
  const cornerCount = index?.count ?? surface.getAttribute('position')?.count ?? 0;
  const start = range?.start ?? 0;
  const end = Math.min(range ? start + range.count : cornerCount, cornerCount);
  // A float holds every vertex index below 2^24 exactly.
  const vertices = new Float32Array(Math.max(0, end - start));
  const corners = surface.userData[FIRST_CORNER_LAST] as number | undefined;
  for (let corner = start; corner < end; corner++)
    vertices[corner - start] = index ? index.getX(corners ? godotCorner(corner, corners) : corner) : corner;
  return vertices;
}

/** The loader swaps a triangle's last two corners and `withFirstCornerLast` turns it: Godot's in reverse. */
function godotCorner(corner: number, corners: number): number {
  return corner - (corner % corners) + corners - 1 - (corner % corners);
}

/** `attribute` read once a point: every point shares the one item of a constant attribute. */
function perPoint(attribute: Attribute, vertices: Float32Array): THREE.InstancedBufferAttribute {
  const isConstant = (attribute as THREE.InstancedBufferAttribute).isInstancedBufferAttribute === true;
  const values = storedLanes(attribute, isConstant ? [0] : vertices);
  const perInstance = new THREE.InstancedBufferAttribute(
    values,
    attribute.itemSize,
    attribute.normalized,
    isConstant ? Math.max(1, vertices.length) : 1
  );
  perInstance.gpuType = (attribute as THREE.BufferAttribute).gpuType ?? THREE.FloatType;
  return perInstance;
}

/**
 * Emulated points drawn for each of `count` instances, all of instance 0 first, as Godot orders them.
 * @notPerFrame a mesh batch builds its instanced geometry once, when its layout changes
 */
export function instancedPoints(
  points: THREE.InstancedBufferGeometry,
  count: number
): THREE.InstancedBufferGeometry {
  if (count === 1) return points;
  const pointCount = points.instanceCount;
  const instanced = new THREE.InstancedBufferGeometry();
  instanced.instanceCount = pointCount * count;
  for (const [name, attribute] of Object.entries(points.attributes)) {
    const perPoint = attribute as THREE.InstancedBufferAttribute;
    if (name === INSTANCE_ID_ATTRIBUTE) instanced.setAttribute(name, instanceIds(pointCount, count));
    else if (!perPoint.isInstancedBufferAttribute) instanced.setAttribute(name, attribute);
    else instanced.setAttribute(name, repeatedPerPoint(perPoint, pointCount, count));
  }
  instanced.setIndex(points.getIndex());
  instanced.boundingSphere = points.boundingSphere;
  instanced.boundingBox = points.boundingBox;
  return instanced;
}

function instanceIds(pointCount: number, count: number): THREE.InstancedBufferAttribute {
  const ids = new Float32Array(pointCount * count);
  for (let instance = 0; instance < count; instance++)
    ids.fill(instance, instance * pointCount, (instance + 1) * pointCount);
  return new THREE.InstancedBufferAttribute(ids, 1);
}

/** A point's attribute for every instance: a constant one stays one item for every quad. */
function repeatedPerPoint(
  attribute: THREE.InstancedBufferAttribute,
  pointCount: number,
  count: number
): THREE.InstancedBufferAttribute {
  const isConstant = attribute.meshPerAttribute > 1;
  const source = attribute.array as Float32Array | Uint32Array;
  const values = isConstant
    ? source
    : new (source.constructor as Float32ArrayConstructor)(source.length * count);
  if (!isConstant)
    for (let instance = 0; instance < count; instance++) values.set(source, instance * source.length);
  const repeated = new THREE.InstancedBufferAttribute(
    values,
    attribute.itemSize,
    attribute.normalized,
    isConstant ? pointCount * count : 1
  );
  repeated.gpuType = attribute.gpuType;
  return repeated;
}
