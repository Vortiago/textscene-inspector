import { describe, expect, it, vi } from 'vitest';
import { CAMERA_GESTURES, startCameraGesture, zoomStageIn } from './cameraGestures.mjs';

/** A page whose in-page script answers `isStarted`, as the driver does once it finds its element. */
const pageAnswering = (isStarted) => ({ evaluate: async () => isStarted });

/** Page frames a worker frame spans when the page waits on nothing: twelve hold one direction. */
const PAGE_FRAMES_EACH_WAY = 12;

const STAGE_GESTURES = Object.entries(CAMERA_GESTURES).filter(([, { target }]) => target === 'stage');

describe('CAMERA_GESTURES', () => {
  // A 2D view left unchanged skips work, such as its shadow atlas, so a there and back measures less.
  it.each(STAGE_GESTURES)('holds the 2D %s one way for longer than a worker frame', (name, gesture) => {
    const holdsOneWay = gesture.drifts === true || gesture.stepsEachWay >= PAGE_FRAMES_EACH_WAY;
    expect(holdsOneWay, name).toBe(true);
  });
});

describe('startCameraGesture', () => {
  it('keeps a 3D drag off the canvas of a 2D stage', async () => {
    const closest = vi.fn(() => ({}));
    vi.stubGlobal('document', { querySelector: () => ({ closest }) });
    try {
      const page = { evaluate: (run, args) => run(args) };
      expect(await startCameraGesture(page, 'pan-3d')).toMatch(/expected canvas/);
      expect(closest).toHaveBeenCalledWith('[data-testid="canvas-2d-stage"]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('starts a gesture whose element is on the page', async () => {
    expect(await startCameraGesture(pageAnswering(true), 'pan-2d')).toBeNull();
  });

  it('drifts a 2D pan one way, so a view drawn once in several page frames still moves', async () => {
    const moves = [];
    const frames = [];
    const target = {
      closest: () => null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }),
      dispatchEvent: (event) => event.type === 'pointermove' && moves.push(event.movementX),
    };
    vi.stubGlobal('document', { querySelector: () => target });
    vi.stubGlobal('requestAnimationFrame', (step) => frames.push(step));
    vi.stubGlobal(
      'PointerEvent',
      class {
        constructor(type, init) {
          Object.assign(this, init, { type });
        }
      }
    );
    try {
      await startCameraGesture({ evaluate: (run, args) => run(args) }, 'pan-2d');
      for (let frame = 0; frame < 4; frame++) frames.shift()();
      expect(new Set(moves).size).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names the element it did not find', async () => {
    expect(await startCameraGesture(pageAnswering(false), 'orbit-3d')).toBe(
      'expected canvas to drive orbit-3d, found none'
    );
  });

  it('throws on a gesture it does not know (edge case)', async () => {
    await expect(startCameraGesture(pageAnswering(true), 'spin-2d')).rejects.toThrow(
      'expected one of pan-2d, pan-2d-cross, zoom-2d, orbit-3d, pan-3d, zoom-3d, freelook-3d, got "spin-2d"'
    );
  });
});

describe('zoomStageIn', () => {
  it('zooms a stage that is on the page', async () => {
    expect(await zoomStageIn(pageAnswering(true), 12)).toBeNull();
  });

  it('names the stage it did not find', async () => {
    expect(await zoomStageIn(pageAnswering(false), 12)).toBe(
      'expected [data-testid="canvas-2d-stage"] to zoom in, found none'
    );
  });
});
