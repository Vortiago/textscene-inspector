import { describe, expect, it } from 'vitest';
import { surfaceLods } from '../../meshes/surfaceLods';
import { importedSurface } from './testing/importedSurface';
import { NO_SIDECAR } from './testing/noSidecar';
import measured from './importLods.godot.json';

const sphere = measured.cases.find((surface) => surface.name === 'sphere')!;

describe('addImportLods', () => {
  it("asks for each mesh's settings by its import id", async () => {
    const asked: string[] = [];
    await importedSurface(sphere, {
      ...NO_SIDECAR,
      lodGeneration: { normalMergeAngle: (meshId) => (asked.push(meshId), 20) },
    });

    expect(asked).toEqual(['_mesh']);
  });

  it('leaves a mesh the settings give no LODs without LODs', async () => {
    const mesh = await importedSurface(sphere, {
      ...NO_SIDECAR,
      lodGeneration: { normalMergeAngle: () => null },
    });

    expect(surfaceLods(mesh.geometry)).toBeUndefined();
    expect(mesh.geometry.drawRange.count).toBe(Infinity);
  });

  it('keeps the full surface in the draw range', async () => {
    const mesh = await importedSurface(sphere);

    expect(mesh.geometry.drawRange.count).toBe(sphere.indices.length);
  });
});
