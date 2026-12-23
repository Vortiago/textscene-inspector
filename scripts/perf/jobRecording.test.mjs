import { afterEach, describe, expect, it, vi } from 'vitest';
import { enableJobRecording, observeWebInputs, readJobSample } from './jobRecording.mjs';

afterEach(() => vi.unstubAllGlobals());

describe('job recording in a preview', () => {
  it('accepts an active recorder with no jobs and keeps samples serializable', () => {
    const empty = { version: 1, jobs: [], summary: { jobs: 0 }, revision: 5 };
    vi.stubGlobal('textscene', {
      scene: { revision: () => 5, jobs: (events) => (events ? { ...empty, uploads: [] } : empty) },
    });
    vi.stubGlobal('OffscreenCanvas', undefined);
    expect(readJobSample('jobs')).toMatchObject({ revision: 5, trace: empty, gpu: null });
    expect(readJobSample('events').trace.uploads).toEqual([]);
    expect(() => readJobSample('off')).toThrow(/recorder/);
  });

  it('names the GPU and the clock of a page whose canvas a render worker holds', () => {
    const loseContext = vi.fn();
    const gl = {
      RENDERER: 1,
      getParameter: (name) => ({ 1: 'WebKit WebGL', 37446: 'Adapter' })[name],
      getExtension: (name) =>
        name === 'WEBGL_lose_context' ? { loseContext } : { UNMASKED_RENDERER_WEBGL: 37446 },
    };
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = () => gl;
      }
    );
    vi.stubGlobal('textscene', { scene: { revision: () => 1, jobs: () => null } });
    expect(readJobSample('off')).toMatchObject({ gpu: 'Adapter', timeOrigin: performance.timeOrigin });
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('refuses an absent, stale or partial trace and missing detail', () => {
    const empty = { version: 1, revision: 2, jobs: [], summary: { jobs: 0 } };
    for (const sample of [
      null,
      { ...empty, revision: 1 },
      { ...empty, jobs: undefined },
      { ...empty, summary: { jobs: 1 } },
    ]) {
      vi.stubGlobal('textscene', { scene: { revision: () => 2, jobs: () => sample } });
      expect(() => readJobSample('jobs')).toThrow(/recorder/);
    }
    vi.stubGlobal('textscene', { scene: { revision: () => 2, jobs: () => empty } });
    expect(() => readJobSample('events')).toThrow(/recorder/);
  });

  it('sets the requested worker width only for an explicit override', () => {
    const setItem = vi.fn();
    vi.stubGlobal('sessionStorage', { setItem });
    enableJobRecording();
    expect(setItem.mock.calls).toEqual([['tsi.recordJobs', 'true']]);
    enableJobRecording(2);
    expect(setItem).toHaveBeenLastCalledWith('tsi.jobWidth', '2');
  });

  it('tolerates embedded host frames without storage and still requires a live preview', () => {
    vi.stubGlobal('sessionStorage', {
      setItem: () => {
        throw new Error('storage disabled');
      },
    });
    expect(() => enableJobRecording()).not.toThrow();
    expect(() => readJobSample('jobs')).toThrow(/recorder/);
  });

  it('fingerprints the bytes and path of each loaded input independent of order, refusing missing inputs', async () => {
    function digest(paths) {
      const page = {
        on: (_name, respond) => {
          for (const [path, value, type = 'application/octet-stream'] of paths)
            respond({
              url: () => new URL(path, 'http://preview').href,
              ok: () => true,
              headers: () => ({ 'content-type': type }),
              body: () => Buffer.from(value),
            });
        },
      };
      return observeWebInputs(page)();
    }
    const a = ['/fixtures/main.tscn', 'scene'],
      b = ['/fixtures/a.png', 'a'];
    const first = await digest([a, b]);
    expect(await digest([b, a, ['/index.html', 'web']])).toBe(first);
    for (const html of ['build A', 'build B']) {
      const fallback = ['/fixtures/project.godot', html, 'text/html; charset=utf-8'];
      expect(await digest([a, b, fallback])).toBe(first);
      await expect(digest([fallback])).rejects.toThrow(/inputs/);
    }
    expect(await digest([a, [b[0], 'b']])).not.toBe(first);
    expect(await digest([a, ['/fixtures/b.png', 'a']])).not.toBe(first);
    await expect(digest([])).rejects.toThrow(/inputs/);
  });
});
