import type { Aabb } from '../math/aabb.js';
import type { BasisComponents } from '../math/basis.js';
import { basisRotateSh } from '../math/basisRotateSh.js';
import { floatOfWord } from '../math/floatBits.js';
import type { Vector3 } from '../math/vector.js';

/** Nine RGBA spherical harmonics coefficients, as `LightmapCaptureData` holds them. */
export const SH_FLOATS = 36;

/** `Lightmap::BSP::EMPTY_LEAF` (light_storage.h:355). */
export const BSP_EMPTY_LEAF = -2147483648;

/** `Lightmap::BSP`: four plane floats by their bits, then `over` and `under`. */
const BSP_NODE_INTS = 6;

/** A bake's capture probes, in the LightmapGI's space. */
export interface ProbeTetrahedra {
  readonly points: Float32Array;
  readonly tetrahedra: ArrayLike<number>;
  readonly bsp: Int32Array;
  /** `SH_FLOATS` for each point. */
  readonly sh: Float32Array;
}

/** `LightStorage::lightmap_tap_sh_light` (light_storage.cpp:1991-2039) into `out`. */
export function tapShLight(probes: ProbeTetrahedra, point: Vector3, out: Float32Array): void {
  out.fill(0);
  const { points, tetrahedra, bsp, sh } = probes;
  if (!points.length || !bsp.length || !tetrahedra.length) return;
  const leaf = bspLeaf(bsp, point);
  if (leaf === BSP_EMPTY_LEAF) return;
  const first = (Math.abs(leaf) - 1) * 4;
  const corners = [0, 1, 2, 3].map((corner) => tetrahedra[first + corner]!);
  const weights = tetrahedronBarycentric(points, corners, point);
  corners.forEach((index, corner) => {
    const weight = Math.min(Math.max(weights[corner]!, 0), 1);
    for (let i = 0; i < SH_FLOATS; i++) out[i]! += sh[index * SH_FLOATS + i]! * weight;
  });
}

function bspLeaf(bsp: Int32Array, point: Vector3): number {
  let node = 0;
  while (node >= 0) {
    const at = node * BSP_NODE_INTS;
    const [x, y, z, d] = [0, 1, 2, 3].map((i) => floatOfWord(bsp[at + i]!));
    // `Plane::is_point_over` (plane.h:101).
    const isOver = x! * point.x + y! * point.y + z! * point.z > d!;
    node = bsp[at + (isOver ? 4 : 5)]!;
  }
  return node;
}

/** `Geometry3D::tetrahedron_get_barycentric_coords` (geometry_3d.h:834-853). */
function tetrahedronBarycentric(points: Float32Array, [a, b, c, d]: number[], p: Vector3): number[] {
  const at = (index: number) => [points[index * 3]!, points[index * 3 + 1]!, points[index * 3 + 2]!];
  const [pa, pb, pc, pd] = [at(a!), at(b!), at(c!), at(d!)];
  const position = [p.x, p.y, p.z];
  const vap = sub(position, pa!);
  const vbp = sub(position, pb!);
  const vab = sub(pb!, pa!);
  const vac = sub(pc!, pa!);
  const vad = sub(pd!, pa!);
  const vbc = sub(pc!, pb!);
  const vbd = sub(pd!, pb!);
  const v6 = 1 / tripleProduct(vab, vac, vad);
  return [
    tripleProduct(vbp, vbd, vbc) * v6,
    tripleProduct(vap, vac, vad) * v6,
    tripleProduct(vap, vad, vab) * v6,
    tripleProduct(vap, vab, vac) * v6,
  ];
}

function sub(a: number[], b: number[]): number[] {
  return [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
}

/** `a.dot(b.cross(c))`. */
function tripleProduct(a: number[], b: number[], c: number[]): number {
  return (
    a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) +
    a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) +
    a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)
  );
}

/** One LightmapGI paired with the instance, and the instance's AABB centre in its space. */
export interface CaptureTap {
  readonly interior: boolean;
  readonly bounds: Aabb;
  readonly probes: ProbeTetrahedra;
  /** The LightmapGI's basis, orthonormalised. */
  readonly rotation: BasisComponents;
  readonly point: Vector3;
}

/** Scratch for one `captureTarget`, overwritten by the next. */
const tapped = new Float32Array(SH_FLOATS);
const accumulated = new Float32Array(SH_FLOATS);
const channel = new Array<number>(9);

/**
 * `_update_instance_lightmap_captures` (renderer_scene_cull.cpp:2053-2132): the blended SH of `taps`
 * into `out`. False, with `out` untouched, when no tap's bounds hold its point.
 */
export function captureTarget(taps: Iterable<CaptureTap>, out: Float32Array): boolean {
  let isInside = false;
  let blendSum = 0;
  accumulated.fill(0);
  for (const tap of taps) {
    if (isInside && !tap.interior) continue;
    if (!hasPoint(tap.bounds, tap.point)) continue;
    tapShLight(tap.probes, tap.point, tapped);
    rotateChannels(tap.rotation);
    const blend = boundsBlend(tap.bounds, tap.point);
    if (tap.interior && !isInside) {
      accumulated.fill(0);
      blendSum = 0;
      isInside = true;
    }
    for (let i = 0; i < SH_FLOATS; i++) accumulated[i]! += tapped[i]! * blend;
    blendSum += blend;
  }
  if (blendSum <= 0) return false;
  for (let i = 0; i < SH_FLOATS; i++) out[i] = accumulated[i]! / blendSum;
  return true;
}

/** `AABB::has_point` (aabb.h:327-347). */
function hasPoint({ position, size }: Aabb, { x, y, z }: Vector3): boolean {
  return (
    x >= position.x &&
    y >= position.y &&
    z >= position.z &&
    x <= position.x + size.x &&
    y <= position.y + size.y &&
    z <= position.z + size.z
  );
}

/** Each of the red, green and blue SH turned by `rotation`; alpha stays. */
function rotateChannels(rotation: BasisComponents): void {
  for (let c = 0; c < 3; c++) {
    for (let j = 0; j < 9; j++) channel[j] = tapped[j * 4 + c]!;
    basisRotateSh(rotation, channel);
    for (let j = 0; j < 9; j++) tapped[j * 4 + c] = channel[j]!;
  }
}

/** The weight that fades a tap out toward the bounds' faces, rounded at the corners. */
function boundsBlend({ position, size }: Aabb, point: Vector3): number {
  const inner = [
    ((point.x - position.x) / size.x) * 2 - 1,
    ((point.y - position.y) / size.y) * 2 - 1,
    ((point.z - position.z) / size.z) * 2 - 1,
  ];
  const edge = Math.max(...inner.map(Math.abs));
  const rounded = Math.hypot(...inner) + (edge - Math.hypot(...inner)) * edge;
  return Math.max(0, 1 - rounded * rounded);
}
