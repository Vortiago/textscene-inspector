import { describe, expect, it } from 'vitest';
import { floatWord } from '../math/floatBits.js';
import { IDENTITY_BASIS } from '../math/basis.js';
import { captureTarget, SH_FLOATS, type CaptureTap, type ProbeTetrahedra } from './lightmapCapture.js';

/** `Lightmap::BSP::EMPTY_LEAF` (light_storage.h:355). */
const BSP_EMPTY_LEAF = -2147483648;

/** One tetrahedron at the origin's corner, its points lit 1, 2, 3 and 4 in every L0 channel. */
function oneTetrahedron(bsp: number[]): ProbeTetrahedra {
  const sh = new Float32Array(4 * SH_FLOATS);
  for (let point = 0; point < 4; point++) sh.fill(point + 1, point * SH_FLOATS, point * SH_FLOATS + 4);
  return {
    points: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    tetrahedra: [0, 1, 2, 3],
    bsp: new Int32Array(bsp),
    sh,
  };
}

/** A node splitting at x = 2: the tetrahedron under it, nothing over it. */
const SPLIT = [floatWord(1), floatWord(0), floatWord(0), floatWord(2), BSP_EMPTY_LEAF, -1];

function tap(fields: Partial<CaptureTap>): CaptureTap {
  return {
    interior: false,
    bounds: { position: { x: -1, y: -1, z: -1 }, size: { x: 4, y: 4, z: 4 } },
    probes: oneTetrahedron(SPLIT),
    rotation: IDENTITY_BASIS,
    point: { x: 0.25, y: 0.25, z: 0.25 },
    ...fields,
  };
}

describe('LightStorage::lightmap_tap_sh_light (light_storage.cpp:1991-2039)', () => {
  it("weights each point's SH by its barycentric coordinate", () => {
    const sh = new Float32Array(SH_FLOATS);
    captureTarget([tap({})], sh);

    expect(sh[0]).toBeCloseTo(0.25 * 1 + 0.25 * 2 + 0.25 * 3 + 0.25 * 4, 6);
  });

  it('clamps a coordinate outside the tetrahedron to 0', () => {
    const sh = new Float32Array(SH_FLOATS);
    captureTarget([tap({ point: { x: 1.5, y: 0, z: 0 } })], sh);

    expect(sh[0]).toBeCloseTo(2, 6);
  });

  it('taps nothing in an empty leaf', () => {
    const sh = new Float32Array(SH_FLOATS).fill(9);
    const bounds = { position: { x: -1, y: -1, z: -1 }, size: { x: 8, y: 4, z: 4 } };
    captureTarget([tap({ bounds, point: { x: 3, y: 0, z: 0 } })], sh);

    expect([...sh]).toEqual(new Array(SH_FLOATS).fill(0));
  });
});

describe('RendererSceneCull::_update_instance_lightmap_captures (renderer_scene_cull.cpp:2053-2132)', () => {
  it("averages the lightmaps' taps by their blend", () => {
    const sh = new Float32Array(SH_FLOATS);

    expect(captureTarget([tap({}), tap({ point: { x: 0.5, y: 0.25, z: 0.25 } })], sh)).toBe(true);
    expect(sh[0]).toBeGreaterThan(2.5);
    expect(sh[0]).toBeLessThan(2.75);
  });

  it('skips a lightmap whose bounds miss the point', () => {
    const sh = new Float32Array(SH_FLOATS);

    expect(captureTarget([tap({ point: { x: 5, y: 0, z: 0 } })], sh)).toBe(false);
  });

  it('lets an interior lightmap replace the exteriors before it and skip those after', () => {
    const exterior = tap({ point: { x: 1.5, y: 0, z: 0 } });
    const interior = tap({ interior: true });
    const sh = new Float32Array(SH_FLOATS);

    captureTarget([exterior, interior, exterior], sh);
    expect(sh[0]).toBeCloseTo(2.5, 5);
  });
});
