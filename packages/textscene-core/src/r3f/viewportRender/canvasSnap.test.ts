import { describe, expect, it } from 'vitest';
import { orthoFrameForCamera2D, orthoFrameForSize } from './viewportFraming';
import type { Camera2DTag } from './camera2DView';
import { canvasSnapMoveInto, snappedView, type CanvasSnap } from './canvasSnap';
import { Camera2DAnchorMode } from '../../godot/scene/camera2d';

const SIZE = { x: 1152, y: 648 };

function snapOf(
  position: { x: number; y: number; rotation?: number },
  { zoom = 1, viewportSize = SIZE, ignoreRotation = true } = {}
): CanvasSnap {
  const tag = {
    zoom: { x: zoom, y: zoom },
    offset: { x: 0, y: 0 },
    anchor_mode: Camera2DAnchorMode.DRAG_CENTER,
    limitEnabled: false,
    ignoreRotation,
  } as Camera2DTag;
  return { view: orthoFrameForCamera2D(tag, position, SIZE), canvasSize: SIZE, viewportSize };
}

const moveOf = (snap: CanvasSnap, scale?: number) => canvasSnapMoveInto({ x: 0, y: 0 }, snap, scale);

/** The screen pixel of the canvas origin, Godot's canvas transform origin, in an unturned view. */
function canvasOrigin({ view, canvasSize }: CanvasSnap): { x: number; y: number } {
  const zoom = canvasSize.x / (view.right - view.left);
  return { x: canvasSize.x / 2 - zoom * view.position[0], y: canvasSize.y / 2 + zoom * view.position[1] };
}

describe('snappedView', () => {
  it.each([
    ['even', SIZE, { x: 0, y: -1 }],
    ['odd', { x: 1151, y: 647 }, { x: 0, y: 0 }],
  ])('puts the canvas origin on a whole pixel of an %s viewport', (_parity, viewportSize, origin) => {
    // The camera at (576.3, 324.7) draws the origin at (-0.3, -0.7).
    const snap = snapOf({ x: 576.3, y: 324.7 }, { viewportSize });
    const drawn = canvasOrigin({ ...snap, view: snappedView(snap) });
    expect(drawn.x).toBeCloseTo(origin.x, 6);
    expect(drawn.y).toBeCloseTo(origin.y, 6);
  });

  it('rounds the origin in screen pixels under a zoom', () => {
    const snap = snapOf({ x: 400.3, y: 220.7 }, { zoom: 1.7 });
    const drawn = canvasOrigin({ ...snap, view: snappedView(snap) });
    expect(drawn.x).toBeCloseTo(Math.ceil(576 - 1.7 * 400.3 - 0.5), 6);
    expect(drawn.y).toBeCloseTo(Math.ceil(324 - 1.7 * 220.7 - 0.5), 6);
  });

  it('leaves the view of no camera in place', () => {
    const view = orthoFrameForSize(SIZE);
    expect(snappedView({ view, canvasSize: SIZE, viewportSize: SIZE }).position).toEqual(view.position);
  });

  it('keeps the view of a canvas with an empty axis finite', () => {
    const canvasSize = { x: 100, y: 0 };
    const view = orthoFrameForSize(canvasSize);
    expect(snappedView({ view, canvasSize, viewportSize: SIZE }).position.every(Number.isFinite)).toBe(true);
  });

  it('keeps the turn of the view', () => {
    const snap = snapOf({ x: 0.3, y: 0, rotation: Math.PI / 2 }, { ignoreRotation: false });
    expect(snap.view.rotation).not.toBe(0);
    expect(snappedView(snap).rotation).toBe(snap.view.rotation);
  });
});

describe('canvasSnapMoveInto', () => {
  it('moves a turned view along the axes of its canvas', () => {
    const { x, y } = moveOf(snapOf({ x: 0.3, y: 0, rotation: Math.PI / 2 }, { ignoreRotation: false }));
    // The canvas's x runs up the screen: 324 + 0.3 rounds to 324.
    expect([x, y]).toEqual([expect.closeTo(0.3, 4), expect.closeTo(0, 4)]);
  });

  it('rounds the origin at the scale of a following layer (renderer_viewport.cpp:64)', () => {
    const snap = snapOf({ x: 576 - 0.3, y: 324 });
    // 0.3 * 2 - 0.5 goes up to 1, which is half a canvas pixel.
    expect(moveOf(snap, 2).x).toBeCloseTo(0.5 - 0.3, 6);
    expect(moveOf(snap).x).toBeCloseTo(0 - 0.3, 6);
  });

  it('moves nothing whose origin is on a whole pixel', () => {
    const { x, y } = moveOf(snapOf({ x: 570, y: 320 }));
    expect([x, y]).toEqual([expect.closeTo(0), expect.closeTo(0)]);
  });
});
