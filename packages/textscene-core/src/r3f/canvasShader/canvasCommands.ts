import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Rgba } from '../../godot/math/math';
import { rect2Intersection, type Rect2 } from '../../godot/math/rect2';
import { bottomUpV } from '../../godot/math/uv';
import {
  equalTransform2D,
  multiplyTransform2DInto,
  mutableTransform2D,
  TRANSFORM2D_IDENTITY,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../../godot/math/transform2d';
import type { Vector2 } from '../../godot/math/vector';
import {
  CANVAS_CUSTOM_ARRAYS,
  CUSTOM_ARRAY_LANES,
  fourCustomLanes,
} from '../../godot/rendering/meshArrayFormat';
import { geometryPrimitive } from '../../resources/meshes/godotSurface';
import { fullIndexCount } from '../../resources/meshes/surfaceLods';
import type { MultiMeshInstance } from '../../resources/meshes/multimesh';
import type { AtlasCellRects } from '../../resources/useTexture2D';
import type { CanvasVertexArrays, CanvasVertexSkin } from '../../shaders/canvas/canvasAttributes';
import { canvasInstances, type CanvasInstances } from '../../shaders/canvas/canvasMultiMesh';
import { vertexStageBones } from '../../shaders/spatial/meshAttributes';
import {
  textureRectRegion,
  textureRectRegionInto,
  type MutableCanvasRectCommand,
} from '../../shaders/canvas/canvasRect';
import { customArrayAttribute } from '../../shaders/template/surfaceAttributes';
import { setGeometryBoxBound } from '../bounds';
import { transform2DFromThreeMatrix } from '../node2dTransform';
import type { CanvasSurface } from '../canvasMesh/canvasSurface';

/** `canvas_item_add_texture_rect_region` with a white modulate (`renderer_canvas_cull.cpp:1624`). */
export interface CanvasRectRegion {
  /** In the item's pixels. */
  readonly rect: Rect2;
  /** In the texture's texels. */
  readonly source: Rect2;
  readonly clipUv: boolean;
  /** Whether the texture's x runs along the rect's y, as a transposed tile draws. */
  readonly transpose?: boolean;
}

/** @canonical An unscaled AtlasTexture.draw at the origin, atlas_texture.cpp:158-163 */
export function atlasDraw({ cell, region, filterClip }: AtlasCellRects): CanvasRectRegion {
  return {
    rect: region,
    source: { ...region, x: cell.x + region.x, y: cell.y + region.y },
    clipUv: filterClip,
  };
}

/** `AtlasTexture::get_rect_region` (`atlas_texture.cpp:193-224`): the rect on the atlas, or null for none. */
export function atlasRectRegion(
  { rect, source, transpose }: CanvasRectRegion,
  atlas: AtlasCellRects
): CanvasRectRegion | null {
  const { cell, region, defaultSourceSize = region } = atlas;
  const { w, h } = source.w === 0 && source.h === 0 ? defaultSourceSize : source;
  if (w === 0 || h === 0) return null;
  const moved = { x: source.x + cell.x, y: source.y + cell.y, w, h };
  const clipped = rect2Intersection(
    { x: cell.x + region.x, y: cell.y + region.y, w: region.w, h: region.h },
    moved
  );
  if (clipped.w === 0 && clipped.h === 0) return null;
  const scaleX = rect.w / w;
  const scaleY = rect.h / h;
  const offsetX = clipped.x - moved.x + (scaleX < 0 ? clipped.w - moved.w : 0);
  const offsetY = clipped.y - moved.y + (scaleY < 0 ? clipped.h - moved.h : 0);
  return {
    rect: {
      x: rect.x + offsetX * scaleX,
      y: rect.y + offsetY * scaleY,
      w: clipped.w * scaleX,
      h: clipped.h * scaleY,
    },
    source: clipped,
    clipUv: atlas.filterClip,
    ...(transpose && { transpose }),
  };
}

/** A mesh or multimesh command: its arrays, and where it sits in the item. */
interface CanvasMeshCommand {
  readonly arrays: CanvasVertexArrays;
  /** `CommandMesh::transform` (`renderer_canvas_render_rd.cpp:2767`), the identity when absent. */
  readonly transform?: Transform2DColumns;
  /** Receives the object that draws the arrays, which a skin deforms before each render. */
  readonly meshRef?: CanvasSurface['meshRef'];
  readonly isUntextured?: boolean;
}

/** An item's command that a canvas_item shader draws through Godot's canvas template. */
export type CanvasShaderCommand =
  | {
      readonly kind: 'rect';
      readonly region: CanvasRectRegion;
      readonly modulate: Rgba;
      /** The union of all animation slices, or null if the atlas clips every slice. */
      readonly sliceBounds?: Rect2 | null;
    }
  | ({ readonly kind: 'mesh' } & CanvasMeshCommand)
  | ({ readonly kind: 'multimesh'; readonly instances: CanvasInstances } & CanvasMeshCommand);

/** Scratch of one corner, overwritten by the next. */
const corner = new THREE.Vector3();

// The camera culls by these bounds, as Godot culls an off-view item rect (`renderer_canvas_cull.cpp:259`).
/**
 * Bounds `object` by the item rect of `commands`, which a canvas group's region reads.
 * @canonical Bound a canvas shader batch by its item rect
 * @notPerFrame a batch creates bounds once. Rects update via writeRectRun, meshes via boundAgain.
 */
export function boundByItem(
  object: THREE.Object3D & { geometry: THREE.BufferGeometry },
  commands: readonly CanvasShaderCommand[],
  regions?: readonly MutableCanvasRectCommand[]
): void {
  setGeometryBoxBound(object, true);
  object.geometry.boundingBox = new THREE.Box3();
  object.geometry.boundingSphere = new THREE.Sphere();
  object.frustumCulled = true;
  if (regions) return writeRectRun(object.geometry, regions, commands, 0);
  const { boundingBox, boundingSphere } = object.geometry;
  for (let i = 0; i < commands.length; i++) growItemBox(boundingBox, commands[i]!);
  boundingBox.getBoundingSphere(boundingSphere);
}

/**
 * A mesh batch draws one command. Its instances can move while its arrays stay the same.
 * @perFrame
 */
export function boundAgain(geometry: THREE.BufferGeometry, command: CanvasShaderCommand): void {
  const box = geometry.boundingBox!.makeEmpty();
  growItemBox(box, command);
  box.getBoundingSphere(geometry.boundingSphere!);
}

/**
 * The batch and its bounds read the same region after Godot has applied flips and the transpose.
 * @perFrame
 */
export function writeRectRun(
  geometry: THREE.BufferGeometry,
  regions: readonly MutableCanvasRectCommand[],
  commands: readonly CanvasShaderCommand[],
  first: number
): void {
  const box = geometry.boundingBox!.makeEmpty();
  for (let i = 0; i < regions.length; i++) {
    const command = commands[first + i];
    if (command?.kind !== 'rect')
      throw new Error(
        `expected a rect at command ${first + i} of the batch layout, got ${command?.kind ?? 'no command'}`
      );
    const { region, modulate } = command;
    const written = textureRectRegionInto(regions[i]!, region.rect, region.source, modulate, region);
    if (command.sliceBounds !== null) growByRect(box, command.sliceBounds ?? written.rect);
  }
  box.getBoundingSphere(geometry.boundingSphere!);
}

/** renderer_canvas_cull.cpp:1638 */
function growByRect({ min, max }: THREE.Box3, { x, y, w, h }: Rect2): void {
  // Expanding two Vector3 corners can make V8 box a fractional coordinate per rect.
  const right = x + w;
  const bottom = -(y + h);
  min.set(Math.min(min.x, x, right), Math.min(min.y, -y, bottom), 0);
  max.set(Math.max(max.x, x, right), Math.max(max.y, -y, bottom), 0);
}

/** The view follows writes to this slice of the instance buffer, including writes made in place. */
const instanceFloats = perObject(
  (words: Uint32Array) => new Float32Array(words.buffer, words.byteOffset, words.length),
  { stamp: (words) => words.length }
);

/**
 * Grows `box` by `command` as `Item::get_rect` does (`renderer_canvas_render.cpp:59-86`), with three's y.
 * @perFrame
 */
function growItemBox(box: THREE.Box3, command: CanvasShaderCommand): void {
  if (command.kind === 'rect') {
    if (command.sliceBounds !== undefined) {
      if (command.sliceBounds) growByRect(box, command.sliceBounds);
      return;
    }
    const { rect, source } = command.region;
    growByRect(box, textureRectRegion(rect, source, command.modulate, command.region).rect);
    return;
  }
  const { transform = TRANSFORM2D_IDENTITY } = command;
  if (command.kind === 'mesh') {
    const { points } = command.arrays;
    for (let i = 0; i < points.length; i++) growByPoint(box, transform, points[i]!.x, points[i]!.y);
    return;
  }
  // The mesh's rect at each instance, as `multimesh_get_aabb` bounds it.
  const rect = pointsBox(meshRect, command.arrays.points);
  if (rect.isEmpty()) return;
  const { min, max } = rect;
  const { count, words } = command.instances;
  const floats = instanceFloats(words);
  const stride = floats.length / count;
  for (let instance = 0; instance < count; instance++) {
    // A hidden particle lies at infinity (particles_copy.glsl:213), and bounds nothing.
    if (!Number.isFinite(floats[instance * stride + 3]!)) continue;
    const placed = instanceTransformInto(instancePlacement, floats, instance * stride);
    multiplyTransform2DInto(placed, transform, placed);
    growByPoint(box, placed, min.x, min.y);
    growByPoint(box, placed, min.x, max.y);
    growByPoint(box, placed, max.x, min.y);
    growByPoint(box, placed, max.x, max.y);
  }
}

/** Scratch of the mesh rect of one multimesh command, overwritten by the next. */
const meshRect = new THREE.Box2();

/** Scratch of one instance's placement, overwritten by the next. */
const instancePlacement = mutableTransform2D();

/** Grows `box` by the point `x`, `y` of Godot's frame, placed by `transform`, in three's y. */
function growByPoint(box: THREE.Box3, transform: Transform2DColumns, x: number, y: number): void {
  const { a, b, c, d, tx, ty } = transform;
  box.expandByPoint(corner.set(a * x + c * y + tx, 0 - (b * x + d * y + ty), 0));
}

/** Writes the box of `points` in Godot's frame to `box`, which the caller owns. */
function pointsBox(box: THREE.Box2, points: readonly Vector2[]): THREE.Box2 {
  box.makeEmpty();
  for (let i = 0; i < points.length; i++) box.expandByPoint(point.set(points[i]!.x, points[i]!.y));
  return box;
}

/** Scratch of one point of `pointsBox`, overwritten by the next. */
const point = new THREE.Vector2();

/** The `TRANSFORM_2D` rows at `offset` (`mesh_storage.cpp:1927-1934`) as a transform, written into `out`. */
function instanceTransformInto(
  out: MutableTransform2D,
  rows: Float32Array,
  offset: number
): MutableTransform2D {
  out.a = rows[offset]!;
  out.c = rows[offset + 1]!;
  out.tx = rows[offset + 3]!;
  out.b = rows[offset + 4]!;
  out.d = rows[offset + 5]!;
  out.ty = rows[offset + 7]!;
  return out;
}

/** Each surface white (`polygon_2d.cpp:401`), at the transform its placement gives. */
export function surfaceCommands(surfaces: readonly CanvasSurface[]): CanvasShaderCommand[] {
  return surfaces.map((surface) => ({
    kind: 'mesh',
    arrays: vertexArraysOf(surface.geometry, surface.arrayColor, THREE_FRAME_Y),
    ...placedCommand(surface),
  }));
}

/** The command of each mesh geometry, read from the source: its y already runs down, as Godot's. */
export function meshCommands(geometries: readonly THREE.BufferGeometry[]): CanvasShaderCommand[] {
  return geometries.map((geometry) => ({
    kind: 'mesh',
    arrays: vertexArraysOf(geometry, undefined, GODOT_FRAME_Y),
  }));
}

/** A multimesh command a surface, each of every instance (`renderer_canvas_render_rd.cpp:3187-3212`). */
export function multiMeshCommands(
  geometries: readonly THREE.BufferGeometry[],
  instances: readonly MultiMeshInstance[],
  transform?: Transform2DColumns
): CanvasShaderCommand[] {
  if (instances.length === 0) return [];
  return instancedCommands(geometries, canvasInstances(instances), transform);
}

/** A multimesh command a surface over `instances`, which may move (renderer_canvas_render_rd.cpp:2802). */
export function instancedCommands(
  geometries: readonly THREE.BufferGeometry[],
  instances: CanvasInstances,
  transform?: Transform2DColumns
): CanvasShaderCommand[] {
  if (instances.count === 0) return [];
  return geometries.map((geometry) => ({
    kind: 'multimesh',
    arrays: vertexArraysOf(geometry, undefined, GODOT_FRAME_Y),
    instances,
    ...(transform && { transform }),
  }));
}

/** The sign that turns a geometry's y into Godot's, which runs down: three's runs up. */
const THREE_FRAME_Y = -1;
const GODOT_FRAME_Y = 1;

/** Scratch of one placement, overwritten by the next. */
const placement = new THREE.Matrix4();
const UNSCALED: [number, number, number] = [1, 1, 1];
const ORIGIN: [number, number, number] = [0, 0, 0];

/** A surface's placement in three's frame as Godot's transform, its skin's receiver and its texture. */
function placedCommand({
  position,
  scale,
  matrix,
  meshRef,
  isUntextured,
}: CanvasSurface): Partial<CanvasMeshCommand> {
  const placed =
    matrix ??
    (position || scale
      ? placement.makeScale(...(scale ?? UNSCALED)).setPosition(...(position ?? ORIGIN))
      : null);
  return {
    ...(placed && { transform: transform2DFromThreeMatrix(placed) }),
    ...(meshRef && { meshRef }),
    ...(isUntextured && { isUntextured }),
  };
}

/** The arrays of a geometry in Godot's frame, its y times `ySign`, v down from the top. */
function vertexArraysOf(
  geometry: THREE.BufferGeometry,
  arrayColor: Rgba | undefined,
  ySign: number
): CanvasVertexArrays {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const color = geometry.getAttribute('color');
  const points: Vector2[] = [];
  const uvs: Vector2[] = [];
  const colors: Rgba[] = arrayColor && !color ? [arrayColor] : [];
  for (let i = 0; i < position.count; i++) {
    points.push({ x: position.getX(i), y: ySign * position.getY(i) });
    if (uv) uvs.push({ x: uv.getX(i), y: bottomUpV(uv.getY(i)) });
    if (color)
      colors.push({
        r: color.getX(i),
        g: color.getY(i),
        b: color.getZ(i),
        a: color.itemSize === 4 ? color.getW(i) : 1,
      });
  }
  const index = geometry.getIndex();
  const customs = CANVAS_CUSTOM_ARRAYS.map((custom) => customLanes(geometry, customArrayAttribute(custom)));
  const skin = skinOf(geometry);
  return {
    primitive: geometryPrimitive(geometry),
    ...(index && { indices: Array.from(index.array.subarray(0, fullIndexCount(geometry))) }),
    points,
    colors,
    uvs,
    ...(customs.some(Boolean) && { customs }),
    ...(skin && { skin }),
  };
}

/** The bones and weights of `geometry`, four of each a point, or undefined for none. */
function skinOf(geometry: THREE.BufferGeometry): CanvasVertexSkin | undefined {
  const bones = vertexStageBones(geometry);
  if (!bones) return undefined;
  return {
    bones: Uint32Array.from(bones.indices.array as ArrayLike<number>),
    weights: Float32Array.from(bones.weights.array as ArrayLike<number>),
  };
}

/** The custom array `name` in four float lanes a point: its own array when it holds them, else a copy. */
function customLanes(geometry: THREE.BufferGeometry, name: string): Float32Array | undefined {
  const attribute = geometry.getAttribute(name);
  if (!attribute) return undefined;
  // Shared, not copied: the surface loader writes four float lanes once, and a draw only reads them.
  if (isFourFloatLanes(attribute)) return attribute.array;
  return fourCustomLanes(attribute.count, Math.min(attribute.itemSize, CUSTOM_ARRAY_LANES), (point, lane) =>
    attribute.getComponent(point, lane)
  );
}

const isFourFloatLanes = (
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
): attribute is THREE.BufferAttribute & { array: Float32Array } =>
  !(attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute &&
  attribute.itemSize === CUSTOM_ARRAY_LANES &&
  attribute.array instanceof Float32Array &&
  attribute.array.length === attribute.count * CUSTOM_ARRAY_LANES;

/** Whether two command lists draw the same batches: kinds, meshes, places, receivers, textures, counts. */
export function sameCommandLayout(
  a: readonly CanvasShaderCommand[],
  b: readonly CanvasShaderCommand[]
): boolean {
  return (
    a.length === b.length &&
    a.every((command, index) => {
      const other = b[index]!;
      if (command.kind === 'rect') return other.kind === 'rect';
      if (other.kind !== command.kind || other.arrays !== command.arrays) return false;
      if (other.meshRef !== command.meshRef || other.isUntextured !== command.isUntextured) return false;
      if (!samePlace(command.transform, other.transform)) return false;
      return instanceCountOf(command) === instanceCountOf(other);
    })
  );
}

function samePlace(p: Transform2DColumns | undefined, q: Transform2DColumns | undefined): boolean {
  return p === q || (p !== undefined && q !== undefined && equalTransform2D(p, q));
}

/** How many times a command draws its arrays: once for a mesh or a rect. */
function instanceCountOf(command: CanvasShaderCommand): number {
  return command.kind === 'multimesh' ? command.instances.count : 1;
}
