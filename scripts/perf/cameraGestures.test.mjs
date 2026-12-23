// @vitest-environment happy-dom
/* global document, window */
import { Vector3 } from 'three';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Freelook } from '../../packages/textscene-core/src/r3f/editorView/freelook.ts';
import { cursorFromCamera } from '../../packages/textscene-core/src/r3f/editorView/godotEditorCursor.ts';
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
  const page = { evaluate: (run, args) => run(args) };

  function stepFrames() {
    const frames = [];
    vi.stubGlobal('requestAnimationFrame', (step) => frames.push(step));
    return () => frames.shift()();
  }

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('keeps a 3D drag off the canvas of a 2D stage', async () => {
    document.body.innerHTML = '<div data-testid="canvas-2d-stage"><canvas></canvas></div>';
    expect(await startCameraGesture(page, 'pan-3d')).toMatch(/expected canvas/);
  });

  it('drifts a 2D pan one way, so a view drawn once in several page frames still moves', async () => {
    const advance = stepFrames();
    const stage = document.createElement('div');
    stage.dataset.testid = 'canvas-2d-stage';
    document.body.append(stage);
    const moves = [];
    stage.addEventListener('pointermove', (event) => moves.push(event.clientX));
    expect(await startCameraGesture(page, 'pan-2d')).toBeNull();
    for (let frame = 0; frame < 4; frame++) advance();
    expect(moves).toHaveLength(4);
    for (let i = 1; i < moves.length; i++) expect(moves[i]).toBeLessThan(moves[i - 1]);
  });

  it('keeps freelook in flight without drifting when the worker misses page frames', async () => {
    const advance = stepFrames();
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const flight = new Freelook();
    const cursor = cursorFromCamera(new Vector3(4, 3, 8), new Vector3());
    const keys = new Set();
    const released = [];
    const positions = [];
    const events = new AbortController();
    onTestFinished(() => events.abort());
    canvas.addEventListener('pointerdown', (event) => flight.setHeld(event.button === 2));
    canvas.addEventListener('pointermove', (event) => positions.push(event.clientX));
    window.addEventListener(
      'keydown',
      ({ code }) => {
        keys.add(code);
        flight.pressKey(code);
      },
      { signal: events.signal }
    );
    window.addEventListener('keyup', ({ code }) => released.push(code), { signal: events.signal });
    expect(await startCameraGesture(page, 'freelook-3d')).toBeNull();
    for (const steps of [1, 2, 5, 4]) {
      for (let i = 0; i < steps; i++) {
        keys.clear();
        advance();
        expect(released).toEqual([]);
        expect(keys).toEqual(new Set(['KeyW', 'KeyS']));
      }
      expect(flight.isFlying).toBe(true);
      expect(flight.fly(cursor, steps / 60)).toEqual(cursor);
    }
    expect(positions).toHaveLength(12);
    expect(Math.max(...positions) - Math.min(...positions)).toBe(1);
  });

  it('names the element it did not find', async () => {
    expect(await startCameraGesture(page, 'orbit-3d')).toBe('expected canvas to drive orbit-3d, found none');
  });

  it('throws on a gesture it does not know (edge case)', async () => {
    await expect(startCameraGesture(page, 'spin-2d')).rejects.toThrow(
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
