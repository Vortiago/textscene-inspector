import { describe, expect, it } from 'vitest';
import { createEditorCameras, type EditorCameraBacking } from './editorCameras';

function stage(
  pose: unknown,
  scene = 'res://main.tscn'
): EditorCameraBacking & { given: unknown[]; move(): void } {
  const given: unknown[] = [];
  const listeners = new Set<() => void>();
  return {
    given,
    move: () => listeners.forEach((listener) => listener()),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    scene: () => scene,
    get: () => null,
    set: () => false,
    call: () => null,
    pose: () => pose,
    setPose: (next) => void given.push(next),
  };
}

/** Every promise already resolved has run its callbacks. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('createEditorCameras', () => {
  it('gives the next stage of a mode the pose the last one left', () => {
    const slot = createEditorCameras().slot('Camera3D');
    const unbind = slot.bind(stage('orbit after a drag'));
    unbind();

    const next = stage(null);
    slot.bind(next);

    expect(next.given).toEqual(['orbit after a drag']);
  });

  it('gives a stage of another scene no pose', () => {
    const slot = createEditorCameras().slot('Camera3D');
    slot.bind(stage('orbit of main'))();

    const next = stage(null, 'res://other.tscn');
    slot.bind(next);

    expect(next.given).toEqual([]);
  });

  it('gives the first stage of a mode no pose', () => {
    const first = stage(null);
    createEditorCameras().slot('Camera3D').bind(first);

    expect(first.given).toEqual([]);
  });

  it('keeps the pose of one mode from the other', () => {
    const cameras = createEditorCameras();
    cameras.slot('Camera3D').bind(stage('3D orbit'))();

    const stage2D = stage(null);
    cameras.slot('Camera2D').bind(stage2D);

    expect(stage2D.given).toEqual([]);
  });

  it('keeps the pose of a stage an older removal no longer holds', () => {
    const slot = createEditorCameras().slot('Camera2D');
    const unbindOld = slot.bind(stage('old'));
    slot.bind(stage('new'));
    unbindOld();

    const next = stage(null);
    slot.bind(next);

    expect(next.given).toEqual([]);
  });

  it('rejects a read once the view ends', async () => {
    const cameras = createEditorCameras();
    cameras.end(new Error('expected a mounted view, got a disposed one'));

    await expect(cameras.of('2D')!.get('zoom')).rejects.toThrow('got a disposed one');
    expect(cameras.hasEnded()).toBe(true);
  });

  it('enters the tree when a stage binds, as the node waits for one', async () => {
    const cameras = createEditorCameras();
    let hasEntered = false;
    void cameras
      .of('3D')!
      .treeEntered()
      .then(() => (hasEntered = true));
    await settled();
    expect(hasEntered).toBe(false);

    cameras.slot('Camera3D').bind(stage(null));
    await settled();

    expect(hasEntered).toBe(true);
  });

  it('tells an observer of each move of the bound stage', () => {
    const cameras = createEditorCameras();
    const bound = stage(null);
    cameras.slot('Camera2D').bind(bound);
    let moves = 0;
    cameras.of('2D')!.observe(() => (moves += 1));

    bound.move();

    expect(moves).toBe(1);
  });

  it('keeps an observer across a new stage, and lets go of the old one', () => {
    const cameras = createEditorCameras();
    const slot = cameras.slot('Camera3D');
    const old = stage(null);
    let moves = 0;
    cameras.of('3D')!.observe(() => (moves += 1));
    slot.bind(old)();
    const next = stage(null);
    slot.bind(next);
    moves = 0;

    old.move();
    next.move();

    expect(moves).toBe(1);
  });

  it('tells an observer when a stage binds, as its pose may change then', () => {
    const cameras = createEditorCameras();
    let moves = 0;
    cameras.of('3D')!.observe(() => (moves += 1));

    cameras.slot('Camera3D').bind(stage(null));

    expect(moves).toBe(1);
  });

  it('stops telling an observer that stopped observing', () => {
    const cameras = createEditorCameras();
    const bound = stage(null);
    cameras.slot('Camera3D').bind(bound);
    let moves = 0;
    const stopObserving = cameras.of('3D')!.observe(() => (moves += 1));

    stopObserving();
    bound.move();

    expect(moves).toBe(0);
  });
});
