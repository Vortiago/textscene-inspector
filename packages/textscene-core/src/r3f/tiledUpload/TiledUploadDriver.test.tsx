import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { RendererProbe } from '../../testing/recordingWebGL';
import { useContext } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TiledUploadContext, type TiledUploads } from './TiledUploadContext';
import { TiledUploadDriver } from './TiledUploadDriver';
import { TiledUploadQueue } from './TiledUploadQueue';
import { GpuPacer } from './gpuPacer';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function uploadInProgress() {
  let queue!: TiledUploads;
  function Probe(): null {
    queue = useContext(TiledUploadContext)!;
    return null;
  }
  const renderer = await ReactThreeTestRenderer.create(
    <TiledUploadDriver>
      <Probe />
    </TiledUploadDriver>
  );
  const texture = new THREE.DataTexture(new Uint8Array(4096 * 384 * 4), 4096, 384);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
  const started = vi.spyOn(globalThis, 'setInterval');
  const upload = queue.enqueue(texture);
  const tick = vi.spyOn(TiledUploadQueue.prototype, 'tick');
  const allowance = vi.spyOn(GpuPacer.prototype, 'allowance').mockReturnValue(1);
  await renderer.advanceFrames(1, 16);
  return { renderer, upload, tick, allowance, started };
}

describe('TiledUploadDriver', () => {
  it('rechecks the fence once in the time left over from this frame', async () => {
    const { renderer, upload, tick, allowance, started } = await uploadInProgress();
    expect(tick.mock.calls).toEqual([[8]]);
    vi.advanceTimersByTime(4);
    expect(tick.mock.calls).toEqual([[8], [4]]);
    expect(allowance).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(12);
    expect(tick).toHaveBeenCalledTimes(2);
    await renderer.advanceFrames(1, 16);
    expect(await upload.done).toBe(true);
    expect(started).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    vi.runAllTimers();
    expect(tick).toHaveBeenCalledTimes(3);
    await renderer.unmount();
  });

  it('leaves a full window alone and cancels the pending timer on release', async () => {
    const { renderer, upload, tick, allowance } = await uploadInProgress();
    allowance.mockReturnValue(0);
    vi.advanceTimersByTime(4);
    expect(tick).toHaveLastReturnedWith(0);
    allowance.mockReturnValue(1);
    await renderer.advanceFrames(1, 16);
    await renderer.unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.runAllTimers();
    expect(tick).toHaveBeenCalledTimes(3);
    expect(await upload.done).toBe(false);
  });

  it('skips a callback delayed beyond the upload deadline', async () => {
    const { renderer, tick } = await uploadInProgress();
    vi.spyOn(performance, 'now').mockReturnValue(9);
    vi.advanceTimersByTime(4);
    expect(tick).toHaveBeenCalledTimes(1);
    await renderer.unmount();
  });

  it('stops retrying a cancelled upload even if no frame is drawn', async () => {
    const { renderer, upload, tick } = await uploadInProgress();
    upload.cancel();
    vi.advanceTimersByTime(8);
    expect(vi.getTimerCount()).toBe(0);
    expect(tick).toHaveBeenCalledTimes(1);
    await renderer.unmount();
  });

  it('gives the canvas a tiled upload queue', async () => {
    const seen: (TiledUploads | null)[] = [];
    function Probe(): null {
      seen.push(useContext(TiledUploadContext));
      return null;
    }
    await ReactThreeTestRenderer.create(
      <TiledUploadDriver>
        <Probe />
      </TiledUploadDriver>
    );

    expect(seen.at(-1)).toBeInstanceOf(TiledUploadQueue);
  });

  it('checks an empty queue once per frame, within the frame budget', async () => {
    const tick = vi.spyOn(TiledUploadQueue.prototype, 'tick');
    const renderer = await ReactThreeTestRenderer.create(<TiledUploadDriver>{null}</TiledUploadDriver>);
    tick.mockClear();
    await renderer.advanceFrames(3, 16);

    expect(tick).toHaveBeenCalledTimes(3);
    // Half of a 60 Hz frame, so a frame with bands in it still makes its vsync.
    expect(tick).toHaveBeenCalledWith(8);
  });

  it('paces the queue to the GPU', async () => {
    const allowance = vi.spyOn(GpuPacer.prototype, 'allowance');
    let queue: TiledUploads | null = null;
    function Probe(): null {
      queue = useContext(TiledUploadContext);
      return null;
    }
    const renderer = await ReactThreeTestRenderer.create(
      <TiledUploadDriver>
        <Probe />
      </TiledUploadDriver>
    );
    // One band more than the window, so the second frame still has rows to ask for.
    const rows = 128 * (3 + 1);
    queue!.enqueue(new THREE.DataTexture(new Uint8Array(4096 * rows * 4), 4096, rows));
    await renderer.advanceFrames(2, 16);

    expect(allowance).toHaveBeenCalledTimes(2);
  });

  it('releases its GPU fences when the canvas unmounts', async () => {
    const dispose = vi.spyOn(GpuPacer.prototype, 'dispose');
    const renderer = await ReactThreeTestRenderer.create(<TiledUploadDriver>{null}</TiledUploadDriver>);
    await renderer.unmount();

    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

it('retires old waiters and uploads previously resident rows into a restored context', async () => {
  let gl!: THREE.WebGLRenderer;
  let queue!: TiledUploads;
  function Probe() {
    queue = useContext(TiledUploadContext)!;
    return (
      <RendererProbe
        onRenderer={(found) => {
          gl = found;
        }}
      />
    );
  }
  const root = await ReactThreeTestRenderer.create(
    <TiledUploadDriver>
      <Probe />
    </TiledUploadDriver>
  );
  const raw = new THREE.DataTexture(new Uint8Array(4096 * 129 * 4), 4096, 129);
  const first = queue.enqueue(raw);
  await root.advanceFrames(3, 16);
  expect(await first.done).toBe(true);
  const retired = queue;
  const abandoned = queue.enqueue(new THREE.DataTexture(new Uint8Array(4), 1, 1));
  act(() => gl.domElement.dispatchEvent(new Event('webglcontextrestored')));
  expect(queue).not.toBe(retired);
  expect(await abandoned.done).toBe(false);
  const restored = queue.enqueue(raw);
  const write = vi.spyOn(gl.getContext(), 'texSubImage2D');
  await root.advanceFrames(3, 16);
  expect(await restored.done).toBe(true);
  expect(write).toHaveBeenCalledTimes(2);
  await root.unmount();
});
