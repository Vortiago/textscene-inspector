import { describe, expect, it, vi } from 'vitest';
import { SharedBuilds } from './sharedSurfaces';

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

  it('disposes the build when its last holder lets go, and builds anew after', () => {
    const { builds, build, dispose } = counted();
    const built = builds.get([material], 'options', build);
    const releaseFirst = builds.hold([material], 'options', built);
    const releaseSecond = builds.hold([material], 'options', built);
    releaseFirst();
    const disposedEarly = dispose.mock.calls.length;
    releaseSecond();
    const rebuilt = builds.get([material], 'options', build);

    expect([disposedEarly, dispose.mock.calls[0]?.[0], rebuilt === built]).toEqual([0, built, false]);
  });
});
