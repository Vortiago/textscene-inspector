import { isTypingTarget } from '@textscene/utils/isTypingTarget';
import { resolveNavMode } from '../editorView/godotEditorCursor.js';
import { exitPointerLock, requestPointerLock } from '../editorView/pointerLock.js';
import {
  ESCAPE_ECHO_MS,
  consumeEditorViewKey,
  freelookDirectionOf,
  isFreelookToggleKey,
} from '../editorView/editorKeyBindings.js';
import type { StageInput, StageInputScope, StageRequest } from './renderThreadMessages.js';

/** What the page reads of the worker's view to decide a key's default action. */
export interface StageInputView {
  /** False in orthographic view, where the right button pans. */
  isFreelookAvailable(): boolean;
}

const POINTER_FIELDS = [
  'pointerId',
  'pointerType',
  'isPrimary',
  'button',
  'buttons',
  'movementX',
  'movementY',
  'pressure',
  'width',
  'height',
] as const;
const MODIFIER_FIELDS = ['altKey', 'ctrlKey', 'shiftKey', 'metaKey'] as const;
const WHEEL_FIELDS = ['deltaX', 'deltaY', 'deltaZ', 'deltaMode'] as const;
const KEY_FIELDS = ['key', 'code', 'repeat', 'location'] as const;

type Send = (input: StageInput) => void;

/** Returns the removal of every listener. */
export function forwardStageInput(canvas: HTMLCanvasElement, send: Send, view: StageInputView): () => void {
  const document = canvas.ownerDocument;
  const window = document.defaultView!;
  let heldRightPointer: number | null = null;
  /** The pointers pressed on the canvas: their lift ends a drag at the stage before any capture lands. */
  const pressedOnStage = new Set<number>();
  let isLocked = false;
  /** When the pointer lock last ended, on the clock of `performance.now()`. */
  let lockEndedAt = -Infinity;

  const isFreelookActive = () =>
    document.pointerLockElement === canvas || (heldRightPointer !== null && view.isFreelookAvailable());

  const forward = (scope: StageInputScope) => (event: Event) => send(stageInputOf(event, scope, canvas));
  const forwardPointer = (event: Event) =>
    send(stageInputOf(event, event.target === canvas ? 'stage' : 'window', canvas));

  function onPointerDown(event: PointerEvent): void {
    // Middle-click opens the auto-scroll widget, which eats the motion events of the drag.
    if (resolveNavMode(event.button, event, 'perspective')) event.preventDefault();
    if (event.button === 2) heldRightPointer = event.pointerId;
    pressedOnStage.add(event.pointerId);
    send(stageInputOf(event, 'stage', canvas));
  }

  function onPointerEnd(event: PointerEvent): void {
    if (event.pointerId === heldRightPointer) heldRightPointer = null;
    const isStageDrag = pressedOnStage.delete(event.pointerId);
    send(stageInputOf(event, isStageDrag || event.target === canvas ? 'stage' : 'window', canvas));
  }

  function onBlur(event: Event): void {
    // A button released while another window has focus sends this page no pointerup.
    heldRightPointer = null;
    pressedOnStage.clear();
    send(stageInputOf(event, 'window', canvas));
  }

  function onBrowserDefault(event: Event): void {
    // Not passive: a zoom must not also scroll the page behind the canvas.
    event.preventDefault();
    send(stageInputOf(event, 'stage', canvas));
  }

  function onKey(event: KeyboardEvent): void {
    if (isTypingTarget(event.target)) return;
    if (isEscapeEcho(event)) event.stopImmediatePropagation();
    const isAtStage = event.target === canvas;
    takeKeyDefaults(event, isAtStage, isFreelookActive());
    send(stageInputOf(event, isAtStage ? 'stage' : 'window', canvas));
  }

  const isEscapeEcho = (event: KeyboardEvent) =>
    event.type === 'keydown' && event.code === 'Escape' && performance.now() - lockEndedAt < ESCAPE_ECHO_MS;

  function onPointerLockChange(event: Event): void {
    const wasLocked = isLocked;
    isLocked = document.pointerLockElement === canvas;
    if (wasLocked && !isLocked) lockEndedAt = performance.now();
    send({ ...stageInputOf(event, 'document', canvas), fields: { isLocked } });
  }

  const listeners: [EventTarget, string, EventListener, AddEventListenerOptions?][] = [
    [canvas, 'pointerdown', onPointerDown as EventListener],
    [canvas, 'pointerenter', forward('stage')],
    [canvas, 'pointerleave', forward('stage')],
    [canvas, 'lostpointercapture', onPointerEnd as EventListener],
    [canvas, 'click', forward('stage')],
    [canvas, 'dblclick', forward('stage')],
    [canvas, 'wheel', onBrowserDefault, { passive: false }],
    [canvas, 'contextmenu', onBrowserDefault],
    [window, 'pointermove', forwardPointer],
    [window, 'pointerup', onPointerEnd as EventListener],
    [window, 'pointercancel', onPointerEnd as EventListener],
    // Capture, so a key of the view reaches the worker before another shortcut of the page stops it.
    [window, 'keydown', onKey as EventListener, { capture: true }],
    [window, 'keyup', onKey as EventListener, { capture: true }],
    [window, 'blur', onBlur],
    [document, 'pointerlockchange', onPointerLockChange],
    [document, 'visibilitychange', forward('document')],
  ];
  for (const [target, type, listener, options] of listeners) target.addEventListener(type, listener, options);
  return () => {
    for (const [target, type, listener, options] of listeners)
      target.removeEventListener(type, listener, options);
  };
}

/** The worker's freelook and view keys decide these on the page, where the event can still be stopped. */
function takeKeyDefaults(event: KeyboardEvent, isAtStage: boolean, isFreelookActive: boolean): void {
  const isAlt = event.code === 'AltLeft' || event.code === 'AltRight';
  if (event.type === 'keyup') {
    if (isFreelookActive && isAlt) event.preventDefault();
    return;
  }
  // Godot accepts every key event while freelook is on (node_3d_editor_plugin.cpp:2768-2772).
  if (isFreelookActive) event.stopImmediatePropagation();
  if (isAtStage && isFreelookToggleKey(event)) {
    event.preventDefault();
    return;
  }
  if (isAtStage && consumeEditorViewKey(event)) return;
  // A flight key under Ctrl or Meta is a chord of the page or the browser.
  if (isFreelookActive && !event.ctrlKey && !event.metaKey && (freelookDirectionOf(event.code) || isAlt)) {
    event.preventDefault();
  }
}

/** Positions are in the canvas's own CSS pixels: the worker's stand-in has its corner at 0, 0. */
function stageInputOf(event: Event, scope: StageInputScope, canvas: HTMLCanvasElement): StageInput {
  const fields: Record<string, string | number | boolean> = { timeStamp: event.timeStamp };
  copyFields(event, MODIFIER_FIELDS, fields);
  copyFields(event, POINTER_FIELDS, fields);
  copyFields(event, WHEEL_FIELDS, fields);
  copyFields(event, KEY_FIELDS, fields);
  if ('clientX' in event) {
    const { left, top } = canvas.getBoundingClientRect();
    const { clientX, clientY, offsetX, offsetY } = event as MouseEvent;
    fields.clientX = clientX - left;
    fields.clientY = clientY - top;
    // The browser's own offset on the canvas: it keeps the fraction of the pointer that `clientX` drops.
    const isOnCanvas = event.target === canvas;
    fields.offsetX = isOnCanvas ? offsetX : clientX - left;
    fields.offsetY = isOnCanvas ? offsetY : clientY - top;
  }
  return { type: event.type, scope, fields };
}

function copyFields(
  event: Event,
  names: readonly string[],
  fields: Record<string, string | number | boolean>
): void {
  for (const name of names) {
    const value = (event as unknown as Record<string, unknown>)[name];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      fields[name] = value;
  }
}

/** Carries out the worker's ask on the canvas, which the browser binds the capture and the lock to. */
export function answerStageRequest(canvas: HTMLCanvasElement, request: StageRequest): void {
  if (request.kind === 'pointerLock') {
    if (request.isLocked) lockPointer(canvas);
    else exitPointerLock(canvas);
    return;
  }
  try {
    if (request.isCaptured) canvas.setPointerCapture(request.pointerId);
    else canvas.releasePointerCapture(request.pointerId);
  } catch {
    /* The pointer lifted before the ask arrived, which leaves nothing to capture. */
  }
}

function lockPointer(canvas: HTMLCanvasElement): void {
  // Focus leaves the control that started the toggle: Space would press a focused button.
  canvas.focus({ preventScroll: true });
  requestPointerLock(canvas);
}
