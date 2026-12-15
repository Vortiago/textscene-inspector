/**
 * What a host did to an open scene since its text, as data a structured clone carries: a view on
 * another thread opens its own scene and applies these to draw what the host's scene holds.
 */

import * as logger from '@textscene/utils/logger';
import { isNodeHandle } from '@textscene/utils/treeNode';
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

/** The commands of the scene's current text, its text first. Written only by `openScene`'s scene. */
export class SceneCommandLog {
  private commands: SceneCommand[];
  private readonly listeners = new Set<SceneCommandListener>();

  constructor(source: string | null) {
    this.commands = [{ kind: 'source', source }];
  }

  /** A new text drops every write, as the scene does. */
  textChanged(source: string | null): void {
    this.commands = [];
    this.add({ kind: 'source', source });
  }

  set(path: string, property: string, value: SceneValue): void {
    this.add({ kind: 'set', path, property, value: commandValue(value) });
  }

  call(path: string, method: string, args: readonly CallArgument[]): void {
    this.add({ kind: 'call', path, method, args: args.map(commandArgument) });
  }

  /** Tells `listener` every command of the current text, the earlier ones at once. Returns the removal. */
  watch(listener: SceneCommandListener): () => void {
    for (const command of this.commands) listener(command);
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private add(command: SceneCommand): void {
    this.commands.push(command);
    for (const listener of this.listeners) listener(command);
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

/**
 * Does to `scene` what the host did to its own. Never rejects: the host's caller already heard the
 * outcome, and a refusal here only logs, since the two scenes then differ.
 */
export async function applySceneCommand(scene: Scene, command: SceneCommand): Promise<void> {
  try {
    if (command.kind === 'source') return scene.setSource(command.source);
    const node = scene.getNode(command.path);
    if (command.kind === 'set') await node.set(command.property, sceneValueOf(command.value));
    else await node.call(command.method, ...command.args.map((arg) => callArgumentOf(scene, arg)));
  } catch (error) {
    logger.warn(`[sceneCommands] the mirror refused a ${command.kind} the host made`, error);
  }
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

function callArgumentOf(scene: Scene, arg: CommandArgument): CallArgument {
  if (typeof arg === 'object' && 'node' in arg) return scene.getNode(arg.node);
  return sceneValueOf(arg);
}
