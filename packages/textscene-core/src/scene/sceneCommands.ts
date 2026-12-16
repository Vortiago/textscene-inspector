import * as logger from '@textscene/utils/logger';
import { isNodeHandle } from '@textscene/utils/treeNode';
import type { NodeHandle } from './nodeHandle.js';
import type { Scene } from './openScene.js';
import type { CallArgument } from './portedMethod.js';
import { variant, type SceneValue } from './variant.js';

/** A Variant crosses as its text: the clone drops the value `variantOf` keeps beside it. */
export type CommandValue = boolean | number | string | { variant: string };
export type CommandArgument = CommandValue | { node: string };

export type SceneCommand =
  | { kind: 'source'; source: string | null }
  | { kind: 'set'; path: string; property: string; value: CommandValue }
  | { kind: 'call'; path: string; method: string; args: CommandArgument[] };

export type SceneCommandListener = (command: SceneCommand) => void;

/** A command, or a call's place while it runs: null once the call settles without a change. */
interface LogEntry {
  command: SceneCommand | null;
  isSettled: boolean;
}

/** The commands of the scene's current text, its text first. Written only by `openScene`'s scene. */
export class SceneCommandLog {
  private entries: LogEntry[] = [];
  /** Entries before this index are settled and told: a running call holds back every later command. */
  private toldCount = 0;
  private readonly listeners = new Set<SceneCommandListener>();

  constructor(source: string | null) {
    this.add({ kind: 'source', source });
  }

  /** A new text drops every write, as the scene does. */
  textChanged(source: string | null): void {
    this.entries = [];
    this.toldCount = 0;
    this.add({ kind: 'source', source });
  }

  set(path: string, property: string, value: SceneValue): void {
    this.add({ kind: 'set', path, property, value: commandValue(value) });
  }

  /** Holds the call's place in the order. Returns its settling: a call that changed nothing is dropped. */
  callStarted(path: string, method: string, args: readonly CallArgument[]): (didChange: boolean) => void {
    const entry: LogEntry = {
      command: { kind: 'call', path, method, args: args.map(commandArgument) },
      isSettled: false,
    };
    this.entries.push(entry);
    return (didChange) => {
      entry.isSettled = true;
      if (!didChange) entry.command = null;
      this.tell();
    };
  }

  /** Tells `listener` every command of the current text, the earlier ones at once. Returns the removal. */
  watch(listener: SceneCommandListener): () => void {
    for (const { command } of this.entries.slice(0, this.toldCount)) if (command) listener(command);
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private add(command: SceneCommand): void {
    this.entries.push({ command, isSettled: true });
    this.tell();
  }

  /** Drops a call that settled without a change, so a polled read leaves no entry behind. */
  private tell(): void {
    while (this.entries[this.toldCount]?.isSettled) {
      const { command } = this.entries[this.toldCount]!;
      if (!command) {
        this.entries.splice(this.toldCount, 1);
        continue;
      }
      this.toldCount++;
      for (const listener of this.listeners) listener(command);
    }
  }
}

/** Written only by `keepSceneCommands`, once per scene `openScene` makes. */
// eslint-disable-next-line no-restricted-syntax -- openScene hands each log in, so no build from the key exists
const logs = new WeakMap<Scene, SceneCommandLog>();

export function keepSceneCommands(scene: Scene, log: SceneCommandLog): void {
  logs.set(scene, log);
}

/** As `SceneCommandLog.watch`, for a scene `openScene` made. */
export function watchSceneCommands(scene: Scene, listener: SceneCommandListener): () => void {
  const log = logs.get(scene);
  if (!log) throw new Error(`expected a scene openScene made, got one of ${scene.rootScenePath} without`);
  return log.watch(listener);
}

/** Never rejects: the host's caller heard the outcome. `stopped` ends a wait for a node, as new text does. */
export async function applySceneCommand(
  scene: Scene,
  command: SceneCommand,
  stopped: AbortSignal
): Promise<void> {
  try {
    if (command.kind === 'source') return scene.setSource(command.source);
    const node = await loadedNode(scene, command.path, stopped);
    if (command.kind === 'set') {
      await node.set(command.property, sceneValueOf(command.value));
      return;
    }
    const args = await Promise.all(command.args.map((arg) => callArgumentOf(scene, arg, stopped)));
    await node.call(command.method, ...args);
  } catch (error) {
    if (stopped.aborted) return;
    logger.warn(`[sceneCommands] the mirror refused a ${command.kind} the host made`, error);
  }
}

/** The host found the node in the same files, so the mirror's load of its instance seats it in time. */
function loadedNode(scene: Scene, path: string, stopped: AbortSignal): Promise<NodeHandle> {
  return new Promise((resolve, reject) => {
    const unobserve = scene.observe(null, find);
    const abandon = () => {
      unobserve();
      reject(stopped.reason);
    };
    stopped.addEventListener('abort', abandon, { once: true });
    if (stopped.aborted) abandon();
    else find();
    function find(): void {
      const node = scene.getNodeOrNull(path);
      if (!node) return;
      unobserve();
      stopped.removeEventListener('abort', abandon);
      resolve(node);
    }
  });
}

export function commandValue(value: SceneValue): CommandValue {
  return typeof value === 'object' ? { variant: value.text } : value;
}

function commandArgument(arg: CallArgument): CommandArgument {
  return isNodeHandle(arg) ? { node: arg.path } : commandValue(arg);
}

export function sceneValueOf(value: CommandValue): SceneValue {
  return typeof value === 'object' ? variant(value.variant) : value;
}

function callArgumentOf(
  scene: Scene,
  arg: CommandArgument,
  stopped: AbortSignal
): CallArgument | Promise<NodeHandle> {
  if (typeof arg === 'object' && 'node' in arg) return loadedNode(scene, arg.node, stopped);
  return sceneValueOf(arg);
}
