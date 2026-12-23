import { describe, expect, it, vi } from 'vitest';
import { CAMERA_GESTURES, startCameraGesture, zoomStageIn } from './cameraGestures.mjs';

/** A page whose in-page script answers `isStarted`, as the driver does once it finds its element. */
const pageAnswering = (isStarted) => ({ evaluate: async () => isStarted });

/** Page frames a worker frame spans when the page waits on nothing: twelve hold one direction. */
const PAGE_FRAMES_EACH_WAY = 12;

const ONE_WAY_GESTURES = Object.entries(CAMERA_GESTURES).filter(
  ([name, { target }]) => target === 'stage' || name === 'freelook-3d'
);

/** The events a page gets from the start of a gesture and its first `stepCount` steps, in order. */
async function gestureEvents(name, stepCount) {
  const events = [];
  let nextStep;
  const dispatchEvent = (event) => events.push(event);
  const target = {
    closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }),
    dispatchEvent,
  };
  class StubEvent {
    constructor(type, init) {
      Object.assign(this, init, { type });
    }
  }
  vi.stubGlobal('document', { querySelector: () => target });
  vi.stubGlobal('window', { dispatchEvent });
  vi.stubGlobal('requestAnimationFrame', (step) => (nextStep = step));
  vi.stubGlobal('PointerEvent', StubEvent);
  vi.stubGlobal('WheelEvent', StubEvent);
  vi.stubGlobal('KeyboardEvent', StubEvent);
  try {
    await startCameraGesture({ evaluate: (run, args) => run(args) }, name);
    for (let step = 0; step < stepCount; step++) nextStep();
    return events;
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('CAMERA_GESTURES', () => {
  // A view left unchanged can skip work, such as a 2D shadow atlas, so a there and back measures less.
  it.each(ONE_WAY_GESTURES)('holds %s one way for longer than a worker frame', (name, gesture) => {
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
    const moves = (await gestureEvents('pan-2d', 4)).filter(({ type }) => type === 'pointermove');
    expect(new Set(moves.map(({ movementX }) => movementX)).size).toBe(1);
  });

  it('presses the right button, then S and W, and releases none, so the opposite flights cancel', async () => {
    const presses = (await gestureEvents('freelook-3d', 4)).filter(({ type }) => type !== 'pointermove');
    expect(presses.map(({ type, button, code }) => [type, code ?? button])).toEqual([
      ['pointerdown', 2],
      ['keydown', 'KeyS'],
      ['keydown', 'KeyW'],
    ]);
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
