import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { recordedView, recordedWrites } from './ourCamera.mjs';
import { comparePngs } from './diff.mjs';
import { restoreReference } from './replay.mjs';

const scene = '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n';
const bits = (...lanes) => {
  const bytes = Buffer.alloc(lanes.length * 4);
  lanes.forEach((n, i) => bytes.writeFloatLE(n, 4 * i));
  return bytes.toString('hex');
};

const position = bits(1, 0, 0, 0, 1, 0, 0, 0, 1, 1.25, -0.5, 0);
const rolled = bits(0.8, 0.6, 0, -0.6, 0.8, 0, 0, -0, 1, 4.25, -1, 2);
const camera = {
  path: null,
  local: rolled,
  global: position,
  adjusted: position,
  lens: bits(55, 2.25, 0.1, 400, -0.25, 0.375, 0.125, -1.75),
  projection: 2,
  keepAspect: 0,
};

describe('the TextScene view of a captured camera', () => {
  it('keeps the raw basis, signed zero and precise lens values on a free camera', () => {
    const original = scene + '[node name="RefCamera" type="Camera3D" parent="."]\n';
    const { path, text } = recordedView(original, camera);
    expect(path).toBe('Root/RefCamera2');
    expect(text.startsWith(original)).toBe(true);
    expect(text).toContain('top_level = true');
    const x = Math.fround(0.8);
    const y = Math.fround(0.6);
    expect(text).toContain(`Transform3D(${x}, ${-y}, 0, ${y}, ${x}, -0.0, 0, 0, 1, 4.25, -1, 2)`);
    expect(text).toContain('keep_aspect = 0');
    expect(text).toContain('projection = 2');
    expect(text).toContain('near = ' + Math.fround(0.1));
    expect(text).toContain('frustum_offset = Vector2(-0.25, 0.375)');
  });

  it('writes local poses and lens values on the original camera without running any saved operations', () => {
    const authored = { ...camera, path: 'Rig/View', local: position, global: rolled };
    expect(recordedView(scene, authored)).toEqual({ path: 'Root/Rig/View', text: null });
    expect(recordedView(scene, { ...camera, path: '.' }).path).toBe('Root');
    const writes = recordedWrites({
      camera: authored,
      nodes: [
        { path: 'Rig', local: position, global: rolled },
        { path: 'Rig/View', local: position, global: rolled },
      ],
      settings: {
        hostCalls: [
          { path: 'Rig', method: 'hide', args: [] },
          { path: 'Rig', property: 'visible', text: 'false' },
        ],
      },
    });
    const transform = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1.25, -0.5, 0)';
    expect(writes.filter((w) => w.property === 'transform')).toEqual([
      { path: 'Rig', property: 'transform', text: transform },
      { path: 'Rig/View', property: 'transform', text: transform },
    ]);
    expect(writes.every((w) => w.property && w.property !== 'visible' && !w.method)).toBe(true);
    expect(writes).toContainEqual({ path: 'Rig/View', property: 'h_offset', text: '0.125' });
    expect(writes).toContainEqual({ path: 'Rig/View', property: 'v_offset', text: '-1.75' });
  });
});

it('rejects an unrelated revision before trying to launch the engine', async () => {
  const manifest = { engine: { revision: '7d41c59c4' + '0'.repeat(31) } };
  await expect(restoreReference({ manifest })).rejects.toThrow('engine.revision');
});

it('reports an exact RGBA identity and the ordinary 2/255 threshold without allocating a diff', () => {
  const image = new PNG({ width: 2, height: 1 });
  const original = PNG.sync.write(image);
  image.data[0] = 2;
  image.data[4] = 3;
  const changed = PNG.sync.write(image);
  const report = comparePngs(original, changed, { report: true });
  expect(report.preview.rgbaSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(report.preview).not.toEqual(comparePngs(original, original, { report: true }).preview);
  expect(report.diff).toBeFalsy();
  expect(report.over.pixels).toBe(1);
  expect(report.changedPixels).toBe(2);
  expect(report.maxChannelDelta).toBe(3);
});
