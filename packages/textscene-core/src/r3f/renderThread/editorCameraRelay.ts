import { commandValue, sceneValueOf, type CommandValue } from '../../scene/sceneCommands.js';
import type { SceneValue } from '../../scene/variant.js';
import type { CallResult } from '../../scene/portedMethod.js';
import type {
  EditorCameraBacking,
  EditorCameras,
  EditorCameraSlot,
  EditorCameraType,
} from '../editorView/editorCamera/editorCameras.js';
import type { PortChannel } from './portChannel.js';

/** A bound camera's pose, and the scene it belongs to, as the page's camera keeps them. */
interface CameraSnapshot {
  type: EditorCameraType;
  scene: string;
  pose: unknown;
}

const CAMERA_TYPES: readonly EditorCameraType[] = ['Camera3D', 'Camera2D'];

/** The worker's half: serves `cameras` to the page, and `onServed` counts each pose and request it served. */
export function relayEditorCameras(
  channel: PortChannel,
  cameras: EditorCameras,
  onServed: () => void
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

  const nodeOf = (type: EditorCameraType) => cameras.slot(type).node;
  async function counted<T>(serve: () => Promise<T>): Promise<T> {
    try {
      return await serve();
    } finally {
      onServed();
    }
  }
  channel.serve('cameraGet', (type: EditorCameraType, property: string) =>
    counted(async () => crossingValue(await nodeOf(type).get(property)))
  );
  channel.serve('cameraSet', (type: EditorCameraType, property: string, value: CommandValue) =>
    counted(() => nodeOf(type).set(property, sceneValueOf(value)))
  );
  channel.serve('cameraCall', (type: EditorCameraType, method: string, args: CommandValue[]) =>
    counted(async () => {
      const result = await nodeOf(type).call(method, ...args.map(sceneValueOf));
      return isSceneValue(result) ? commandValue(result) : null;
    })
  );
  channel.on('cameraSetPose', ({ type, pose }: CameraSnapshot) => {
    bound.get(type)?.setPose(pose);
    onServed();
  });

  return { ...cameras, slot: (type) => slots.get(type)! };
}

/**
 * The page's half: binds page cameras to the worker's.
 * @param onSent counts each pose and request as it leaves, so a settle waits for what its answer starts
 */
export function followWorkerCameras(channel: PortChannel, cameras: EditorCameras, onSent: () => void): void {
  const unbinds = new Map<EditorCameraType, () => void>();
  const followers = new Map<EditorCameraType, (snapshot: CameraSnapshot) => void>();

  channel.on('cameraBound', (snapshot: CameraSnapshot) => {
    unbinds.get(snapshot.type)?.();
    const { backing, follow } = workerCamera(channel, snapshot, onSent);
    followers.set(snapshot.type, follow);
    unbinds.set(snapshot.type, cameras.slot(snapshot.type).bind(backing));
  });
  channel.on('cameraPose', (snapshot: CameraSnapshot) => followers.get(snapshot.type)?.(snapshot));
  channel.on('cameraUnbound', (type: EditorCameraType) => {
    unbinds.get(type)?.();
    unbinds.delete(type);
    followers.delete(type);
  });
}

/** A camera the worker holds, as the page binds it. Its pose is the last the worker reported. */
function workerCamera(channel: PortChannel, bound: CameraSnapshot, onSent: () => void) {
  const { type } = bound;
  const request = <T>(method: string, args: unknown[]) => {
    onSent();
    return channel.request<T>(method, args);
  };
  let latest = bound;
  const observers = new Set<() => void>();
  const backing: EditorCameraBacking = {
    get: async (property) => {
      const value = await request<CommandValue | null>('cameraGet', [type, property]);
      return value === null ? null : sceneValueOf(value);
    },
    set: (property, value) => request<boolean>('cameraSet', [type, property, commandValue(value)]),
    call: async (method, args) => {
      const result = await request<CommandValue | null>('cameraCall', [type, method, args.map(commandValue)]);
      return result === null ? null : sceneValueOf(result);
    },
    pose: () => latest.pose,
    setPose: (pose) => {
      onSent();
      channel.send('cameraSetPose', { type, scene: latest.scene, pose });
    },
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
