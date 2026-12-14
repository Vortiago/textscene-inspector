import { describe, expect, it } from 'vitest';
import { onlyRecording, parseArgs } from './capture-ours.mjs';
import { GPU_TIME_DEFAULT_FRAMES } from './gpuTime.mjs';

describe('ref:ours --gpu-time', () => {
  it('keeps settle points between edits', () => {
    const { hostCalls } = parseArgs([
      'a.tscn',
      '--set',
      'A:visible=true',
      '--settle',
      '--set',
      'A:visible=false',
    ]);
    expect(hostCalls.map((c) => c.text ?? c.settle)).toEqual(['true', true, 'false']);
  });

  it('records the default frames when no count follows the flag, as ref:godot does', () => {
    expect(parseArgs(['a.tscn', '--2d', '--gpu-time']).gpuTimeFrames).toBe(GPU_TIME_DEFAULT_FRAMES);
  });

  it('records the count that follows the flag', () => {
    expect(parseArgs(['a.tscn', '--gpu-time', '60', '--2d']).gpuTimeFrames).toBe(60);
  });

  it('keeps the timed view and the ordered edits with its JSON report', () => {
    const args = parseArgs([
      'a.tscn',
      '--gpu-time',
      '--report',
      'rows.json',
      '--camera',
      '1,2,3',
      '--set',
      'Sun:light_energy=0.5',
      '--set',
      'Sun:visible=false',
    ]);
    expect(args).toMatchObject({
      fixture: 'a.tscn',
      report: 'rows.json',
      gpuTimeFrames: GPU_TIME_DEFAULT_FRAMES,
      camera: [1, 2, 3],
      hostCalls: [
        { path: 'Sun', property: 'light_energy', text: '0.5' },
        { path: 'Sun', property: 'visible', text: 'false' },
      ],
    });
  });

  it.each([
    ['--report', 'stats.json'],
    ['--gpu-time', '--report'],
    ['--report', '--gpu-time'],
    ['--gpu-time', '--report', 'one.json', '--report', 'two.json'],
  ])('requires one path and a timing run for %j', (...args) => {
    expect(() => parseArgs(['a.tscn', ...args])).toThrow(/--report/);
  });

  it('records nothing without the flag', () => {
    expect(parseArgs(['a.tscn']).gpuTimeFrames).toBe(0);
  });

  it('refuses --probe and --out, since the picture comes from the host GPU (error case)', () => {
    const refusal =
      '--gpu-time cannot take --probe or --out: the picture comes from the host GPU, not lavapipe.';
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--probe', '1,2'])).toThrow(refusal);
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--out', 'a.png'])).toThrow(refusal);
  });

  it('takes the one recording a page with one timed canvas returns', () => {
    expect(onlyRecording([{ frames: 30 }])).toEqual({ frames: 30 });
  });

  it('refuses a page with more than one timed canvas (error case)', () => {
    expect(() => onlyRecording([{}, {}])).toThrow('expected one timed canvas on the page, got 2');
  });

  it('refuses a count that is not a whole number (error case)', () => {
    expect(() => parseArgs(['a.tscn', '--gpu-time', '1.5'])).toThrow(
      '--gpu-time needs a whole number, got "1.5"'
    );
  });
});
