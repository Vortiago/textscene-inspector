import { describe, expect, it, vi } from 'vitest';
import { CAMERA_GESTURES, startCameraGesture, zoomStageIn } from './cameraGestures.mjs';

/** A page whose in-page script answers `isStarted`, as the driver does once it finds its element. */
const pageAnswering = (isStarted) => ({ evaluate: async () => isStarted });

/** Page frames a worker frame spans when the page waits on nothing: twelve hold one direction. */
const PAGE_FRAMES_EACH_WAY = 12;

const STAGE_GESTURES = Object.entries(CAMERA_GESTURES).filter(([, { target }]) => target === 'stage');

/** The events a page gets from each of the first `stepCount` steps of a gesture, one list a step. */
async function eventsByStep(name, stepCount) {
  let events = [];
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
  vi.stubGlobal('KeyboardEvent', StubEvent);
  try {
    await startCameraGesture({ evaluate: (run, args) => run(args) }, name);
    return Array.from({ length: stepCount }, () => {
      events = [];
      nextStep();
      return events;
    });
  } finally {
    vi.unstubAllGlobals();
  }
}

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
    const moves = (await eventsByStep('pan-2d', 4)).flat().filter(({ type }) => type === 'pointermove');
    expect(new Set(moves.map(({ movementX }) => movementX)).size).toBe(1);
  });

  it('holds both flight keys after each freelook step, so a frame of any length flies nowhere', async () => {
    const held = new Set();
    for (const events of await eventsByStep('freelook-3d', 4)) {
      for (const { type, code } of events) {
        if (type === 'keydown') held.add(code);
        if (type === 'keyup') held.delete(code);
      }
      expect([...held].sort()).toEqual(['KeyS', 'KeyW']);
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
