import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../repoRoot.mjs';
import { parseLightOptions } from './lightOptions.mjs';

describe('parseLightOptions', () => {
  it('measures this checkout by default', () => {
    expect(parseLightOptions([])).toEqual({ output: null, root: REPO_ROOT });
  });

  it('accepts an output path before or after a checkout', () => {
    const source = ['--source', REPO_ROOT];
    const out = ['--out', 'profile.json'];
    for (const args of [
      [...source, ...out],
      [...out, ...source],
    ]) {
      expect(parseLightOptions(args)).toEqual({ output: 'profile.json', root: REPO_ROOT });
    }
  });

  it('accepts a longer warmup for CPU measurements with or without allocation sampling', () => {
    expect(parseLightOptions(['--warmup', '160'])).toEqual({ output: null, root: REPO_ROOT, warmup: 160 });
    expect(parseLightOptions(['--allocations', '--warmup', '100', '--source', REPO_ROOT])).toEqual({
      output: null,
      root: REPO_ROOT,
      allocations: true,
      warmup: 100,
    });
    for (const args of [
      ['--warmup'],
      ['--warmup', '1.5'],
      ['--warmup', '-1'],
      ['--warmup', '0'],
      ['--warmup', '3', '--warmup', '4'],
      ['--webgl', '--warmup', '2'],
      ['--warmup', '2', '--shadows'],
    ])
      expect(() => parseLightOptions(args)).toThrow('--warmup');
  });

  it('keeps heap sampling separate from both WebGL and the shadow harness', () => {
    expect(parseLightOptions(['--source', REPO_ROOT, '--allocations', '--out', 'cpu.json'])).toEqual({
      root: REPO_ROOT,
      output: 'cpu.json',
      allocations: true,
    });
    expect(() => parseLightOptions(['--webgl', '--allocations'])).toThrow('--allocations');
    expect(() => parseLightOptions(['--allocations', '--shadows'])).toThrow('--allocations');
    expect(() => parseLightOptions(['--allocations', '--allocations'])).toThrow();
  });

  it('compares the selected shadow implementation to the engine on request', () => {
    const branch = ['--source', REPO_ROOT];
    expect(parseLightOptions(['--shadows', ...branch])).toEqual({
      output: null,
      root: REPO_ROOT,
      shadows: true,
      godot: false,
      eachCaster: false,
    });
    expect(parseLightOptions([...branch, '--shadows', '--godot', '--out', 'counts.json'])).toEqual({
      output: 'counts.json',
      root: REPO_ROOT,
      shadows: true,
      godot: true,
      eachCaster: false,
    });
    expect(parseLightOptions(['--shadows', '--godot', '--each-caster'])).toMatchObject({
      shadows: true,
      godot: true,
      eachCaster: true,
    });
  });

  it('leaves scene writes in order across the output and frame count', () => {
    const edits = ['fixture.tscn', '--set', 'Lamp:visible=false'];
    expect(parseLightOptions(['--webgl', ...edits, '--out', 'w.json', '--frames', '24'])).toEqual({
      output: 'w.json',
      frames: 24,
      webgl: edits,
    });
    expect(parseLightOptions(['--webgl'])).toEqual({ output: null, frames: 8, webgl: [] });
  });

  it('keeps a WebGL replay of the generated Godot scenes separate from file edits', () => {
    const mode = ['--shadows', '--godot'];
    expect(parseLightOptions([...mode, '--webgl'])).toMatchObject({
      shadowDraws: { frames: 8, hostGpu: false },
    });
    expect(
      parseLightOptions([...mode, '--webgl', '--host-gpu', '--saturate', '--frames', '80'])
    ).toMatchObject({
      shadowDraws: { frames: 80, hostGpu: true, saturate: true },
    });
    expect(
      parseLightOptions([...mode, '--webgl', '--host-gpu', '--saturate', '8', '--frames', '96'])
    ).toMatchObject({
      shadowDraws: { frames: 96, hostGpu: true, saturate: 8 },
    });
    expect(parseLightOptions([...mode, '--each-caster', '--webgl', '--host-gpu', '--frames', '37'])).toEqual({
      output: null,
      root: REPO_ROOT,
      shadows: true,
      godot: true,
      eachCaster: true,
      shadowDraws: { frames: 37, hostGpu: true },
    });
  });

  it.each([
    ['--out'],
    ['--out', '--webgl'],
    ['--out', 'x', '--out', 'y'],
    ['--source'],
    ['--source', join(REPO_ROOT, 'scripts')],
    ['--unknown'],
    ['--godot'],
    ['--shadows', '--shadows'],
    ['--shadows', '--godot', '--godot'],
    ['--shadows', '--each-caster'],
    ['--shadows', '--godot', '--each-caster', '--each-caster'],
    ['--shadows', '--webgl'],
    ['--shadows', '--godot', '--host-gpu'],
    ['--shadows', '--godot', '--webgl', '--saturate'],
    ['--shadows', '--godot', '--webgl', '--frames', '1'],
    ['--shadows', '--godot', '--webgl', '--source', REPO_ROOT],
    ['--shadows', '--godot', '--webgl', 'scene.tscn'],
    ['--webgl', '--frames', '1'],
    ['--webgl', '--frames', '2.5'],
    ['--frames', '2'],
  ])('rejects malformed options starting with %s', (...args) => {
    expect(() => parseLightOptions(args)).toThrow(/--|checkout root/);
  });
});
