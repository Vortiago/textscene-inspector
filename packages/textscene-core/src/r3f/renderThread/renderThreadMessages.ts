/** The data the page and its render worker send each other about a view. */

import type { ViewQuality, ViewShow } from '@textscene/utils/viewShow';
import type { ViewportMode } from '../viewportMode.js';
import type { ProviderReach } from './remoteProvider.js';

/** The page opened, or switched to, a scene: the worker opens its own copy, and its commands follow. */
export interface WorkerSceneOpen {
  rootScenePath: string;
  reach: ProviderReach;
}

/** The view's options as data: a node crosses as its path, and a callback as whether there is one. */
export interface WorkerViewOptions {
  visible?: boolean;
  camera?: string | null;
  show?: Partial<ViewShow>;
  quality?: Partial<ViewQuality>;
  /** As `selected`: undefined leaves the outline to the view, null outlines nothing. */
  selected?: string | null;
  hasOnSelect: boolean;
}

/** The canvas element's size in CSS pixels. */
export interface StageSize {
  width: number;
  height: number;
  /** The page's `devicePixelRatio`, which a worker has none of. */
  devicePixelRatio: number;
}

/** A new stage: a mode's canvas, transferred, which replaces the stage before it. */
export interface StageMount {
  /** Numbers the stage, so a late report of the stage it replaced settles nothing. */
  view: number;
  canvas: OffscreenCanvas;
  mode: ViewportMode;
  options: WorkerViewOptions;
  size: StageSize;
}

/** Where the page heard an input: on the stage's canvas, on its window, or on its document. */
export type StageInputScope = 'stage' | 'window' | 'document';

/** A page input event as data, its pointer in the stage's own CSS pixels. */
export interface StageInput {
  type: string;
  scope: StageInputScope;
  fields: Readonly<Record<string, string | number | boolean>>;
}

/** What the worker's stand-in element asks of the page's canvas, which owns the browser's answer. */
export type StageRequest =
  | { kind: 'pointerCapture'; pointerId: number; isCaptured: boolean }
  | { kind: 'pointerLock'; isLocked: boolean };
