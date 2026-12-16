import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerStageRequest, forwardStageInput } from './forwardStageInput.js';
import type { StageInput } from './renderThreadMessages.js';

function mountedCanvas() {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  document.body.appendChild(canvas);
  canvas.getBoundingClientRect = () => ({ left: 100, top: 40, width: 640, height: 360 }) as DOMRect;
  const sent: StageInput[] = [];
  const stop = forwardStageInput(canvas, (input) => sent.push(input), { isFreelookAvailable: () => true });
  return { canvas, sent, stop };
}

let stops: (() => void)[] = [];
afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
  document.body.replaceChildren();
});

function forwarding() {
  const mounted = mountedCanvas();
  stops.push(mounted.stop);
  return mounted;
}

const key = (code: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });

describe('forwardStageInput', () => {
  it('forwards a press in the canvas’s own pixels', () => {
    const { canvas, sent } = forwarding();

    canvas.dispatchEvent(
      new MouseEvent('pointerdown', { clientX: 130, clientY: 90, button: 0, bubbles: true })
    );

    expect(sent).toEqual([
      expect.objectContaining({
        type: 'pointerdown',
        scope: 'stage',
        fields: expect.objectContaining({ clientX: 30, clientY: 50, button: 0 }),
      }),
    ]);
  });

  it('forwards the browser’s own offset of an event on the canvas, which keeps the pointer’s fraction', () => {
    const { canvas, sent } = forwarding();
    const press = new MouseEvent('pointerdown', { clientX: 130, clientY: 90, bubbles: true });
    Object.defineProperties(press, { offsetX: { value: 30.5 }, offsetY: { value: 50.5 } });

    canvas.dispatchEvent(press);

    expect(sent[0]!.fields).toMatchObject({ offsetX: 30.5, offsetY: 50.5 });
  });

  it('measures the offset of an event elsewhere on the window from the canvas', () => {
    const { sent } = forwarding();

    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 130, clientY: 90 }));

    expect(sent[0]).toMatchObject({ scope: 'window', fields: { offsetX: 30, offsetY: 50 } });
  });

  it('keeps the middle button from opening the auto-scroll, and leaves a plain left press its default', () => {
    const { canvas } = forwarding();
    const middle = new MouseEvent('pointerdown', { button: 1, bubbles: true, cancelable: true });
    const left = new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true });

    canvas.dispatchEvent(middle);
    canvas.dispatchEvent(left);

    expect(middle.defaultPrevented).toBe(true);
    expect(left.defaultPrevented).toBe(false);
  });

  it('keeps a wheel over the canvas from scrolling the page', () => {
    const { canvas, sent } = forwarding();
    const wheel = new WheelEvent('wheel', { deltaY: 100, cancelable: true });

    canvas.dispatchEvent(wheel);

    expect(wheel.defaultPrevented).toBe(true);
    expect(sent[0]).toMatchObject({ type: 'wheel', fields: { deltaY: 100 } });
  });

  it('forwards a key on the canvas at the stage, and one elsewhere on the window', () => {
    const { canvas, sent } = forwarding();
    const button = document.body.appendChild(document.createElement('button'));

    canvas.dispatchEvent(key('KeyO'));
    button.dispatchEvent(key('KeyO'));

    expect(sent.map(({ scope }) => scope)).toEqual(['stage', 'window']);
  });

  it('forwards no key typed into a text field', () => {
    const { sent } = forwarding();
    const field = document.body.appendChild(document.createElement('input'));

    field.dispatchEvent(key('KeyW'));

    expect(sent).toEqual([]);
  });

  it('takes the default of a numpad view key and of the freelook toggle on the canvas', () => {
    const { canvas } = forwarding();
    const numpad = key('Numpad1');
    const toggle = key('KeyF', { shiftKey: true });

    canvas.dispatchEvent(numpad);
    canvas.dispatchEvent(toggle);

    expect(numpad.defaultPrevented).toBe(true);
    expect(toggle.defaultPrevented).toBe(true);
  });

  it('keeps every key from the page’s other shortcuts while the right button flies', () => {
    const { canvas } = forwarding();
    const pageShortcut = vi.fn();
    window.addEventListener('keydown', pageShortcut);
    canvas.dispatchEvent(new MouseEvent('pointerdown', { button: 2, bubbles: true }));
    const flight = key('KeyW');

    canvas.dispatchEvent(flight);
    window.removeEventListener('keydown', pageShortcut);

    expect(pageShortcut).not.toHaveBeenCalled();
    expect(flight.defaultPrevented).toBe(true);
  });

  it('leaves the page’s shortcuts their keys once the right button lifts', () => {
    const { canvas } = forwarding();
    const pageShortcut = vi.fn();
    window.addEventListener('keydown', pageShortcut);
    canvas.dispatchEvent(new MouseEvent('pointerdown', { button: 2, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { button: 2, bubbles: true }));

    canvas.dispatchEvent(key('KeyW'));
    window.removeEventListener('keydown', pageShortcut);

    expect(pageShortcut).toHaveBeenCalledOnce();
  });

  it.each([
    [
      'the canvas loses the capture',
      (canvas: HTMLCanvasElement) => canvas.dispatchEvent(new MouseEvent('lostpointercapture')),
    ],
    ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
  ])('leaves the page’s shortcuts their keys once %s mid-flight', (_, endFlight) => {
    const { canvas } = forwarding();
    const pageShortcut = vi.fn();
    window.addEventListener('keydown', pageShortcut);
    canvas.dispatchEvent(new MouseEvent('pointerdown', { button: 2, bubbles: true }));
    endFlight(canvas);

    canvas.dispatchEvent(key('KeyW'));
    window.removeEventListener('keydown', pageShortcut);

    expect(pageShortcut).toHaveBeenCalledOnce();
  });

  it.each([
    [50, false],
    [100, true],
  ])('gives the page an Escape %i ms after the pointer lock ends: %s', (msAfter, isHeard) => {
    const { canvas } = forwarding();
    let locked: Element | null = canvas;
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => locked });
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    document.dispatchEvent(new Event('pointerlockchange'));
    locked = null;
    document.dispatchEvent(new Event('pointerlockchange'));
    const pageShortcut = vi.fn();
    window.addEventListener('keydown', pageShortcut);

    now.mockReturnValue(1000 + msAfter);
    canvas.dispatchEvent(key('Escape', { key: 'Escape' }));
    window.removeEventListener('keydown', pageShortcut);
    now.mockRestore();
    delete (document as { pointerLockElement?: unknown }).pointerLockElement;

    expect(pageShortcut).toHaveBeenCalledTimes(isHeard ? 1 : 0);
  });

  it('ends at the stage a drag that began there and lifted outside before any capture', () => {
    const { canvas, sent } = forwarding();
    canvas.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));

    document.body.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));

    expect(sent.at(-1)).toMatchObject({ type: 'pointerup', scope: 'stage' });
  });

  it('forwards a lift elsewhere at the window when no drag began on the canvas', () => {
    const { sent } = forwarding();

    document.body.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));

    expect(sent.at(-1)).toMatchObject({ type: 'pointerup', scope: 'window' });
  });

  it('stops forwarding once removed', () => {
    const { canvas, sent, stop } = forwarding();

    stop();
    canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));

    expect(sent).toEqual([]);
  });
});

describe('answerStageRequest', () => {
  function canvasWithPointerApi() {
    const canvas = document.createElement('canvas');
    canvas.setPointerCapture = vi.fn();
    canvas.releasePointerCapture = vi.fn();
    document.body.appendChild(canvas);
    return canvas;
  }

  it('captures the pointer the worker asks for', () => {
    const canvas = canvasWithPointerApi();

    answerStageRequest(canvas, { kind: 'pointerCapture', pointerId: 7, isCaptured: true });

    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);
  });

  it('releases the pointer the worker lets go of', () => {
    const canvas = canvasWithPointerApi();

    answerStageRequest(canvas, { kind: 'pointerCapture', pointerId: 7, isCaptured: false });

    expect(canvas.releasePointerCapture).toHaveBeenCalledWith(7);
  });

  it('ignores a capture for a pointer that already lifted', () => {
    const canvas = canvasWithPointerApi();
    canvas.setPointerCapture = () => {
      throw new DOMException('no such pointer', 'NotFoundError');
    };

    expect(() =>
      answerStageRequest(canvas, { kind: 'pointerCapture', pointerId: 9, isCaptured: true })
    ).not.toThrow();
  });

  it('focuses the canvas and requests the pointer lock', () => {
    const canvas = canvasWithPointerApi();
    canvas.requestPointerLock = vi.fn();

    answerStageRequest(canvas, { kind: 'pointerLock', isLocked: true });

    expect(canvas.requestPointerLock).toHaveBeenCalledOnce();
  });

  it('exits the pointer lock only while the canvas holds it', () => {
    const canvas = canvasWithPointerApi();
    document.exitPointerLock = vi.fn();
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: canvas });

    answerStageRequest(canvas, { kind: 'pointerLock', isLocked: false });
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: null });
    answerStageRequest(canvas, { kind: 'pointerLock', isLocked: false });
    delete (document as { pointerLockElement?: unknown }).pointerLockElement;

    expect(document.exitPointerLock).toHaveBeenCalledOnce();
  });
});
