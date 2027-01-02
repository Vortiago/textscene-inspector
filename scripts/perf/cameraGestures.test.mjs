import { describe, expect, it, vi } from 'vitest';
import { resolveNavMode } from '../../packages/textscene-core/src/r3f/editorView/godotEditorCursor.ts';
import { CAMERA_GESTURES, startCameraGesture, zoomStageIn } from './cameraGestures.mjs';

/** A page whose in-page script answers `isStarted`, as the driver does once it finds its element. */
const pageAnswering = (isStarted) => ({ evaluate: async () => isStarted });

/** Page frames a worker frame spans when the page waits on nothing: twelve hold one direction. */
const PAGE_FRAMES_EACH_WAY = 12;

/** The gestures that show each worker frame a new view: the 2D ones, and freelook, which flies nowhere. */
const ONE_WAY_GESTURES = Object.keys(CAMERA_GESTURES).filter(
  (name) => CAMERA_GESTURES[name].target === 'stage' || CAMERA_GESTURES[name].heldKeys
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

/** How far each step turns the wheel and moves the pointer: a drag reads the change of clientX. */
function stepMoves(events) {
  const wheelTurns = events.filter(({ type }) => type === 'wheel').map(({ deltaY }) => deltaY);
  const positions = events.filter(({ type }) => type.startsWith('pointer')).map(({ clientX }) => clientX);
  return [...wheelTurns, ...positions.slice(1).map((x, index) => x - positions[index])];
}

describe('startCameraGesture', () => {
  it('turns a 3D camera far enough to cross shadow texels and returns to its start', async () => {
    const { stepsEachWay, step } = CAMERA_GESTURES['orbit-3d-sweep'];
    const events = await gestureEvents('orbit-3d-sweep', stepsEachWay * 2);
    expect(events).toHaveLength(2 * stepsEachWay + 1);
    expect(events[0]).toMatchObject({ type: 'pointerdown', pointerType: 'mouse', isPrimary: true });
    expect(events[0].pointerId).toBeTypeOf('number');
    for (const [index, event] of events.entries()) {
      expect(event.type).toBe(index === 0 ? 'pointerdown' : 'pointermove');
      expect(event.pointerId).toBe(events[0].pointerId);
      expect(resolveNavMode(events[0].button, event, 'perspective')).toBe('orbit');
      expect(event.buttons).toBe(4);
    }
    const travel = stepMoves(events);
    const sum = (moves) => moves.reduce((total, dx) => total + dx, 0);
    expect(stepsEachWay).toBeGreaterThan(PAGE_FRAMES_EACH_WAY);
    expect(Math.abs(sum(travel.slice(0, stepsEachWay)))).toBeGreaterThanOrEqual(96);
    expect(sum(travel.slice(0, stepsEachWay))).toBe(-step * stepsEachWay);
    expect(sum(travel)).toBe(0);
  });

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

  // A view left unchanged can skip work, such as a 2D shadow atlas, so a there and back measures less.
  it.each(ONE_WAY_GESTURES)('moves %s by one step, one way, for as long as a worker frame', async (name) => {
    const moves = new Set(stepMoves(await gestureEvents(name, PAGE_FRAMES_EACH_WAY)));
    expect(moves.size).toBe(1);
    expect(moves.has(0)).toBe(false);
  });

  it('presses the right button, then holds S and W down, so the opposite flights cancel', async () => {
    const presses = (await gestureEvents('freelook-3d', 2)).filter(({ type }) => type !== 'pointermove');
    expect(presses.map(({ type, button, code, repeat }) => [type, code ?? button, repeat])).toEqual([
      ['pointerdown', 2, undefined],
      ['keydown', 'KeyS', false],
      ['keydown', 'KeyW', false],
      ['keydown', 'KeyS', true],
      ['keydown', 'KeyW', true],
      ['keydown', 'KeyS', true],
      ['keydown', 'KeyW', true],
    ]);
  });

  it('names the element it did not find', async () => {
    expect(await startCameraGesture(pageAnswering(false), 'orbit-3d')).toBe(
      'expected canvas to drive orbit-3d, found none'
    );
  });

  it('throws on a gesture it does not know (edge case)', async () => {
    await expect(startCameraGesture(pageAnswering(true), 'spin-2d')).rejects.toThrow(
      /expected one of .*orbit-3d.*got "spin-2d"/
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
