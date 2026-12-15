/**
 * The render worker's stand-in for the stage's canvas element: the 3D editor's input code listens on
 * it, its window and its document as it does on the page, and the page's forwarded inputs reach them
 * in the order the browser would deliver them.
 */

import type { StageInput, StageRequest } from './renderThreadMessages.js';

type Listener = EventListenerOrEventListenerObject;

interface Registration {
  listener: Listener;
  isCapture: boolean;
}

/** A target with listeners and no tree: the stage element builds the path an event takes. */
class ListenerTarget {
  readonly #listeners = new Map<string, Registration[]>();

  addEventListener(
    type: string,
    listener: Listener | null,
    options?: boolean | AddEventListenerOptions
  ): void {
    if (!listener) return;
    const isCapture = isCaptureOption(options);
    const registered = this.#listeners.get(type) ?? [];
    if (registered.some((entry) => entry.listener === listener && entry.isCapture === isCapture)) return;
    this.#listeners.set(type, [...registered, { listener, isCapture }]);
  }

  removeEventListener(
    type: string,
    listener: Listener | null,
    options?: boolean | EventListenerOptions
  ): void {
    const isCapture = isCaptureOption(options);
    const registered = this.#listeners.get(type);
    if (!registered) return;
    this.#listeners.set(
      type,
      registered.filter((entry) => entry.listener !== listener || entry.isCapture !== isCapture)
    );
  }

  /** Calls this target's capture or bubble listeners, until one stops the event at once. */
  deliver(event: ForwardedEvent, isCapture: boolean): void {
    // Each change replaces the array, so a listener added or removed here acts from the next event, as in the DOM.
    for (const { listener, isCapture: isListenerCapture } of this.#listeners.get(event.type) ?? []) {
      if (isListenerCapture !== isCapture) continue;
      event.currentTarget = this;
      if (typeof listener === 'function') listener.call(this, event as unknown as Event);
      else listener.handleEvent(event as unknown as Event);
      if (event.isStoppedAtOnce) return;
    }
  }
}

function isCaptureOption(options: boolean | EventListenerOptions | undefined): boolean {
  return typeof options === 'boolean' ? options : (options?.capture ?? false);
}

/** A page event's fields on an object the worker's listeners read as an event. */
class ForwardedEvent {
  currentTarget: ListenerTarget | null = null;
  defaultPrevented = false;
  isStopped = false;
  isStoppedAtOnce = false;

  constructor(
    readonly type: string,
    readonly target: ListenerTarget,
    fields: StageInput['fields']
  ) {
    Object.assign(this, fields);
  }

  /** The page decided its own default action before it forwarded the event. */
  preventDefault(): void {
    this.defaultPrevented = true;
  }

  stopPropagation(): void {
    this.isStopped = true;
  }

  stopImmediatePropagation(): void {
    this.isStopped = true;
    this.isStoppedAtOnce = true;
  }
}

/** Stands for an event target the page did not forward: a key heard on another element of the page. */
const ELSEWHERE = new ListenerTarget();

export interface StageElement {
  /** Reads as the canvas to the input code, which reads only the members it defines. */
  element: HTMLElement;
  dispatch(input: StageInput): void;
  /** The canvas's size in CSS pixels, which a forwarded pointer's position is relative to. */
  resize(width: number, height: number): void;
}

/** The page's canvas as its input code reads it. Its asks go to the page, which holds the capture and the lock. */
class StageCanvas extends ListenerTarget {
  readonly tabIndex = 0;
  readonly style = {};
  readonly ownerDocument: StageDocument;
  width = 0;
  height = 0;
  readonly captured = new Set<number>();

  constructor(readonly request: (request: StageRequest) => void) {
    super();
    this.ownerDocument = new StageDocument(this);
  }

  get clientWidth(): number {
    return this.width;
  }

  get clientHeight(): number {
    return this.height;
  }

  hasAttribute(name: string): boolean {
    return name === 'tabindex';
  }

  /** The page owns focus: its own canvas takes it on a pointer, so the worker never moves it. */
  focus(): void {}

  contains(node: unknown): boolean {
    return node === this;
  }

  getBoundingClientRect() {
    const { width, height } = this;
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height };
  }

  setPointerCapture(pointerId: number): void {
    this.captured.add(pointerId);
    this.request({ kind: 'pointerCapture', pointerId, isCaptured: true });
  }

  releasePointerCapture(pointerId: number): void {
    if (!this.captured.delete(pointerId)) return;
    this.request({ kind: 'pointerCapture', pointerId, isCaptured: false });
  }

  hasPointerCapture(pointerId: number): boolean {
    return this.captured.has(pointerId);
  }

  requestPointerLock(): Promise<void> {
    this.request({ kind: 'pointerLock', isLocked: true });
    return Promise.resolve();
  }
}

class StageDocument extends ListenerTarget {
  readonly defaultView = new ListenerTarget();
  readonly activeElement = null;
  isLocked = false;

  constructor(readonly canvas: StageCanvas) {
    super();
  }

  get pointerLockElement(): StageCanvas | null {
    return this.isLocked ? this.canvas : null;
  }

  exitPointerLock(): void {
    this.canvas.request({ kind: 'pointerLock', isLocked: false });
  }

  hasFocus(): boolean {
    return false;
  }
}

export function createStageElement(request: (request: StageRequest) => void): StageElement {
  const element = new StageCanvas(request);
  const document = element.ownerDocument;
  const view = document.defaultView;

  function heard(input: StageInput): void {
    if (input.type === 'lostpointercapture') element.captured.delete(Number(input.fields.pointerId));
    if (input.type === 'pointerlockchange') document.isLocked = input.fields.isLocked === true;
  }

  /** The capture half runs down from the window, and the bubble half back up, as the DOM's. */
  function deliver(event: ForwardedEvent, path: readonly ListenerTarget[]): void {
    for (const target of path) {
      target.deliver(event, true);
      if (event.isStopped) return;
    }
    for (const target of [...path].reverse()) {
      target.deliver(event, false);
      if (event.isStopped) return;
    }
  }

  return {
    element: element as unknown as HTMLElement,
    dispatch(input) {
      heard(input);
      if (input.scope === 'document') {
        deliver(new ForwardedEvent(input.type, document, input.fields), [document]);
        return;
      }
      if (input.scope === 'window') {
        const target = isKey(input.type) ? ELSEWHERE : view;
        deliver(new ForwardedEvent(input.type, target, input.fields), [view]);
        return;
      }
      deliver(new ForwardedEvent(input.type, element, input.fields), [view, document, element]);
    },
    resize(width, height) {
      element.width = width;
      element.height = height;
    },
  };
}

function isKey(type: string): boolean {
  return type === 'keydown' || type === 'keyup';
}
