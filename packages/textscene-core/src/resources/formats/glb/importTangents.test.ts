import { describe, expect, it } from 'vitest';
import { NO_SIDECAR } from './testing/noSidecar';
import { shapeTangentsOf } from '../../../shaders/spatial/shapeTangents';
import { expectLanes, importedGeometry, lanesOf, QUAD } from './testing/importedSurface';

describe('a GLB surface without tangents', () => {
  it("imports with the tangents Godot's import generates", async () => {
    const geometry = await importedGeometry(QUAD);

    expectLanes(lanesOf(geometry.getAttribute('tangent')), [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
  });

  it("keeps the base's tangents for a blend shape that moves nothing", async () => {
    const geometry = await importedGeometry({ ...QUAD, targets: [{ POSITION: Array(12).fill(0) }] });

    expectLanes(lanesOf(shapeTangentsOf(geometry)?.[0]), Array(12).fill(0));
  });

  it('imports none when the sidecar turns meshes/ensure_tangents off', async () => {
    const geometry = await importedGeometry(QUAD, { ...NO_SIDECAR, ensuresTangents: false });

    expect(geometry.getAttribute('tangent')).toBeUndefined();
  });

  it('imports none without UVs: the renderer makes up the tangent the import would', async () => {
    const { uvs: _, ...withoutUvs } = QUAD;
    const geometry = await importedGeometry(withoutUvs);

    expect(geometry.getAttribute('tangent')).toBeUndefined();
  });

  it('gives each blend shape the tangents of its moved surface', async () => {
    const geometry = await importedGeometry({
      ...QUAD,
      targets: [
        { POSITION: [0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0], NORMAL: Array(4).fill([-0.5, 0, 0]).flat() },
      ],
    });
    const base = lanesOf(geometry.getAttribute('tangent'));
    const offsets = lanesOf(shapeTangentsOf(geometry)?.[0]);
    const whole = offsets.map((offset, lane) => base[Math.floor(lane / 3) * 4 + (lane % 3)]! + offset);

    // Godot 4.6.3's shape tangent of this surface: `importTangents.godot.json`, case quad-blend-shape.
    expectLanes(whole, Array(4).fill([0.894423068, 0, 0.447221845]).flat());
  });
});
