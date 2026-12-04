import { describe, expect, it } from 'vitest';
import { onlyRecording, parseArgs } from './capture-ours.mjs';
import { GPU_TIME_DEFAULT_FRAMES } from './gpuTime.mjs';

describe('ref:ours --gpu-time', () => {
  it('records the default frames when no count follows the flag, as ref:godot does', () => {
    expect(parseArgs(['a.tscn', '--2d', '--gpu-time']).gpuTimeFrames).toBe(GPU_TIME_DEFAULT_FRAMES);
  });

  it('records the count that follows the flag', () => {
    expect(parseArgs(['a.tscn', '--gpu-time', '60', '--2d']).gpuTimeFrames).toBe(60);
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

describe('ref:ours --canvas-item', () => {
  it("opens canvas items through Godot's template, as ref:diff --canvas-item does", () => {
    expect(parseArgs(['a.tscn', '--canvas-item', 'translated']).canvasItem).toBe('translated');
  });

  it('refuses another form (error case)', () => {
    expect(() => parseArgs(['a.tscn', '--canvas-item', 'classic'])).toThrow('--canvas-item');
  });
});
