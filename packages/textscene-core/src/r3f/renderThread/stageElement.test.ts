import { describe, expect, it, vi } from 'vitest';
import { createStageElement } from './stageElement.js';
import type { StageInput, StageRequest } from './renderThreadMessages.js';

function stageWithRequests() {
  const requests: StageRequest[] = [];
  const stage = createStageElement((request) => requests.push(request));
  return { stage, requests };
}

const keyAtStage: StageInput = { type: 'keydown', scope: 'stage', fields: { code: 'KeyF', shiftKey: true } };

describe('createStageElement', () => {
  it('hands a key heard on the canvas to the window capture, the stage, then the window bubble', () => {
    const { stage } = stageWithRequests();
    const heard: string[] = [];
    const view = stage.element.ownerDocument.defaultView!;
    view.addEventListener('keydown', () => heard.push('window capture'), { capture: true });
    view.addEventListener('keydown', () => heard.push('window bubble'));
    stage.element.addEventListener('keydown', (event) => {
      heard.push('stage');
      expect(stage.element.contains(event.target as Node)).toBe(true);
      expect((event as KeyboardEvent).code).toBe('KeyF');
    });

    stage.dispatch(keyAtStage);

    expect(heard).toEqual(['window capture', 'stage', 'window bubble']);
  });

  it('hands an input heard on the window to the window alone, from outside the stage', () => {
    const { stage } = stageWithRequests();
    const onStage = vi.fn();
    let target: EventTarget | null = null;
    stage.element.addEventListener('pointerup', onStage);
    stage.element.ownerDocument.defaultView!.addEventListener(
      'pointerup',
      (event) => (target = event.target)
    );

    stage.dispatch({ type: 'pointerup', scope: 'window', fields: { pointerId: 1 } });

    expect(onStage).not.toHaveBeenCalled();
    expect(stage.element.contains(target)).toBe(false);
  });

  it('stops the listeners after one that stops the event at once', () => {
    const { stage } = stageWithRequests();
    const later = vi.fn();
    const view = stage.element.ownerDocument.defaultView!;
    view.addEventListener('keydown', (event) => event.stopImmediatePropagation(), { capture: true });
    view.addEventListener('keydown', later, { capture: true });
    stage.element.addEventListener('keydown', later);

    stage.dispatch(keyAtStage);

    expect(later).not.toHaveBeenCalled();
  });

  it('removes a listener by the listener and its capture', () => {
    const { stage } = stageWithRequests();
    const listener = vi.fn();
    const view = stage.element.ownerDocument.defaultView!;
    view.addEventListener('keydown', listener, { capture: true });
    view.removeEventListener('keydown', listener, { capture: true });

    stage.dispatch(keyAtStage);

    expect(listener).not.toHaveBeenCalled();
  });

  it('asks the page for a pointer capture and holds it until the page reports it lost', () => {
    const { stage, requests } = stageWithRequests();

    stage.element.setPointerCapture(3);
    const heldAfterCapture = stage.element.hasPointerCapture(3);
    stage.dispatch({ type: 'lostpointercapture', scope: 'stage', fields: { pointerId: 3 } });

    expect(requests).toEqual([{ kind: 'pointerCapture', pointerId: 3, isCaptured: true }]);
    expect(heldAfterCapture).toBe(true);
    expect(stage.element.hasPointerCapture(3)).toBe(false);
  });

  it('asks the page for the pointer lock, and holds it from the page’s lock change', () => {
    const { stage, requests } = stageWithRequests();
    const document = stage.element.ownerDocument;
    const changed = vi.fn();
    document.addEventListener('pointerlockchange', changed);

    void stage.element.requestPointerLock();
    stage.dispatch({ type: 'pointerlockchange', scope: 'document', fields: { isLocked: true } });

    expect(requests).toEqual([{ kind: 'pointerLock', isLocked: true }]);
    expect(document.pointerLockElement).toBe(stage.element);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('asks the page to end the lock', () => {
    const { stage, requests } = stageWithRequests();

    stage.element.ownerDocument.exitPointerLock();

    expect(requests).toEqual([{ kind: 'pointerLock', isLocked: false }]);
  });

  it('measures as the stage the page last reported', () => {
    const { stage } = stageWithRequests();

    stage.resize(640, 360);

    expect(stage.element.getBoundingClientRect()).toMatchObject({ left: 0, top: 0, width: 640, height: 360 });
    expect(stage.element.clientWidth).toBe(640);
  });
});
