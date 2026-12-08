import * as THREE from 'three';
import type { Rgba } from '../../godot/math/math.js';
import { stripToSegments, stripToTriangles, triangulatePolygon } from '../../godot/math/triangulate.js';
import { lineQuadsRaycast, rectangularLines } from './rectangularLines.js';
import { multiplyTransform2D, type Transform2DColumns } from '../../godot/math/transform2d.js';
import type { Vector2 } from '../../godot/math/vector.js';
import { type Binding, writeBindings } from '../uniforms/bindingTable.js';
import type { CanvasPrimitive } from './canvasPrimitive.js';
import type { Drawable } from '../pipeline/drawable.js';
import {
  type CanvasItemDraw,
  instanceUniformsWord,
  modulated,
  NO_INSTANCE_UNIFORMS,
  WHITE,
} from './canvasInstance.js';
import { emulatedPointGeometry } from '../template/emulatedPoints.js';
import { CUSTOM_ARRAY_LANES } from '../../godot/rendering/meshArrayFormat.js';
import {
  customArrayTemplateAttribute,
  INSTANCE_ID_ATTRIBUTE,
  VERTEX_ID_ATTRIBUTE,
} from '../template/surfaceAttributes.js';
import {
  type CanvasInstances,
  instancedGeometry,
  instancedPoints,
  INSTANCING_BITS,
  instancingFlags,
} from './canvasMultiMesh.js';
import type { CanvasDraw, CanvasVariant } from './transpileCanvas.js';
import { NO_ITEM_LIGHTS, type ItemLightBits } from './canvasLights.js';

/** The vertex arrays of `Item::CommandPolygon`, or of one surface of a mesh. */
export interface CanvasVertexArrays {
  readonly primitive: CanvasPrimitive;
  /** The index array, or nothing for vertices drawn in order. */
  readonly indices?: readonly number[];
  readonly points: readonly Vector2[];
  /** One colour for each point, one for all of them, or none for white. */
  readonly colors: readonly Rgba[];
  /** One UV for each point, or none for zero. */
  readonly uvs: readonly Vector2[];
  /** CUSTOM0 and CUSTOM1 as the vertex stage reads them, four lanes per point, each undefined when absent. */
  readonly customs?: readonly (Float32Array | undefined)[];
  /** Four bones and four weights a point, or none for zero. */
  readonly skin?: CanvasVertexSkin;
}

export interface CanvasVertexSkin {
  readonly bones: Uint32Array;
  readonly weights: Float32Array;
}

/** `canvas_item_add_polygon` (`renderer_canvas_cull.cpp:1715`): the outline cut into triangles. */
export function polygonCommand(
  points: readonly Vector2[],
  colors: readonly Rgba[],
  uvs: readonly Vector2[]
): CanvasVertexArrays {
  const indices = triangulatePolygon(points);
  if (indices.length === 0)
    throw new Error(`expected a polygon that triangulates, got ${points.length} points with no triangle`);
  return triangleArrayCommand(indices, points, colors, uvs);
}

/** `canvas_item_add_triangle_array` (`renderer_canvas_cull.cpp:1736`), as Polygon2D draws one. */
export function triangleArrayCommand(
  indices: readonly number[],
  points: readonly Vector2[],
  colors: readonly Rgba[],
  uvs: readonly Vector2[]
): CanvasVertexArrays {
  return checkedArrays({ primitive: 'triangles', indices, points, colors, uvs });
}

function checkedArrays(arrays: CanvasVertexArrays): CanvasVertexArrays {
  const { points, colors, uvs } = arrays;
  const isColorCountValid = colors.length === 0 || colors.length === 1 || colors.length === points.length;
  if (!isColorCountValid || (uvs.length !== 0 && uvs.length !== points.length))
    throw new Error(
      `expected 0, 1 or ${points.length} colours and 0 or ${points.length} UVs, got ${colors.length} and ${uvs.length}`
    );
  return arrays;
}

/**
 * The variant of a draw of `primitive` (`renderer_canvas_render_rd.cpp:2638, 3195`).
 * @perFrame
 */
export function attributesVariant(primitive: CanvasPrimitive): CanvasVariant {
  if (primitive === 'points') return 'attributes_points';
  return primitive === 'lines' || primitive === 'line_strip' ? 'attributes_lines' : 'attributes';
}

/** The default vertex buffers of a missing array (`mesh_storage.cpp:86-157`). */
const DEFAULT_COLOR = [1, 1, 1, 1];
const DEFAULT_UV = [0, 0];

/**
 * `request_polygon` (`renderer_canvas_render_rd.cpp:104-300`): default buffers, and the custom arrays read.
 * @canonical The vertex attributes of a canvas polygon or mesh surface
 * @perFrame
 * @notPerFrame a mesh batch builds its geometry once, when its layout changes
 */
export function attributesGeometry(
  arrays: CanvasVertexArrays,
  {
    customsRead,
    emulatesPoints,
    drawsRectangularLines,
  }: Pick<CanvasDraw, 'customsRead' | 'emulatesPoints' | 'drawsRectangularLines'>
): THREE.BufferGeometry {
  const { points, colors, uvs, indices } = checkedArrays(arrays);
  const count = points.length;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'vertex_attrib',
    floats(
      points.flatMap(({ x, y }) => [x, y]),
      2
    )
  );
  const colorOf = (index: number) => colors[colors.length === 1 ? 0 : index];
  const colorValues = colors.length > 0 ? points.flatMap((_, index) => channels(colorOf(index)!)) : null;
  geometry.setAttribute('color_attrib', floats(colorValues ?? repeated(DEFAULT_COLOR, count), 4));
  const uvValues = uvs.length === count ? uvs.flatMap(({ x, y }) => [x, y]) : repeated(DEFAULT_UV, count);
  geometry.setAttribute('uv_attrib', floats(uvValues, 2));
  customsRead.forEach((custom) => {
    const values = customLanesRead(arrays, custom);
    geometry.setAttribute(
      customArrayTemplateAttribute(custom),
      new THREE.BufferAttribute(values, CUSTOM_ARRAY_LANES)
    );
  });
  // Only an emulated point reads its indices from attributes: three's own points read `vertexIndex`.
  if (emulatesPoints) {
    geometry.setAttribute(
      VERTEX_ID_ATTRIBUTE,
      new THREE.BufferAttribute(Float32Array.from(points.keys()), 1)
    );
    geometry.setAttribute(INSTANCE_ID_ATTRIBUTE, new THREE.BufferAttribute(new Float32Array(count), 1));
  }
  const { bones, weights } = arrays.skin ?? unbound(count);
  geometry.setAttribute('bone_attrib', new THREE.BufferAttribute(bones, 4));
  geometry.setAttribute('weight_attrib', new THREE.BufferAttribute(weights, 4));
  // In order without indices: three counts the vertices of an unindexed draw from `position` alone.
  const order = indices ?? points.map((_, index) => index);
  // WebGL 2 draws no strip of a three `Mesh`, so a strip draws as the triangles it makes.
  geometry.setIndex(arrays.primitive === 'triangle_strip' ? [...stripToTriangles(order)] : [...order]);
  const drawn = drawsRectangularLines ? rectangularLines(asSegments(geometry, arrays.primitive)) : geometry;
  // The template places each vertex through the push constants, so `position` bounds nothing.
  drawn.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return drawn;
}

const TEMPLATE_LINES_RAYCAST = lineQuadsRaycast('vertex_attrib');

/** `geometry` with its index as segment pairs: a strip's cut into the segments it makes. */
function asSegments(geometry: THREE.BufferGeometry, primitive: CanvasPrimitive): THREE.BufferGeometry {
  if (primitive !== 'line_strip') return geometry;
  return geometry.setIndex([...stripToSegments(geometry.getIndex()!.array)]);
}

/** The lanes of the custom array `custom`, checked only when the shader reads it. */
function customLanesRead({ customs, points }: CanvasVertexArrays, custom: number): Float32Array {
  const lanes = customs?.[custom];
  // A missing custom array reads zero (`mesh_storage.cpp:120-131`).
  if (!lanes) return new Float32Array(points.length * CUSTOM_ARRAY_LANES);
  if (lanes.length !== points.length * CUSTOM_ARRAY_LANES)
    throw new Error(
      `expected ${points.length * CUSTOM_ARRAY_LANES} lanes in CUSTOM${custom}, got ${lanes.length}`
    );
  return lanes;
}

const unbound = (count: number): CanvasVertexSkin => ({
  bones: new Uint32Array(count * 4),
  weights: new Float32Array(count * 4),
});
const floats = (values: number[], size: number) => new THREE.BufferAttribute(new Float32Array(values), size);
const channels = ({ r, g, b, a }: Rgba) => [r, g, b, a];
const repeated = (value: readonly number[], count: number) =>
  Array.from({ length: count }, () => value).flat();

/** `PushConstantAttributes` past `PushConstant` (`renderer_canvas_render_rd.h:391-398`). */
export interface AttributesConstants {
  readonly world: Transform2DColumns;
  readonly modulation: Rgba;
  /** The item's lights, none when left out. */
  readonly lights?: ItemLightBits;
  /** A multimesh batch's instances, which its `batch_flags` and the `transforms` buffer carry. */
  readonly instances?: CanvasInstances;
  /** `instance_uniforms_ofs`, the item's word (`renderer_canvas_render_rd.h:574`). */
  readonly instanceUniforms: number;
}

/** The item's transform and modulate (`renderer_canvas_render_rd.cpp:2643-2654`). */
export function polygonConstants(item: CanvasItemDraw): AttributesConstants {
  return {
    world: item.transform,
    modulation: modulated(WHITE, item),
    lights: item.lights,
    instanceUniforms: instanceUniformsWord(item),
  };
}

/** `Item::CommandMesh` past its mesh: `draw_mesh`'s transform and modulate. */
export interface CanvasMeshPlacement {
  readonly transform: Transform2DColumns;
  readonly modulate: Rgba;
}

/** A mesh's push constants (`renderer_canvas_render_rd.cpp:2764-2855`). */
export function meshConstants(item: CanvasItemDraw, mesh: CanvasMeshPlacement): AttributesConstants {
  return {
    world: multiplyTransform2D(item.transform, mesh.transform),
    modulation: modulated(mesh.modulate, item),
    lights: item.lights,
    instanceUniforms: instanceUniformsWord(item),
  };
}

/** The members of `Params`, one set for each draw, which each object's hook sets in place. */
interface AttributesParams {
  readonly worldX: THREE.Vector2;
  readonly worldY: THREE.Vector2;
  readonly worldOfs: THREE.Vector2;
  readonly modulation: THREE.Vector4;
  /** The texture's bits, which its binding writes, with this batch's instancing bits. */
  batchFlags: number;
  flags: number;
  readonly lights: THREE.Vector4;
  instanceUniforms: number;
}

const newParams = (): AttributesParams => ({
  worldX: new THREE.Vector2(),
  worldY: new THREE.Vector2(),
  worldOfs: new THREE.Vector2(),
  modulation: new THREE.Vector4(),
  batchFlags: 0,
  flags: 0,
  lights: new THREE.Vector4(),
  instanceUniforms: NO_INSTANCE_UNIFORMS,
});

/** @perFrame */
function setParams(
  params: AttributesParams,
  {
    world,
    modulation: { r, g, b, a },
    instances,
    lights = NO_ITEM_LIGHTS,
    instanceUniforms,
  }: AttributesConstants,
  textureFlags: number
): void {
  // The fields, not `worldOf`: this runs before each attributes draw.
  params.worldX.set(world.a, world.b);
  params.worldY.set(world.c, world.d);
  params.worldOfs.set(world.tx, world.ty);
  params.modulation.set(r, g, b, a);
  params.flags = lights.flags;
  const ordinals = lights.lights;
  params.lights.set(ordinals[0]!, ordinals[1]!, ordinals[2]!, ordinals[3]!);
  params.instanceUniforms = instanceUniforms;
  // `tex_info->flags | flags` (`renderer_canvas_render_rd.h:557`).
  params.batchFlags = (textureFlags & ~INSTANCING_BITS) | (instances ? instancingFlags(instances) : 0);
}

const BATCH_FLAGS = 'params.batch_flags';

/** Each member of `Params` an attributes draw writes (`renderer_canvas_render_rd.cpp:567`). */
const ATTRIBUTES_BINDINGS: readonly Binding<AttributesParams>[] = [
  { uniform: 'params.world_x', godot: 'renderer_canvas_render_rd.cpp:570', value: ({ worldX }) => worldX },
  { uniform: 'params.world_y', godot: 'renderer_canvas_render_rd.cpp:570', value: ({ worldY }) => worldY },
  {
    uniform: 'params.world_ofs',
    godot: 'renderer_canvas_render_rd.cpp:570',
    value: ({ worldOfs }) => worldOfs,
  },
  {
    uniform: 'params.modulation',
    godot: 'renderer_canvas_render_rd.cpp:571',
    value: ({ modulation }) => modulation,
  },
  { uniform: 'params.flags', godot: 'renderer_canvas_render_rd.cpp:573', value: ({ flags }) => flags },
  { uniform: 'params.lights', godot: 'renderer_canvas_render_rd.cpp:572', value: ({ lights }) => lights },
  {
    uniform: 'params.instance_uniforms_ofs',
    godot: 'renderer_canvas_render_rd.cpp:574',
    value: ({ instanceUniforms }) => instanceUniforms,
  },
  {
    uniform: BATCH_FLAGS,
    godot: 'renderer_canvas_render_rd.cpp:2792-2799',
    value: ({ batchFlags }) => batchFlags,
  },
];

/** The `userData` key of an object's constants: `Object3D.copy` copies it, so a clone draws as its source. */
const CONSTANTS_KEY = 'attributesConstants';

/** @perFrame */
function constantsOf(object: THREE.Object3D): AttributesConstants {
  const constants = object.userData[CONSTANTS_KEY] as AttributesConstants | undefined;
  if (!constants)
    throw new Error(`expected an object of attributesObject, got ${object.name || object.uuid}`);
  return constants;
}

/** Written only by `writeEachDraw`: the draws whose hook writes each object's constants. */
const hookedDraws = new WeakSet<CanvasDraw>();

/**
 * An object that draws `geometry` with `draw`, once an instance. The caller disposes `object.geometry`.
 * @perFrame
 */
export function attributesObject(
  draw: CanvasDraw,
  geometry: THREE.BufferGeometry,
  primitive: CanvasPrimitive,
  constants: AttributesConstants
): Drawable {
  writeEachDraw(draw);
  if (draw.emulatesPoints && primitive !== 'points')
    throw new Error(`expected points for a draw that emulates points, got ${primitive}`);
  const count = constants.instances?.count;
  const object = draw.emulatesPoints
    ? primitiveObject(
        'triangles',
        instancedPoints(emulatedPointGeometry(geometry), count ?? 1),
        draw.material
      )
    : primitiveObject(
        draw.drawsRectangularLines ? 'triangles' : primitive,
        count === undefined ? geometry : instancedGeometry(geometry, count),
        draw.material
      );
  if (draw.drawsRectangularLines) object.raycast = TEMPLATE_LINES_RAYCAST;
  object.userData[CONSTANTS_KEY] = constants;
  return object;
}

/**
 * Writes each object's push constants and instances before it draws: a mesh is a batch of its own.
 * @perFrame
 * @notPerFrame it hooks a draw once, and returns early for a draw it hooked
 */
function writeEachDraw(draw: CanvasDraw): void {
  if (hookedDraws.has(draw)) return;
  hookedDraws.add(draw);
  const params = newParams();
  const batchFlags = draw.uniforms.get(BATCH_FLAGS);
  draw.drawHooks.add(({ object }) => {
    const textureFlags = batchFlags && 'value' in batchFlags ? (batchFlags.value as number) : 0;
    setParams(params, constantsOf(object!), textureFlags);
    writeBindings(ATTRIBUTES_BINDINGS, draw.uniforms, params);
  });
  // The batch's instance buffer (`mesh_storage.h:750`), written only when it changes.
  let written: Uint32Array | null = null;
  draw.buffers.get('transforms')?.writeEachDraw((object) => {
    const words = constantsOf(object).instances?.words ?? null;
    if (!words || words === written) return null;
    return (written = words);
  });
}

/**
 * `RD::RenderPrimitive` (`renderer_canvas_render_rd.cpp:355`), a strip's geometry already cut into triangles.
 * @canonical The three object that draws a canvas primitive type
 */
export function primitiveObject(
  primitive: CanvasPrimitive,
  geometry: THREE.BufferGeometry,
  material: THREE.Material
): Drawable {
  const object = objectOf(primitive, geometry, material);
  object.frustumCulled = false;
  return object;
}

function objectOf(
  primitive: CanvasPrimitive,
  geometry: THREE.BufferGeometry,
  material: THREE.Material
): Drawable {
  switch (primitive) {
    case 'points':
      return new THREE.Points(geometry, material);
    case 'lines':
      return new THREE.LineSegments(geometry, material);
    case 'line_strip':
      return new THREE.Line(geometry, material);
    case 'triangles':
    case 'triangle_strip':
      return new THREE.Mesh(geometry, material);
  }
}
