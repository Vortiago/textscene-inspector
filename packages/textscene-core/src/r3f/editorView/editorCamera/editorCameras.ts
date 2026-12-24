import type { NodeHandle } from '../../../scene/nodeHandle.js';
import { nodeNotFound } from '../../../scene/nodeHandle.js';
import { valueArguments, type CallResult } from '../../../scene/portedMethod.js';
import type { SceneValue } from '../../../scene/variant.js';
import type { ViewportMode } from '../../viewportMode.js';
import { EDITOR_CONTROLS_HELP, type EditorControlsHelp } from '../controlsHelp.js';

/** What a mounted stage does to its camera. The node waits for one, as the stage loads on demand. */
export interface EditorCameraBacking {
  /** A stage drawn by a render worker answers later. */
  get(property: string): SceneValue | null | Promise<SceneValue | null>;
  set(property: string, value: SceneValue): boolean | Promise<boolean>;
  call(method: string, args: readonly SceneValue[]): CallResult | Promise<CallResult>;
  /** The view keeps it while the stage is unmounted, and gives it to the next stage of the mode. */
  pose(): unknown;
  setPose(pose: unknown): void;
  /** The scene the stage draws now: a pose returns to its own scene alone (editor_node.cpp:4816). */
  scene(): string;
  /** Calls `listener` after each change of the pose. Returns the removal. */
  observe(listener: () => void): () => void;
}

/** The editor camera node: a scene node's members, and when its stage binds and moves it. */
export interface EditorCameraNode extends NodeHandle {
  /** Resolves once a stage of the mode is mounted, as Godot's `tree_entered`, now if one is. */
  treeEntered(): Promise<void>;
  /** Calls `listener` after each change of the pose, a new stage's included. Returns the removal. */
  observe(listener: () => void): () => void;
}

export type EditorCameraType = 'Camera3D' | 'Camera2D';

/** One camera node, and the seat its mode's stage fills while it is mounted. */
export interface EditorCameraSlot {
  readonly node: EditorCameraNode;
  /** Returns the removal: a newer stage may bind before the old one unmounts. */
  bind(backing: EditorCameraBacking): () => void;
}

export interface EditorCameras {
  /** Null in the In-game mode, which draws through the game's own camera. */
  of(mode: ViewportMode): EditorCameraNode | null;
  slot(type: EditorCameraType): EditorCameraSlot;
  /** Every read and write after this rejects with `reason`. */
  end(reason: Error): void;
  hasEnded(): boolean;
}

export function createEditorCameras(): EditorCameras {
  let ended: Error | null = null;
  const isEnded = () => ended;
  const slots = {
    Camera3D: createSlot('Camera3D', isEnded),
    Camera2D: createSlot('Camera2D', isEnded),
  };
  return {
    of: (mode) => (mode === 'in-game' ? null : slots[mode === '3D' ? 'Camera3D' : 'Camera2D'].node),
    slot: (type) => slots[type],
    end(reason) {
      ended = reason;
      slots.Camera3D.end(reason);
      slots.Camera2D.end(reason);
    },
    hasEnded: () => ended !== null,
  };
}

/** @notPerFrame the slot builds once for each mounted stage */
function createSlot(
  type: EditorCameraType,
  ended: () => Error | null
): EditorCameraSlot & { end(reason: Error): void } {
  let bound: EditorCameraBacking | null = null;
  // Godot's viewport keeps its camera through a switch to the 2D editor and back.
  let kept: { scene: string; pose: unknown } | null = null;
  let waiters: { resolve(backing: EditorCameraBacking): void; reject(reason: Error): void }[] = [];
  const observers = new Set<() => void>();
  const notify = () => observers.forEach((observer) => observer());
  let stopObservingBacking = () => {};

  /** @perFrame */
  function mounted(): Promise<EditorCameraBacking> {
    const reason = ended();
    if (reason) return Promise.reject(reason);
    if (bound) return Promise.resolve(bound);
    return waitForStage();
  }

  /** @notPerFrame a script waits only until the first stage mounts */
  function waitForStage(): Promise<EditorCameraBacking> {
    return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
  }

  const name = `@Editor${type}`;
  const path = `/root/${name}`;
  const node: EditorCameraNode = {
    path,
    name,
    type,
    getNode(relative) {
      throw nodeNotFound(path, relative);
    },
    getNodeOrNull: () => null,
    getParent: () => null,
    getChildren: () => [],
    getGlbParts: () => [],
    isInsideTree: () => bound !== null && ended() === null,
    /** @perFrame */
    get: async (property) => (await mounted()).get(property),
    set: async (property, value) => (await mounted()).set(property, value),
    call: async (method, ...args) =>
      (await mounted()).call(method, valueArguments(args, `${type}::${method}`)),
    treeEntered: async () => void (await mounted()),
    observe(observer) {
      observers.add(observer);
      return () => void observers.delete(observer);
    },
  };

  return {
    node,
    bind(backing) {
      if (kept?.scene === backing.scene()) backing.setPose(kept.pose);
      bound = backing;
      stopObservingBacking();
      stopObservingBacking = backing.observe(notify);
      notify();
      const woken = waiters;
      waiters = [];
      woken.forEach((waiter) => waiter.resolve(backing));
      return () => {
        if (bound !== backing) return;
        kept = { scene: backing.scene(), pose: backing.pose() };
        bound = null;
        stopObservingBacking();
        stopObservingBacking = () => {};
      };
    },
    end(reason) {
      bound = null;
      stopObservingBacking();
      observers.clear();
      const left = waiters;
      waiters = [];
      left.forEach((waiter) => waiter.reject(reason));
    },
  };
}

/** What a view answers of its editor modes: `mountScene` and a `TscnCanvas` ref give it. */
export interface EditorViewAnswers {
  /** The current editor mode's camera, never in the scene tree. Null in the In-game mode. */
  readonly editorCamera: EditorCameraNode | null;
  /** The input bindings of each editor mode, for a host's help. */
  readonly controlsHelp: EditorControlsHelp;
}

/** Gives a view's answers the camera of the mode that `mode` reads at each access, and the bindings. */
export function withEditorView<Answers extends object>(
  answers: Answers,
  cameras: EditorCameras,
  mode: () => ViewportMode
): Answers & EditorViewAnswers {
  return Object.defineProperties(answers, {
    /** @perFrame */
    editorCamera: { get: () => cameras.of(mode()), enumerable: true },
    controlsHelp: { value: EDITOR_CONTROLS_HELP, enumerable: true },
  }) as Answers & EditorViewAnswers;
}
