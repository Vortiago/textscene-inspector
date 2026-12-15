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

/** The worker's half: serves `cameras` to the page, and `onPoseSet` counts each pose the page set. */
export function relayEditorCameras(
  channel: PortChannel,
  cameras: EditorCameras,
  onPoseSet: () => void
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
  channel.on('cameraSetPose', ({ type, pose }: CameraSnapshot) => {
    bound.get(type)?.setPose(pose);
    onPoseSet();
  });

  return { ...cameras, slot: (type) => slots.get(type)! };
}

/** The page's half: binds page cameras to the worker's, and `onPoseSent` counts each pose sent. */
export function followWorkerCameras(
  channel: PortChannel,
  cameras: EditorCameras,
  onPoseSent: () => void
): void {
  const unbinds = new Map<EditorCameraType, () => void>();
  const followers = new Map<EditorCameraType, (snapshot: CameraSnapshot) => void>();

  channel.on('cameraBound', (snapshot: CameraSnapshot) => {
    unbinds.get(snapshot.type)?.();
    const { backing, follow } = workerCamera(channel, snapshot, onPoseSent);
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
function workerCamera(channel: PortChannel, bound: CameraSnapshot, onPoseSent: () => void) {
  const { type } = bound;
  let latest = bound;
  const observers = new Set<() => void>();
  const backing: EditorCameraBacking = {
    get: async (property) => {
      const value = await channel.request<CommandValue | null>('cameraGet', [type, property]);
      return value === null ? null : sceneValueOf(value);
    },
    set: (property, value) => channel.request<boolean>('cameraSet', [type, property, commandValue(value)]),
    call: async (method, args) => {
      const result = await channel.request<CommandValue | null>('cameraCall', [
        type,
        method,
        args.map(commandValue),
      ]);
      return result === null ? null : sceneValueOf(result);
    },
    pose: () => latest.pose,
    setPose: (pose) => {
      onPoseSent();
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
