import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NO_SIDECAR } from './testing/noSidecar';
import { blendShapeWeightWords } from '../../../shaders/spatial/blendShapeWords';
import { shapeTangentsOf } from '../../../shaders/spatial/shapeTangents';
import { expectLanes, importedGeometry, importedSurface, lanesOf, QUAD } from './testing/importedSurface';

describe('a TANGENT target on a surface without tangents', () => {
  it("generates each blend shape's tangents over its target's TANGENT", async () => {
    const geometry = await importedGeometry({
      ...QUAD,
      targets: [
        {
          POSITION: [0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0],
          NORMAL: Array(4).fill([-0.5, 0, 0]).flat(),
          TANGENT: Array(4).fill([0, 1, 0]).flat(),
        },
      ],
    });
    const base = lanesOf(geometry.getAttribute('tangent'));
    const offsets = lanesOf(shapeTangentsOf(geometry)?.[0]);
    const whole = offsets.map((offset, lane) => base[Math.floor(lane / 3) * 4 + (lane % 3)]! + offset);

    expectLanes(whole, Array(4).fill([0.894423068, 0, 0.447221845]).flat());
  });

  it('moves the made-up tangents of a surface without UVs by its TANGENT target', async () => {
    const { uvs: _uvs, ...noUvs } = QUAD;
    const target = { POSITION: Array(12).fill(0), TANGENT: Array(4).fill([0.5, 0, 0]).flat() };
    const geometry = await importedGeometry({ ...noUvs, targets: [target] });
    const base = lanesOf(geometry.getAttribute('tangent'));
    const offsets = lanesOf(shapeTangentsOf(geometry)?.[0]);
    const whole = new THREE.Vector3(...[0, 1, 2].map((lane) => base[lane]! + offsets[lane]!)).normalize();

    // Godot 4.6.3 reads (0.44716, -0.89445, -0.00006) back from its 16-bit tangent lanes.
    expectLanes(whole.toArray(), [0.4472136, -0.8944272, 0]);
  });

  it('fails the load for a TANGENT target when the sidecar turns meshes/ensure_tangents off', async () => {
    const surface = { ...QUAD, targets: [{ TANGENT: Array(4).fill([0, 1, 0]).flat() }] };

    await expect(importedSurface(surface, { ...NO_SIDECAR, ensuresTangents: false })).rejects.toThrow(
      /TANGENT target/
    );
  });
});

describe('a TANGENT target on a surface with tangents', () => {
  it('keeps its own', async () => {
    const tangents = Array(4).fill([0, 1, 0, -1]).flat();
    const geometry = await importedGeometry({ ...QUAD, tangents });

    expectLanes(lanesOf(geometry.getAttribute('tangent')), tangents);
  });

  it("gives each blend shape its target's tangents, as offsets from the base's", async () => {
    const tangents = Array(4).fill([1, 0, 0, 1]).flat();
    const turned = Array(4).fill([-1, 0, 1]).flat();
    const geometry = await importedGeometry({ ...QUAD, tangents, targets: [{ TANGENT: turned }] });

    expectLanes(lanesOf(shapeTangentsOf(geometry)?.[0]), turned);
  });

  it("keeps the base's tangents for a blend shape whose target holds none", async () => {
    const tangents = Array(4).fill([1, 0, 0, 1]).flat();
    const geometry = await importedGeometry({
      ...QUAD,
      tangents,
      targets: [{ TANGENT: Array(4).fill([-1, 0, 1]).flat() }, { POSITION: Array(12).fill(0) }],
    });

    expectLanes(lanesOf(shapeTangentsOf(geometry)?.[1]), Array(12).fill(0));
  });

  it('holds no shape tangents when no target holds any', async () => {
    const tangents = Array(4).fill([1, 0, 0, 1]).flat();
    const geometry = await importedGeometry({
      ...QUAD,
      tangents,
      targets: [{ POSITION: Array(12).fill(0) }],
    });

    expect(shapeTangentsOf(geometry)).toBeUndefined();
  });

  it('draws a blend shape whose target holds tangents alone', async () => {
    const tangents = Array(4).fill([1, 0, 0, 1]).flat();
    const mesh = await importedSurface({
      ...QUAD,
      tangents,
      targets: [{ TANGENT: Array(4).fill([-1, 0, 1]).flat() }],
    });

    expect(blendShapeWeightWords(mesh)[0]).toBe(new Uint32Array(new Float32Array([1]).buffer)[0]);
  });
});
