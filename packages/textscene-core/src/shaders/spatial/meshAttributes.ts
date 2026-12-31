import * as THREE from 'three';
import { ARRAY_CUSTOM_COUNT } from '../../godot/rendering/meshArrayFormat.js';
import { encodedNormalTangent } from '../../godot/rendering/meshNormalTangent.js';
import { FIRST_CORNER_LAST } from '../template/emulatedPoints.js';
import { SKIN_ATTRIBUTES } from './skinnedVertex.js';
import {
  customArrayAttribute,
  customArrayTemplateAttribute,
  VERTEX_ID_ATTRIBUTE,
} from '../template/surfaceAttributes.js';

/** The attribute the scene template reads at location 0: the position, which GL widens with w = 1. */
export const VERTEX_ANGLE_ATTRIBUTE = 'vertex_angle_attrib';

/** The attribute at location 1: the normal and the tangent as four 16-bit unsigned normalised lanes. */
const AXIS_TANGENT_ATTRIBUTE = 'axis_tangent_attrib';

/** The primitive a surface draws: a line strip is drawn as its list of lines. */
export type GodotPrimitive = 'triangles' | 'lines' | 'points';

/** The corners of each primitive that a `flat` value is read across, and the list's name in a fault. */
const LISTS = { triangles: { corners: 3, name: 'triangle' }, lines: { corners: 2, name: 'line' } } as const;

/** The bone indices and weights the vertex stage reads, where they differ from those three skins with. */
export const VERTEX_STAGE_BONES_ATTRIBUTE = 'godotBoneIndices';
export const VERTEX_STAGE_WEIGHTS_ATTRIBUTE = 'godotBoneWeights';

/** The `userData` key of the first vertex of each surface of a merged mesh, which `clone` carries. */
const SURFACE_STARTS = 'godotSurfaceStarts';

/** The surface starts and vertex count each id attribute counts, so a new layout counts again. */
// eslint-disable-next-line no-restricted-syntax -- it records a layout to compare, and builds nothing
const vertexIdsBuiltFrom = new WeakMap<THREE.BufferAttribute | THREE.InterleavedBufferAttribute, string>();

/**
 * `geometry` as an uncompressed Godot surface (`rendering_server.cpp:425-700`), first corners as Godot's.
 * @notPerFrame a geometry writes its attributes once, and again when a source attribute changes
 */
export function withGodotAttributes(
  geometry: THREE.BufferGeometry,
  primitive: GodotPrimitive = 'triangles'
): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  if (!position) throw new Error('expected a geometry with a position attribute, found none');
  withVertexIds(geometry, position.count);
  if (primitive !== 'points' && !geometry.userData[FIRST_CORNER_LAST])
    withFirstCornerLast(geometry, position.count, primitive);
  geometry.setAttribute(VERTEX_ANGLE_ATTRIBUTE, position);
  const normal = geometry.getAttribute('normal');
  if (normal) geometry.setAttribute(AXIS_TANGENT_ATTRIBUTE, axisTangent(normal, signedTangent(geometry)));
  const color = geometry.getAttribute('color');
  if (color) geometry.setAttribute('color_attrib', rgba8(color));
  // three names the second UV set `uv1`.
  for (const [three, godot] of [
    ['uv', 'uv_attrib'],
    ['uv1', 'uv2_attrib'],
  ] as const) {
    const uv = geometry.getAttribute(three);
    if (uv) geometry.setAttribute(godot, uv);
  }
  for (let custom = 0; custom < ARRAY_CUSTOM_COUNT; custom++) {
    const values = geometry.getAttribute(customArrayAttribute(custom));
    if (values) geometry.setAttribute(customArrayTemplateAttribute(custom), values);
  }
  const bones = vertexStageBones(geometry);
  if (bones) {
    const [bonesName, weightsName] = SKIN_ATTRIBUTES;
    geometry.setAttribute(bonesName, boneIndices(bones.indices));
    geometry.setAttribute(weightsName, bones.weights);
  }
  for (const [name, value] of Object.entries(MISSING_ARRAY_VALUES))
    if (!geometry.getAttribute(name)) geometry.setAttribute(name, constantAttribute(value));
  return geometry;
}

/** The bones and weights the vertex stage reads, as one pair: Godot's own, else three's skin, else none. */
export function vertexStageBones(
  geometry: THREE.BufferGeometry
): { indices: Attribute; weights: Attribute } | undefined {
  for (const [indices, weights] of [
    [VERTEX_STAGE_BONES_ATTRIBUTE, VERTEX_STAGE_WEIGHTS_ATTRIBUTE],
    ['skinIndex', 'skinWeight'],
  ]) {
    const pair = { indices: geometry.getAttribute(indices!), weights: geometry.getAttribute(weights!) };
    if (pair.indices && pair.weights) return pair;
  }
  return undefined;
}

/**
 * `geometry` as a merged mesh whose surfaces start at the vertices `surfaceStarts`: VERTEX_ID counts in each.
 *
 * @canonical The surfaces of a merged mesh, which VERTEX_ID counts in
 */
export function withSurfaceStarts(
  geometry: THREE.BufferGeometry,
  surfaceStarts: readonly number[]
): THREE.BufferGeometry {
  geometry.userData[SURFACE_STARTS] = [...surfaceStarts];
  return geometry;
}

/** @canonical First vertex of each surface in the merged geometry, including unindexed vertices */
export function surfaceStartsOf(geometry: THREE.BufferGeometry): readonly number[] {
  return (geometry.userData[SURFACE_STARTS] as readonly number[] | undefined) ?? [0];
}

/** Each vertex's index in its surface, as Godot gives each surface its own array. */
function withVertexIds(geometry: THREE.BufferGeometry, vertexCount: number): void {
  const surfaceStarts = surfaceStartsOf(geometry);
  const layout = `${vertexCount}:${surfaceStarts.join(',')}`;
  const built = geometry.getAttribute(VERTEX_ID_ATTRIBUTE);
  if (built && vertexIdsBuiltFrom.get(built) === layout) return;
  // A float holds every vertex index below 2^24 exactly.
  const ids = new Float32Array(vertexCount);
  surfaceStarts.forEach((start, surface) => {
    const end = surfaceStarts[surface + 1] ?? vertexCount;
    for (let vertex = start; vertex < end; vertex++) ids[vertex] = vertex - start;
  });
  const attribute = new THREE.BufferAttribute(ids, 1);
  vertexIdsBuiltFrom.set(attribute, layout);
  geometry.setAttribute(VERTEX_ID_ATTRIBUTE, attribute);
}

/** The value of each array a surface lacks: Godot's default vertex buffers (`mesh_storage.cpp:61-157`). */
const MISSING_ARRAY_VALUES: Readonly<Record<string, Float32Array | Uint32Array>> = {
  // A normal of three floats, read with GL's last lane of 1.
  [AXIS_TANGENT_ATTRIBUTE]: Float32Array.of(1, 0, 0, 1),
  color_attrib: Float32Array.of(1, 1, 1, 1),
  uv_attrib: Float32Array.of(0, 0, 0, 0),
  uv2_attrib: Float32Array.of(0, 0, 0, 0),
  ...Object.fromEntries(
    Array.from({ length: ARRAY_CUSTOM_COUNT }, (_, custom) => [
      customArrayTemplateAttribute(custom),
      Float32Array.of(0, 0, 0, 0),
    ])
  ),
  bone_attrib: Uint32Array.of(0, 0, 0, 0),
  weight_attrib: Float32Array.of(0, 0, 0, 0),
};

/** A divisor past any instance count, so every instance of a draw reads the one value. */
const EVERY_INSTANCE = 2 ** 31 - 1;

/** One value for all vertices and instances, like Godot's stride-0 buffer (`mesh_storage.cpp:61-157`). */
function constantAttribute(value: Float32Array | Uint32Array): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(value, 4, false, EVERY_INSTANCE);
}

/** The bone indices as Godot stores them, four 16-bit unsigned integers that GL reads as integers. */
function boneIndices(bones: Attribute): THREE.BufferAttribute {
  if (bones.itemSize !== 4) throw new Error(`expected 4 bone indices a vertex, got ${bones.itemSize}`);
  const lanes = new Uint16Array(bones.count * 4);
  for (let vertex = 0; vertex < bones.count; vertex++)
    lanes.set([bones.getX(vertex), bones.getY(vertex), bones.getZ(vertex), bones.getW(vertex)], vertex * 4);
  const attribute = new THREE.BufferAttribute(lanes, 4);
  attribute.gpuType = THREE.IntType;
  return attribute;
}

/** Each primitive turned to draw its first corner last: `flat` reads Vulkan's first vertex, WebGL's last. */
function withFirstCornerLast(
  geometry: THREE.BufferGeometry,
  vertexCount: number,
  primitive: 'triangles' | 'lines'
): void {
  const index = geometry.getIndex()?.array;
  const cornerCount = index?.length ?? vertexCount;
  const { corners, name: list } = LISTS[primitive];
  if (cornerCount % corners !== 0)
    throw new Error(
      `expected a ${list} list of a multiple of ${corners} corners, got ${cornerCount} corners`
    );
  const turned = vertexCount > 0xffff ? new Uint32Array(cornerCount) : new Uint16Array(cornerCount);
  for (let corner = 0; corner < cornerCount; corner++) {
    const source = corner - (corner % corners) + (((corner % corners) + 1) % corners);
    turned[corner] = index ? index[source]! : source;
  }
  geometry.setIndex(new THREE.BufferAttribute(turned, 1));
  geometry.userData[FIRST_CORNER_LAST] = corners;
}

/** A colour as Godot stores it, four bytes cut down from 255 times each lane (`rendering_server.cpp:712`). */
function rgba8(color: Attribute): THREE.BufferAttribute {
  const lanes = new Uint8Array(color.count * 4);
  const byte = (value: number) => Math.trunc(Math.min(Math.max(Math.fround(value) * 255, 0), 255));
  for (let vertex = 0; vertex < color.count; vertex++) {
    // Alpha 1 where three's colour has three lanes.
    const alpha = color.itemSize === 4 ? color.getW(vertex) : 1;
    lanes.set([color.getX(vertex), color.getY(vertex), color.getZ(vertex), alpha].map(byte), vertex * 4);
  }
  return new THREE.BufferAttribute(lanes, 4, true);
}

/** The tangent attribute, whose fourth lane holds the binormal's sign. */
function signedTangent(geometry: THREE.BufferGeometry): Attribute | undefined {
  const tangent = geometry.getAttribute('tangent');
  if (tangent && tangent.itemSize !== 4)
    throw new Error(`expected a tangent of 4 lanes with the binormal's sign last, got ${tangent.itemSize}`);
  return tangent;
}

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function axisTangent(normal: Attribute, tangent: Attribute | undefined): THREE.BufferAttribute {
  const lanes = new Uint16Array(normal.count * 4);
  for (let vertex = 0; vertex < normal.count; vertex++) {
    const normalOf = [normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex)];
    const tangentOf = tangent && [
      tangent.getX(vertex),
      tangent.getY(vertex),
      tangent.getZ(vertex),
      tangent.getW(vertex),
    ];
    lanes.set(encodedNormalTangent(normalOf, tangentOf), vertex * 4);
  }
  return new THREE.BufferAttribute(lanes, 4, true);
}
