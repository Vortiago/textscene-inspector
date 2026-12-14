import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as godot from '../godot-ref/run.mjs';
import { checkShadowCounts, shadowScene } from './shadowReference.mjs';

function pose() {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 4000);
  const light = new THREE.DirectionalLight();
  light.matrixWorld.set(0, 1, 0, 2, -1, 0, 0, 3, 0, 0, 1, 4, 0, 0, 0, 1);
  const object = new THREE.Object3D();
  object.matrixWorld.makeTranslation(3.5, 6, -9);
  return {
    camera,
    light,
    objects: [object],
    view: { name: 'offset', angle: 3.5 },
    lens: { projection: 2, fov: 75, size: 0.08, frustumOffset: { x: 0.1, y: -0.4 } },
  };
}

describe('the shadow reference', () => {
  afterEach(() => vi.restoreAllMocks());

  it('passes the lens and row-major light basis to Godot with the current box pose', () => {
    const text = shadowScene(pose(), 1);
    expect(text).toContain('projection = 2');
    expect(text).toContain('frustum_offset = Vector2(0.1, -0.4)');
    expect(text).toContain('light_angular_distance = 3.5');
    expect(text).toContain('directional_shadow_mode = 1');
    expect(text).toContain('Transform3D(0, 1, 0, -1, 0, 0, 0, 0, 1, 2, 3, 4)');
    expect(text).toContain('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3.5, 6, -9)');
  });

  it('compares selected surfaces even when a single draw batches several of them', async () => {
    const results = [{ shadowObjects: [3, 1] }];
    vi.spyOn(godot, 'renderReference').mockImplementation(async ({ scene, mode }) => {
      expect(mode).toBe('in-game');
      expect(await readFile(scene, 'utf8')).toContain('directional_shadow_mode = 0');
      return {
        renderer: {
          method: 'forward_plus',
          viewport: {
            visible: { objects: 5 },
            shadow: { objects: 2, drawCalls: 1 },
          },
        },
        warnings: [],
      };
    });
    await checkShadowCounts({ pose }, results, 320, 180);
    expect(results[0].reference.map((r) => r.gap)).toEqual([1, -1]);
  });

  it('rejects an incompatible backend even when no casters would be expected', async () => {
    vi.spyOn(godot, 'renderReference').mockResolvedValue({ renderer: { method: 'gl_compatibility' } });
    await expect(checkShadowCounts({ pose }, [{ shadowObjects: [0] }], 320, 180)).rejects.toThrow('Forward+');
  });

  function individualRun(counts, objects = 1) {
    const viewport = { visible: { objects: 2 }, size: [320, 180], shadow: { objects } };
    const renderer = { method: 'forward_plus', viewport };
    vi.spyOn(godot, 'renderReference').mockResolvedValue({ renderer });
    vi.spyOn(godot, 'runGodot').mockReturnValue({
      status: 0,
      stdout:
        'shadow-casters ' + JSON.stringify({ counts, objects, method: renderer.method, size: viewport.size }),
    });
    const workload = { pose: () => ({ ...pose(), masks: new Uint8Array([1, 0]) }) };
    const results = [{ shadowObjects: [1] }];
    return checkShadowCounts(workload, results, 320, 180, true).then(() => results[0].reference[0]);
  }

  it('detects two swapped selections even when the shadow totals match', async () => {
    const row = await individualRun([0, 1]);
    expect(row.gap).toBe(0);
    expect(row.casters.differences).toEqual([
      { index: 0, expected: 0, actual: 1 },
      { index: 1, expected: 1, actual: 0 },
    ]);
  });

  it('records the count of every caster including those outside all splits', async () => {
    expect((await individualRun([1, 0])).casters).toMatchObject({ counts: '10', differences: [] });
  });

  it.each([
    { counts: [1], objects: 1 },
    { counts: [1, 1], objects: 1 },
    { counts: [0, 2], objects: 2 },
  ])('refuses incomplete or inconsistent selections $counts', async ({ counts, objects }) => {
    await expect(individualRun(counts, objects)).rejects.toThrow('Isolated caster counts');
  });
});
