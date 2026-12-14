import { describe, expect, it, vi } from 'vitest';
import { holdUntilReleased } from '../useDisposeOnRelease';
import { SharedBuilds } from './sharedBuilds';

const material = {};
const otherMaterial = {};

function counted() {
  const dispose = vi.fn();
  const build = vi.fn(() => ({ built: true }));
  return { builds: new SharedBuilds<{ built: boolean }>(dispose), build, dispose };
}

describe('SharedBuilds', () => {
  it('builds once for one material and options', () => {
    const { builds, build } = counted();
    const first = builds.get([material], 'options', build);
    const second = builds.get([material], 'options', build);

    expect([first === second, build.mock.calls.length]).toEqual([true, 1]);
  });

  it('builds again for other options or another material', () => {
    const { builds, build } = counted();
    builds.get([material], 'options', build);
    builds.get([material], 'faded', build);
    builds.get([otherMaterial], 'options', build);

    expect(build).toHaveBeenCalledTimes(3);
  });

  it('shares through a handoff and disposes only after the last release', async () => {
    const { builds, build, dispose } = counted();
    const first = builds.get([material], 'options', build);
    const releaseFirst = holdUntilReleased(first);
    const releaseSecond = holdUntilReleased(first);
    releaseFirst();
    await Promise.resolve();
    expect(dispose).not.toHaveBeenCalled();
    releaseSecond();
    const next = builds.get([material], 'options', build);
    const release = holdUntilReleased(next);
    await Promise.resolve();
    expect(next).toBe(first);
    expect(dispose).not.toHaveBeenCalled();
    release();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledExactlyOnceWith(first.built);
    expect(builds.get([material], 'options', build)).not.toBe(first);
  });

  it('keeps separate builds when a surface binds its own values', async () => {
    const { builds, build, dispose } = counted();
    const first = builds.get(null, '', build);
    const second = builds.get(null, '', build);
    expect(first.built).not.toBe(second.built);
    holdUntilReleased(first)();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledExactlyOnceWith(first.built);
  });

  it('keeps no entry for a build that throws', () => {
    const { builds, build } = counted();
    const attempt = () =>
      builds.get([material], 'options', () => {
        throw new Error('compile');
      });
    expect(attempt).toThrow('compile');
    expect(builds.get([material], 'options', build).built).toEqual({ built: true });
  });
});
