import { describe, expect, it } from 'vitest';
import { recordOptions } from './recordOptions.mjs';

describe('recordOptions', () => {
  it('keeps the opening fixture separate from the one measured after the switch', () => {
    expect(recordOptions(['dir/game.tscn', '--from', 'start.tscn', '--frames', '120'])).toMatchObject({
      fixture: 'dir/game.tscn',
      from: 'start.tscn',
      profile: true,
    });
  });

  it.each(['', '  ', 'game.tscn'])('rejects an empty or unchanged opening fixture %j', (from) => {
    expect(() => recordOptions(['game.tscn', '--frames', '120', '--from', from])).toThrow('--from');
  });

  it('opts into the CPU time of each frame during a camera gesture', () => {
    const args = ['a.tscn', '--frames', '60', '--gesture', 'pan-3d'];
    expect(recordOptions(args).cpuFrames).toBeUndefined();
    expect(recordOptions([...args, '--cpu-frames'])).toMatchObject({ cpuFrames: true, gesture: 'pan-3d' });
  });

  it('replays a desktop view and asks for draw timings on the same backend', () => {
    const args = ['a.tscn', '--frames', '120', '--viewport', '2013x1008', '--pixel-ratio', '1.9'];
    expect(recordOptions([...args, '--angle', 'gl-egl', '--draws'])).toMatchObject({
      viewport: { width: 2013, height: 1008 },
      deviceScaleFactor: 1.9,
      angle: 'gl-egl',
      draws: true,
    });
  });

  it.each([
    ['--viewport', '1280'],
    ['--viewport', '0x300'],
    ['--pixel-ratio', '0'],
    ['--pixel-ratio', '-1'],
    ['--pixel-ratio', 'Infinity'],
    ['--angle', 'unrecognised'],
  ])('rejects invalid %s %s', (key, value) => {
    expect(() => recordOptions(['a.tscn', '--frames', '120', `${key}=${value}`])).toThrow(key);
  });

  it('rejects a view option that would be ignored by another recording mode', () => {
    for (const option of [
      ['--from', 'start.tscn'],
      ['--draws'],
      ['--cpu-frames'],
      ['--pixel-ratio', '2'],
      ['--viewport', '1200x720'],
      ['--angle', 'gl-egl'],
    ]) {
      const record = () => recordOptions(['a.tscn', '--allocations', ...option]);
      expect(record).toThrow(option[0]);
      expect(record).toThrow(/--frames/);
    }
  });

  it('opts into jobs and optional transfer events only for a cold upload recording', () => {
    const open = ['a.tscn', '--uploads', '--jobs'];
    expect(recordOptions(open).mode).toBe('jobs');
    expect(recordOptions([...open, '--job-events']).mode).toBe('events');
    expect(() => recordOptions(['a.tscn', '--jobs'])).toThrow(/--uploads/);
    expect(() => recordOptions(['a.tscn', '--uploads', '--job-events'])).toThrow(/--jobs/);
  });

  it('accepts only bounded job widths on a recorded opening', () => {
    const args = ['a.tscn', '--uploads', '--jobs'];
    expect(recordOptions(args).width).toBe('auto');
    for (const width of ['auto', 1, 2, 4])
      expect(recordOptions([...args, '--job-width', String(width)]).width).toBe(width);
    for (const invalid of ['', '0', '1.0', '3', '8', 'AUTO'])
      expect(() => recordOptions([...args, '--job-width', invalid])).toThrow(/--job-width/);
    expect(() => recordOptions(['a.tscn', '--uploads', '--job-width', '4'])).toThrow(/--jobs/);
  });

  it('leaves a panel recording unchanged', () => {
    expect(recordOptions(['a.tscn'])).toEqual({ fixture: 'a.tscn' });
  });

  it('records texture submissions from the start of loading without a steady frame sample', () => {
    expect(recordOptions(['a.tscn', '--uploads', '--out', 'load.json'])).toEqual({
      fixture: 'a.tscn',
      uploads: true,
      out: 'load.json',
    });
    expect(() => recordOptions(['a.tscn', '--uploads', '--allocations'])).toThrow();
    expect(() => recordOptions(['a.tscn', '--uploads', '--frames', '60'])).toThrow();
    expect(() => recordOptions(['a.tscn', '--uploads', '--out', ''])).toThrow();
  });

  it('draws on the page thread for an upload recording on request', () => {
    const args = ['a.tscn', '--uploads', '--render-thread'];
    expect(recordOptions([...args, 'page']).renderThread).toBe('page');
    expect(recordOptions(['a.tscn', '--uploads'])).not.toHaveProperty('renderThread');
    expect(() => recordOptions([...args, 'worker'])).toThrow(/page/);
  });

  it('keeps CPU samples optional for uploads', () => {
    expect(recordOptions(['a.tscn', '--uploads', '--cpu'])).toMatchObject({ uploads: true, cpu: true });
    expect(recordOptions(['a.tscn', '--uploads']).cpu).toBeUndefined();
    expect(() => recordOptions(['a.tscn', '--cpu'])).toThrow(/--uploads/);
    expect(() => recordOptions(['a.tscn', '--allocations', '--cpu'])).toThrow(/--uploads/);
  });

  it('profiles live frames on the page and keeps per-frame durations optional', () => {
    const args = ['demo.tscn', '--frames', '60', '--gesture', 'pan-3d'];
    expect(recordOptions(args)).not.toHaveProperty('renderThread');
    const sampled = recordOptions([...args, '--cpu']);
    expect(sampled).toMatchObject({ profile: true, cpu: true, renderThread: 'page' });
    expect(sampled.cpuFrames).toBeUndefined();
    expect(recordOptions([...args, '--cpu', '--cpu-frames'])).toMatchObject({ cpuFrames: true, cpu: true });
    expect(() => recordOptions([...args, '--cpu', '--render-thread', 'worker'])).toThrow(/page/);
  });

  it('uses the panel window by default for an allocation sample', () => {
    expect(recordOptions(['a.tscn', '--allocations'])).toMatchObject({ allocations: true, frames: 120 });
  });

  it('selects an editor gesture for frame allocations and timings', () => {
    const args = ['a.tscn', '--gesture', 'freelook-3d'];
    expect(recordOptions([...args, '--allocations']).gesture).toBe('freelook-3d');
    expect(recordOptions([...args, '--frames', '60'])).toMatchObject({
      profile: true,
      gesture: 'freelook-3d',
    });
    expect(() => recordOptions([...args, '--frames', '60', '--in-game'])).toThrow(/--in-game/);
    expect(() => recordOptions(args)).toThrow(/--allocations/);
    expect(() => recordOptions([...args, '--uploads'])).toThrow(/--allocations/);
    for (const name of ['', 'orbit', 'constructor']) {
      expect(() => recordOptions(['a.tscn', '--allocations', '--gesture', name])).toThrow(/expected one of/);
    }
  });

  it('records a fixed window of frame timings without the heap sampler', () => {
    expect(recordOptions(['a.tscn', '--frames', '60', '--in-game', '--out', 'run.json'])).toEqual({
      fixture: 'a.tscn',
      frames: 60,
      profile: true,
      inGame: true,
      out: 'run.json',
    });
    expect(
      recordOptions(['a.tscn', '--frames', '60', '--play-shaders', '--render-thread', 'page'])
    ).toMatchObject({ profile: true, playShaders: true, renderThread: 'page', inGame: false });
    for (const args of [[], ['--allocations'], ['--uploads'], ['--frames', '60', '--play-shaders']])
      expect(() => recordOptions(['a.tscn', '--in-game', ...args])).toThrow(/--in-game/);
  });

  it('turns Play shaders on for an allocation sample', () => {
    expect(recordOptions(['a.tscn', '--allocations', '--play-shaders']).playShaders).toBe(true);
    expect(recordOptions(['a.tscn', '--allocations']).playShaders).toBeUndefined();
    expect(() => recordOptions(['a.tscn', '--play-shaders'])).toThrow(/--allocations/);
  });

  it('draws on the page thread for an allocation sample', () => {
    expect(recordOptions(['a.tscn', '--allocations', '--render-thread', 'page']).renderThread).toBe('page');
    expect(() => recordOptions(['a.tscn', '--render-thread', 'page'])).toThrow(/--allocations/);
    expect(() => recordOptions(['a.tscn', '--allocations', '--render-thread', 'worker'])).toThrow(/page/);
  });

  it('reads the requested frame count and report path', () => {
    expect(recordOptions(['a.tscn', '--allocations', '--out', 'result.json', '--frames', '80'])).toEqual({
      fixture: 'a.tscn',
      allocations: true,
      frames: 80,
      out: 'result.json',
    });
  });

  it.each([[], ['--allocations'], ['a.tscn', 'b.tscn'], ['a.tscn', '--frames', '2']])(
    'rejects invalid arguments %j',
    (...args) => {
      expect(() => recordOptions(args)).toThrow();
    }
  );

  it.each(['0', '1', '29', 'NaN', '30.25', '9007199254740992'])('rejects a frame count of %s', (frames) => {
    expect(() => recordOptions(['a.tscn', '--allocations', '--frames', frames])).toThrow(
      /integer of at least 30/
    );
  });
});
