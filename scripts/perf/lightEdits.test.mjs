import { afterEach, describe, expect, it, vi } from 'vitest';
import { PNG } from 'pngjs';
import { lightEdits, recordLightEdits } from './lightEdits.mjs';
import * as preview from '../visual/previewServer.mjs';
import * as capture from '../godot-ref/capture-ours.mjs';

describe('the WebGL edit workload', () => {
  it('exercises the same number of writes on every default run', () => {
    const { fixture, edits } = lightEdits([]);
    expect(fixture).toBe('unit-spatial-shader-omni-spot.tscn');
    expect(edits.map((edit) => edit.property)).toEqual([
      'light_energy',
      'spot_angle',
      'light_size',
      'light_cull_mask',
      'visible',
    ]);
  });

  it('takes scene paths and the same Variant text as ref:diff', () => {
    expect(
      lightEdits([
        'scenes/fixtures/unit-box-mesh.tscn',
        '--set',
        'Room/Box:position=Vector3(1, 0, 0)',
        '--set',
        'Room/Box:name="a=b"',
      ])
    ).toEqual({
      fixture: 'unit-box-mesh.tscn',
      edits: [
        { path: 'Room/Box', property: 'position', text: 'Vector3(1, 0, 0)' },
        { path: 'Room/Box', property: 'name', text: '"a=b"' },
      ],
    });
  });

  it.each([['x.tscn'], ['x.tscn', '--set'], ['x.tscn', '--set', 'bad'], ['x.tscn', '--view', 'light']])(
    'requires a scene and a complete write for each custom edit (%s)',
    (...args) => expect(() => lightEdits(args)).toThrow(/--set/)
  );
});

function pixel(value) {
  const png = new PNG({ width: 1, height: 1 });
  png.data.set([value, 0, 0, 255]);
  return PNG.sync.write(png);
}

function previewOfLight() {
  const dispose = vi.fn();
  const close = vi.fn();
  const evaluate = (run, args) => run(args);
  const page = {
    waitForFunction: evaluate,
    evaluate,
    evaluateHandle: async (run, args) => ({ ...(await evaluate(run, args)), dispose }),
  };
  let energy = 1;
  const node = {
    get: async () => energy,
    set: vi.fn((_name, value) => {
      energy = value;
      return true;
    }),
  };
  const profile = vi.fn(async () => [
    {
      timings: {
        steps: [
          { step: '2D shadow atlas', drawCallsPerFrame: 3 },
          { step: 'Shadows', drawCallsPerFrame: 1.5 },
        ],
        uploadsPerFrame: 0.5,
        uploadedTexelsPerFrame: 8,
        uniformBufferUploadsPerFrame: 1.25,
        uniformBufferBytesPerFrame: 60,
      },
      drawCallsPerFrame: 6.5,
      objectsPerFrame: 3.5,
      primitivesPerFrame: 24,
      programs: 2,
    },
  ]);
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('textscene', { scene: { getNodeOrNull: () => node }, variant: Number, profile });
  vi.spyOn(capture, 'withParitySession').mockImplementation((run) => run({}, ''));
  vi.spyOn(preview, 'createCaptureContext').mockResolvedValue({ newPage: () => page, close });
  vi.spyOn(preview, 'openScene').mockResolvedValue({ target: {} });
  vi.spyOn(preview, 'attachDiagnostics').mockReturnValue({});
  vi.spyOn(preview, 'loggedErrors').mockReturnValue([]);
  vi.spyOn(preview, 'settleCanvas').mockImplementation(async () => ({ buffer: pixel(energy) }));
  return { dispose, close, profile, node };
}

describe('recordLightEdits', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const args = ['unit-spatial-shader-omni-spot.tscn', '--set', 'ProjectorSpot:light_energy=2'];
  const same = [args[0], '--set-same-pixels', args[2]];

  it('checks the property changes and restores when the pixels must stay identical', async () => {
    previewOfLight();
    vi.mocked(preview.settleCanvas).mockResolvedValue({ buffer: pixel(1) });
    const { results } = await recordLightEdits(same, 4);
    expect(results.map((r) => r.changedPixels)).toEqual([0, 0, 0]);
    expect(results.map((r) => r.readback?.value)).toEqual([undefined, 2, 1]);
    await expect(recordLightEdits(args, 4)).rejects.toThrow('unexpected change of 0 pixels');
  });

  it('rejects a silent write when the pixels stay identical', async () => {
    const { node } = previewOfLight();
    node.set.mockReturnValueOnce(true);
    await expect(recordLightEdits(same, 4)).rejects.toThrow('left the property unchanged');
  });

  it('rejects any changed pixels for an edit declared visually identical', async () => {
    previewOfLight();
    await expect(recordLightEdits(same, 4)).rejects.toThrow('unexpected change of 1 pixels');
  });

  it('profiles each write and restore in the same view', async () => {
    const { dispose, profile, close } = previewOfLight();
    const { results } = await recordLightEdits(args, 4);
    expect(results.map((r) => [r.changedPixels, r.uploads, r.uploadedTexels])).toEqual([
      [0, 2, 32],
      [1, 2, 32],
      [1, 2, 32],
    ]);
    expect(results[2].sha256).toBe(results[0].sha256);
    for (const row of results)
      expect(row).toMatchObject({
        drawCallsPerFrame: 6.5,
        shadowDrawCallsPerFrame: 1.5,
        objectsPerFrame: 3.5,
        primitivesPerFrame: 24,
      });
    expect(results.map(({ readback }) => readback)).toEqual([
      null,
      { original: 1, value: 2 },
      { original: 1, value: 1 },
    ]);
    for (const row of results)
      expect(row).toMatchObject({ uniformBufferUploads: 5, uniformBufferBytes: 240 });
    expect(profile).toHaveBeenCalledWith({ frames: 4 });
    expect(dispose).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('rejects a changed value even when the restore draws the same pixels', async () => {
    const { node, dispose, close } = previewOfLight();
    node.get = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    await expect(recordLightEdits(args, 4)).rejects.toThrow(/ProjectorSpot.light_energy.*different property/);
    expect(dispose).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('reports a rejected edit and releases the value and context', async () => {
    const { dispose, node, close } = previewOfLight();
    node.set.mockReturnValueOnce(false);
    await expect(recordLightEdits(args, 4)).rejects.toThrow(/ProjectorSpot.light_energy/);
    expect(dispose).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('refuses an edit that makes no visible change', async () => {
    const { node } = previewOfLight();
    node.set.mockReturnValueOnce(true);
    await expect(recordLightEdits(args, 4)).rejects.toThrow('unexpected change of 0 pixels');
  });

  it('rejects a recording without uniform buffer counts', async () => {
    const { profile } = previewOfLight();
    profile.mockResolvedValueOnce([{ timings: { uploadsPerFrame: 0, uploadedTexelsPerFrame: 0 } }]);
    await expect(recordLightEdits(args, 4)).rejects.toThrow('expected the uniform buffer upload counters');
  });

  it('records zero for an idle shadow pass and rejects a missing counter on a measured one', async () => {
    const { profile } = previewOfLight();
    const [recording] = await profile();
    recording.timings.steps = [];
    profile.mockResolvedValueOnce([recording]);
    const { results } = await recordLightEdits(args, 4);
    expect(results[0].shadowDrawCallsPerFrame).toBe(0);
    recording.timings.steps = [{ step: 'Shadows' }];
    profile.mockResolvedValueOnce([recording]);
    await expect(recordLightEdits(args, 4)).rejects.toThrow('expected the shadow draw count');
  });

  it('refuses results from more than one timed canvas', async () => {
    previewOfLight().profile.mockResolvedValueOnce([{}, {}]);
    await expect(recordLightEdits(args, 4)).rejects.toThrow('expected one timed canvas');
  });
});
