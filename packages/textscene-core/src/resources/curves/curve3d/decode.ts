import { parsePackedVector3Array } from '../../shapes/packedArray';
import { bezierInterpolatef } from '../../../godot/math/math.js';
import { storedReal, storedVector3 } from '../../../godot/math/real.js';
import { CURVE3D_DATA } from '../shared/bezierData';
import type { ResourceKind } from '../../reading';
import { readControlPoints, resizeLoadedBezierPoints, type BezierCurveReader } from '../shared/bezierCurve';
import { strToVar } from '../../../godot/variant/strToVar.js';
import type { VariantValue } from '../../../godot/variant/variantValue.js';
import { canAssignTypedElement, castVariant } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE as T } from '../../../godot/variant/variantType.js';
import { boolSlotValue, writtenScalarSlotValue } from '../../../godot/variant/variantBool.js';
import { CURVE_3D_BAKE_INTERVAL } from '../../../godot/scene/curve.js';
import type { Curve3DData, Curve3DControlPoint, Curve3DSample, Curve3DSampler } from './types';

const CURVE3D: BezierCurveReader<Curve3DControlPoint> = {
  format: CURVE3D_DATA,
  parse: parsePackedVector3Array,
  pointAt: (flat, base) => ({
    in: { x: flat[base + 0]!, y: flat[base + 1]!, z: flat[base + 2]! },
    out: { x: flat[base + 3]!, y: flat[base + 4]!, z: flat[base + 5]! },
    position: { x: flat[base + 6]!, y: flat[base + 7]!, z: flat[base + 8]! },
  }),
  origin: () => ({
    in: { x: 0, y: 0, z: 0 },
    out: { x: 0, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 },
  }),
};

// variant_parser.cpp:1407 and array.cpp:253-266
function loadedTiltArray(value: VariantValue): VariantValue {
  if (value.type !== T.ARRAY || !value.elementType) return value;
  const type = 'builtin' in value.elementType ? value.elementType.builtin : T.OBJECT;
  const elements = value.elements.every((element) => canAssignTypedElement(element, value.elementType))
    ? value.elements.map((element) => castVariant(element, type))
    : [];
  return { type: T.ARRAY, elements };
}

function readTilts(data: string | undefined, count: number): number[] {
  if (!data || !count) return [];
  const dict = strToVar(data);
  if (dict.type !== T.DICTIONARY) return [];
  for (let i = dict.entries.length - 1; i >= 0; i--) {
    const [key, value] = dict.entries[i]!;
    if ((key.type === T.STRING || key.type === T.STRING_NAME) && key.value === 'tilts') {
      // curve.cpp:2291, variant.cpp:2167-2172
      const tilts = castVariant(loadedTiltArray(value), T.PACKED_FLOAT32_ARRAY);
      return tilts.type === T.PACKED_FLOAT32_ARRAY ? tilts.value.slice(0, count) : [];
    }
  }
  return [];
}

export const CURVE_3D: ResourceKind<Curve3DData> = {
  name: CURVE3D_DATA.className,
  accepts: (type) => type === CURVE3D_DATA.className,
  decode: ({ properties }) => {
    const data = properties._data;
    const authored = readControlPoints(data, CURVE3D);
    const points = resizeLoadedBezierPoints(authored, properties.point_count, CURVE3D.origin);
    const tiltCount = Math.min(points.length, authored.length);
    let tilts: number[] | undefined;
    return {
      points,
      get tilts() {
        return (tilts ??= readTilts(data, tiltCount));
      },
      bakeInterval: storedReal(writtenScalarSlotValue(properties.bake_interval) ?? CURVE_3D_BAKE_INTERVAL),
      upVectorEnabled: boolSlotValue(properties.up_vector_enabled) !== false,
    };
  },
};

/**
 * Tessellate control points into a polyline sampler. Straight spans (both
 * tangents zero) become a single segment; curved spans are subdivided into
 * `segmentsPerSpan` cubic-Bézier steps. Degenerate input (0 or 1 points) yields
 * a zero-length sampler that still reports the lone point's position.
 */
export function tessellateCurve3D(points: Curve3DControlPoint[], segmentsPerSpan = 16): Curve3DSampler {
  const flat: number[] = [];
  if (points.length > 0) {
    const first = points[0]!.position;
    flat.push(first.x, first.y, first.z);
    for (let i = 0; i + 1 < points.length; i++) {
      appendSpan(flat, points[i]!, points[i + 1]!, segmentsPerSpan);
    }
  }

  const vertexCount = flat.length / 3;
  const cum: number[] = new Array(vertexCount).fill(0);
  for (let i = 1; i < vertexCount; i++) {
    const dx = flat[i * 3]! - flat[(i - 1) * 3]!;
    const dy = flat[i * 3 + 1]! - flat[(i - 1) * 3 + 1]!;
    const dz = flat[i * 3 + 2]! - flat[(i - 1) * 3 + 2]!;
    cum[i] = cum[i - 1]! + Math.hypot(dx, dy, dz);
  }
  const length = vertexCount > 0 ? cum[vertexCount - 1]! : 0;

  function sampleAt(distance: number): Curve3DSample {
    if (vertexCount === 0) return { x: 0, y: 0, z: 0, tangent: { x: 0, y: 0, z: 0 } };
    if (vertexCount === 1) {
      return { x: flat[0]!, y: flat[1]!, z: flat[2]!, tangent: { x: 0, y: 0, z: 0 } };
    }
    const d = Math.max(0, Math.min(length, distance));
    let i = 1;
    while (i < vertexCount && cum[i]! < d) i++;
    const i0 = i - 1;
    const i1 = Math.min(i, vertexCount - 1);
    const segLen = cum[i1]! - cum[i0]!;
    const t = segLen > 0 ? (d - cum[i0]!) / segLen : 0;
    const x0 = flat[i0 * 3]!;
    const y0 = flat[i0 * 3 + 1]!;
    const z0 = flat[i0 * 3 + 2]!;
    const x1 = flat[i1 * 3]!;
    const y1 = flat[i1 * 3 + 1]!;
    const z1 = flat[i1 * 3 + 2]!;
    let tx = x1 - x0;
    let ty = y1 - y0;
    let tz = z1 - z0;
    const len = Math.hypot(tx, ty, tz);
    if (len > 0) {
      tx /= len;
      ty /= len;
      tz /= len;
    }
    return {
      x: x0 + (x1 - x0) * t,
      y: y0 + (y1 - y0) * t,
      z: z0 + (z1 - z0) * t,
      tangent: { x: tx, y: ty, z: tz },
    };
  }

  return { points: flat, length, sampleAt };
}

/**
 * Append a span's vertices (excluding its start, already pushed) to `flat`. Each point is a
 * `Vector3` of floats and `Vector3::bezier_interpolate` (`vector3.h:322-328`) takes the float
 * `Math::bezier_interpolate`, so the points and each step round to single precision.
 */
function appendSpan(
  flat: number[],
  a: Curve3DControlPoint,
  b: Curve3DControlPoint,
  segmentsPerSpan: number
): void {
  const straight =
    a.out.x === 0 && a.out.y === 0 && a.out.z === 0 && b.in.x === 0 && b.in.y === 0 && b.in.z === 0;
  if (straight) {
    flat.push(b.position.x, b.position.y, b.position.z);
    return;
  }
  const p0 = storedVector3(a.position);
  const out = storedVector3(a.out);
  const p3 = storedVector3(b.position);
  const inHandle = storedVector3(b.in);
  const p1 = storedVector3({ x: p0.x + out.x, y: p0.y + out.y, z: p0.z + out.z });
  const p2 = storedVector3({ x: p3.x + inHandle.x, y: p3.y + inHandle.y, z: p3.z + inHandle.z });
  const steps = Math.max(1, segmentsPerSpan);
  for (let s = 1; s <= steps; s++) {
    const t = storedReal(s / steps);
    flat.push(
      bezierInterpolatef(p0.x, p1.x, p2.x, p3.x, t),
      bezierInterpolatef(p0.y, p1.y, p2.y, p3.y, t),
      bezierInterpolatef(p0.z, p1.z, p2.z, p3.z, t)
    );
  }
}
