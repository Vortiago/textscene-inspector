import { commandValue, sceneValueOf, type CommandValue } from '../../scene/sceneCommands.js';
import type { SceneValue } from '../../scene/variant.js';
import type { CallResult } from '../../scene/portedMethod.js';
import type {
  EditorCameraBacking,
  EditorCameras,
  EditorCameraSlot,
  EditorCameraType,
} from '../editorView/editorCamera/editorCameras.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';

/** A bound camera's pose, and the scene it belongs to, as the page's camera keeps them. */
export interface CameraSnapshot {
  type: EditorCameraType;
  scene: string;
  pose: unknown;
}

export interface EditorCameraProtocol {
  page: {
    events: { cameraSetPose: CameraSnapshot };
    serves: Record<never, never>;
  };
  worker: {
    events: {
      cameraBound: CameraSnapshot;
      cameraPose: CameraSnapshot;
      cameraUnbound: EditorCameraType;
    };
    serves: {
      cameraGet(type: EditorCameraType, property: string): Promise<CommandValue | null>;
      cameraSet(type: EditorCameraType, property: string, value: CommandValue): boolean | Promise<boolean>;
      cameraCall(type: EditorCameraType, method: string, args: CommandValue[]): Promise<CommandValue | null>;
    };
  };
}

const CAMERA_TYPES: readonly EditorCameraType[] = ['Camera3D', 'Camera2D'];

/** The worker's half: serves `cameras` to the page. */
export function relayEditorCameras(
  channel: WorkerChannel<EditorCameraProtocol>,
  cameras: EditorCameras
): EditorCameras {
  const bound = new Map<EditorCameraType, EditorCameraBacking>();
  const slots = new Map(CAMERA_TYPES.map((type) => [type, relaySlot(type)]));

  function relaySlot(type: EditorCameraType): EditorCameraSlot {
    const slot = cameras.slot(type);
    return {
      node: slot.node,
      bind(backing) {
        const unbind = slot.bind(backing);
        bound.set(type, backing);
        const snapshot = (): CameraSnapshot => ({ type, scene: backing.scene(), pose: backing.pose() });
        channel.send('cameraBound', snapshot());
        const stopObserving = backing.observe(() => channel.send('cameraPose', snapshot()));
        return () => {
          stopObserving();
          unbind();
          if (bound.get(type) !== backing) return;
          bound.delete(type);
          channel.send('cameraUnbound', type);
        };
      },
    };
  }

  // A request after the stage unbinds would wait for a bind that never comes, and keep the view pending.
  const nodeOf = (type: EditorCameraType) => {
    if (!bound.has(type)) throw new Error(`expected a stage that binds the ${type}, got none`);
    return cameras.slot(type).node;
  };
  channel.serve('cameraGet', async (type: EditorCameraType, property: string) =>
    crossingValue(await nodeOf(type).get(property))
  );
  channel.serve('cameraSet', (type: EditorCameraType, property: string, value: CommandValue) =>
    nodeOf(type).set(property, sceneValueOf(value))
  );
  channel.serve('cameraCall', async (type: EditorCameraType, method: string, args: CommandValue[]) => {
    const result = await nodeOf(type).call(method, ...args.map(sceneValueOf));
    return isSceneValue(result) ? commandValue(result) : null;
  });
  channel.on('cameraSetPose', ({ type, pose }) => bound.get(type)?.setPose(pose));

  return { ...cameras, slot: (type) => slots.get(type)! };
}

/** The page's half: binds page cameras to the worker's. Returns the stop, which unbinds each. */
export function followWorkerCameras(
  channel: PageChannel<EditorCameraProtocol>,
  cameras: EditorCameras
): () => void {
  const unbinds = new Map<EditorCameraType, () => void>();
  const followers = new Map<EditorCameraType, (snapshot: CameraSnapshot) => void>();

  const stopListening = [
    channel.on('cameraBound', (snapshot) => {
      unbinds.get(snapshot.type)?.();
      const { backing, follow } = workerCamera(channel, snapshot);
      followers.set(snapshot.type, follow);
      unbinds.set(snapshot.type, cameras.slot(snapshot.type).bind(backing));
    }),
    channel.on('cameraPose', (snapshot) => followers.get(snapshot.type)?.(snapshot)),
    channel.on('cameraUnbound', (type) => {
      unbinds.get(type)?.();
      unbinds.delete(type);
      followers.delete(type);
    }),
  ];
  // A terminated worker sends no `cameraUnbound`.
  return () => {
    stopListening.forEach((stop) => stop());
    unbinds.forEach((unbind) => unbind());
    unbinds.clear();
    followers.clear();
  };
}

/** A camera the worker holds, as the page binds it. Its pose is the last the worker reported. */
function workerCamera(channel: PageChannel<EditorCameraProtocol>, bound: CameraSnapshot) {
  const { type } = bound;
  let latest = bound;
  const observers = new Set<() => void>();
  const backing: EditorCameraBacking = {
    get: async (property) => {
      const value = await channel.request('cameraGet', [type, property]);
      return value === null ? null : sceneValueOf(value);
    },
    set: (property, value) => channel.request('cameraSet', [type, property, commandValue(value)]),
    call: async (method, args) => {
      const result = await channel.request('cameraCall', [type, method, args.map(commandValue)]);
      return result === null ? null : sceneValueOf(result);
    },
    pose: () => latest.pose,
    setPose: (pose) => channel.send('cameraSetPose', { type, scene: latest.scene, pose }),
    scene: () => latest.scene,
    observe(listener) {
      observers.add(listener);
      return () => void observers.delete(listener);
    },
  };
  const follow = (snapshot: CameraSnapshot) => {
    latest = snapshot;
    observers.forEach((observer) => observer());
  };
  return { backing, follow };
}

function crossingValue(value: SceneValue | null): CommandValue | null {
  return value === null ? null : commandValue(value);
}

/** An editor camera's method answers a value or nothing, never a node. */
function isSceneValue(value: CallResult): value is SceneValue {
  if (value === null) return false;
  return typeof value !== 'object' || 'text' in value;
}
