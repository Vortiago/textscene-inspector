import type { CanvasView, NodeHandle, SceneValue, ViewportMode } from '@textscene/renderer';

type EditorCamera = NonNullable<CanvasView['editorCamera']>;
type CameraType = 'Camera3D' | 'Camera2D';
type CallResult = Awaited<ReturnType<NodeHandle['call']>>;
type CallArgument = Parameters<NodeHandle['call']>[1];

/** What a mounted stage does to its camera. */
export interface CameraBacking {
  get(property: string): SceneValue | null;
  set(property: string, value: SceneValue): boolean;
  call(method: string, args: readonly CallArgument[]): CallResult | Promise<CallResult>;
}

export interface FakeEditorCameras {
  /** Null in the In-game mode, which draws through no editor camera. */
  of(mode: ViewportMode): EditorCamera | null;
  /** Returns the removal. */
  bind(type: CameraType, backing: CameraBacking): () => void;
  /** Tells the camera's observers of a move the user made through the stage. */
  moved(type: CameraType): void;
}

/** The two editor cameras of a view: a node waits for a backing, as the real one waits for its stage. */
export function fakeEditorCameras(): FakeEditorCameras {
  const cameras = { Camera3D: fakeCamera('Camera3D'), Camera2D: fakeCamera('Camera2D') };
  return {
    of: (mode) => (mode === 'in-game' ? null : cameras[mode === '3D' ? 'Camera3D' : 'Camera2D'].node),
    bind: (type, backing) => cameras[type].bind(backing),
    moved: (type) => cameras[type].notify(),
  };
}

function fakeCamera(type: CameraType) {
  let bound: CameraBacking | null = null;
  let waiters: ((backing: CameraBacking) => void)[] = [];
  const mounted = () =>
    bound
      ? Promise.resolve(bound)
      : new Promise<CameraBacking>((resolve) => {
          waiters.push(resolve);
        });
  const observers = new Set<() => void>();
  const notify = () => observers.forEach((observer) => observer());
  const name = `@Editor${type}`;
  const node: EditorCamera = {
    path: `/root/${name}`,
    name,
    type,
    getNode() {
      throw new Error(`${name} has no children`);
    },
    getNodeOrNull: () => null,
    getParent: () => null,
    getChildren: () => [],
    getGlbParts: () => [],
    isInsideTree: () => bound !== null,
    get: async (property) => (await mounted()).get(property),
    set: async (property, value) => {
      const isSet = (await mounted()).set(property, value);
      notify();
      return isSet;
    },
    call: async (method, ...args) => (await mounted()).call(method, args),
    treeEntered: async () => void (await mounted()),
    observe(observer) {
      observers.add(observer);
      return () => void observers.delete(observer);
    },
  };
  return {
    node,
    notify,
    bind(backing: CameraBacking) {
      bound = backing;
      notify();
      const woken = waiters;
      waiters = [];
      woken.forEach((resolve) => resolve(backing));
      return () => {
        if (bound === backing) bound = null;
      };
    },
  };
}
