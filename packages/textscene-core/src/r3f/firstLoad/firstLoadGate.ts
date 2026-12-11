import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { SettledFrames } from '../../resources/settledFrames.js';
import type { ViewWork } from '../../resources/viewWork.js';
import { isViewWorking } from '../sceneWork.js';

/** Holds a view's draws until its first load settles (editor_node.cpp:4745-4792). */
export class FirstLoadGate {
  private readonly settle = new SettledFrames();
  /** Written only by `advance`. Once open, a later load draws as it arrives. */
  private isOpen: boolean;

  constructor(private readonly work: ViewWork | null) {
    this.isOpen = work === null;
  }

  /** Written only by `advance`: true in the frame the gate opens, the view's first drawn frame. */
  isOpening = false;

  /** @perFrame once a frame, before the frame's draws */
  advance(): void {
    this.isOpening = false;
    if (this.isOpen) return;
    this.settle.advance(isViewWorking(this.work));
    this.isOpen = this.settle.hasSettled;
    this.isOpening = this.isOpen;
  }

  get isHeld(): boolean {
    return !this.isOpen;
  }
}

/** A renderer with no gate, as in a test, draws every frame. */
const holdOf = perObject((_gl: THREE.WebGLRenderer): { gate: FirstLoadGate | null } => ({ gate: null }));

export function holdDrawsWith(gl: THREE.WebGLRenderer, gate: FirstLoadGate): () => void {
  const hold = holdOf(gl);
  hold.gate = gate;
  return () => {
    if (hold.gate === gate) hold.gate = null;
  };
}

/**
 * Whether `gl`'s view skips this frame's draws.
 * @perFrame
 */
export function isFirstLoadHeld(gl: THREE.WebGLRenderer): boolean {
  return holdOf(gl).gate?.isHeld ?? false;
}
