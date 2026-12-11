import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { COMMIT_FRAMES_AFTER_SETTLE } from '../../resources/ResourceLoaderContext.js';
import type { ViewWork } from '../../resources/viewWork.js';
import { isViewWorking } from '../sceneWork.js';

/** Godot instantiates a scene only once it has loaded (editor_node.cpp:4745-4792): no half-loaded frame. */
export class FirstLoadGate {
  /** Written only by `advance`: the frames since the view last had work in flight. */
  private settledFrames = 0;
  /** Written only by `advance`. Once open, a later load draws as it arrives. */
  private isOpen: boolean;

  constructor(private readonly work: ViewWork | null) {
    this.isOpen = work === null;
  }

  /** @perFrame once a frame, before the frame's draws */
  advance(): void {
    if (this.isOpen) return;
    this.settledFrames = isViewWorking(this.work) ? 0 : this.settledFrames + 1;
    this.isOpen = this.settledFrames > COMMIT_FRAMES_AFTER_SETTLE;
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
