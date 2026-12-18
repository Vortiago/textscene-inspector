import { isNodeHandle } from '@textscene/utils/treeNode';
import type { NodeHandle } from './nodeHandle.js';
import { VARIANT_TYPE as T, variantTypeName } from '../godot/variant/variantType.js';
import { valueOfSceneValue, type SceneValue } from './variant.js';
import type { ViewportCameras } from './viewportCameras.js';
import type { ScenePlayback } from './playback/scenePlayback.js';
import type { LibraryTexts } from './animationLibraries.js';
import type { LoadedResource } from './listed/listedProperties.js';

/** What `call` answers: a value, a node, an array of nodes, or null for a method that returns nothing. */
export type CallResult = SceneValue | NodeHandle | readonly NodeHandle[] | null;

/** What `call` takes: a value, or a node for a method whose binding takes an Object. */
export type CallArgument = SceneValue | NodeHandle;

/** What a ported method reads and moves of its node and its scene. */
export interface MethodTarget {
  /** The node's class, as `get_class` answers it. */
  readonly className: string;
  /** The node's live path, null for the root window. */
  readonly livePath: string | null;
  /** The scene's cameras, while the node is still of the text the call began in. */
  cameras(): ViewportCameras;
  /** The scene's playback, while the node is still of the text the call began in. */
  playback(): ScenePlayback;
  /** A stored property as `get` reads it, with no ported getter run. */
  readStored(property: string): Promise<SceneValue | null>;
  /** A stored property as `set` writes it, with no ported setter run. */
  writeStored(property: string, value: SceneValue): Promise<boolean>;
  /** The handle of the node the call runs on. */
  node(): NodeHandle;
  /** The handle of the node at a live path. */
  handleAt(livePath: string): NodeHandle;
  /** As the node's tree entry gives them: empty and null for the root window. */
  sceneFilePath(): string;
  ownerPath(): string | null;
  /** The flag an `[editable]` of any enclosing file sets on `node`, false for a node of another scene. */
  isEditableInstance(node: NodeHandle): boolean;
  /** The node's file texts, then the calls' writes, in `_set` order, and the class of a resource. */
  ownTexts(): Promise<LibraryTexts>;
  /** The same texts as the files spell them, by property name. */
  fileTexts(): Promise<Readonly<Record<string, string>>>;
  /** The resource a path names, loaded as `load` would. Null where none loads. */
  resource(path: string): Promise<LoadedResource | null>;
}

/** A method of Godot's class this release ports, with the count of arguments its binding takes. */
export interface PortedMethod {
  /** The property ClassDB names this method the setter or the getter of, if any. */
  readonly accessor?: { readonly role: 'setter' | 'getter'; readonly property: string };
  readonly minArguments: number;
  readonly maxArguments: number;
  /** `args` holds `minArguments` at least, as `runPortedMethod` checks first. */
  /** `name` is `Class::method` of the node's own class, for Godot's error text. */
  run(target: MethodTarget, args: readonly CallArgument[], name: string): CallResult | Promise<CallResult>;
}

/** `position` counts from 1, as Godot's error text does (variant.cpp:3502). */
function cannotConvert(name: string, position: number, from: string, to: string): Error {
  return new Error(`${name}: Cannot convert argument ${position} from ${from} to ${to}.`);
}

/** The value of a bound value argument: a node is an Object, which a value binding refuses. */
function valueArgument(value: CallArgument, name: string, position: number, to: string) {
  if (isNodeHandle(value)) throw cannotConvert(name, position, 'Object', to);
  return valueOfSceneValue(value);
}

/** A bound call casts between bool, int and float, and refuses any other type (measured in Godot 4.6.3). */
function numberArgument(
  value: CallArgument,
  name: string,
  position: number,
  to: 'bool' | 'int' | 'float'
): number | boolean {
  const cast = valueArgument(value, name, position, to);
  if (cast.type === T.BOOL || cast.type === T.INT || cast.type === T.FLOAT)
    return cast.value as number | boolean;
  throw cannotConvert(name, position, variantTypeName(cast.type) ?? 'Nil', to);
}

/** A ported method is called only on a node, so its live path is never the root window's. */
export function nodePath(target: MethodTarget): string {
  return target.livePath!;
}

/** Godot's error for a bound call with the wrong count, `name` as `Class::method` (`object.cpp:888`). */
export function argumentCountError(name: string, expected: number, given: number): Error {
  return new Error(`${name}: Method expected ${expected} argument(s), but called with ${given}.`);
}

// A bound String takes a StringName and a NodePath, and refuses any other type (measured in Godot 4.6.3).
export function stringArgument(value: CallArgument, name: string, position: number): string {
  const cast = valueArgument(value, name, position, 'String');
  if (cast.type === T.STRING || cast.type === T.STRING_NAME || cast.type === T.NODE_PATH) return cast.value;
  throw cannotConvert(name, position, variantTypeName(cast.type) ?? 'Nil', 'String');
}

/** variant.cpp:738-745 */
export function stringNameArgument(value: CallArgument, name: string, position: number): string {
  const cast = valueArgument(value, name, position, 'StringName');
  if (cast.type === T.STRING || cast.type === T.STRING_NAME) return cast.value;
  throw cannotConvert(name, position, variantTypeName(cast.type) ?? 'Nil', 'StringName');
}

/** A property takes values only, so a node argument is refused before the call. */
export function sceneValueArgument(arg: CallArgument, name: string, position: number): SceneValue {
  if (isNodeHandle(arg))
    throw new Error(`${name}: expected a value for argument ${position}, got the node at ${arg.path}`);
  return arg;
}

/** A bound `Ref<Resource>` takes a resource or null, and refuses a value of any other type. */
export function resourceArgument(arg: CallArgument, name: string, position: number): SceneValue {
  const { type } = valueArgument(arg, name, position, 'Object');
  if (type !== T.OBJECT && type !== T.NIL)
    throw cannotConvert(name, position, variantTypeName(type) ?? 'Nil', 'Object');
  return arg as SceneValue;
}

/** @perFrame */
export function valueArguments(args: readonly CallArgument[], name: string): SceneValue[] {
  const values: SceneValue[] = [];
  for (let index = 0; index < args.length; index++)
    values.push(sceneValueArgument(args[index]!, name, index + 1));
  return values;
}

// A bound Object takes a node or null, and refuses a value of any other type (measured in Godot 4.6.3).
export function nodeArgument(value: CallArgument, name: string, position: number): NodeHandle | null {
  if (isNodeHandle(value)) return value;
  const { type } = valueOfSceneValue(value);
  if (type === T.NIL) return null;
  throw cannotConvert(name, position, variantTypeName(type) ?? 'Nil', 'Object');
}

export function boolArgument(value: CallArgument, name: string, position: number): boolean {
  return Number(numberArgument(value, name, position, 'bool')) !== 0;
}

/** A float truncates, as Godot's cast to `int64_t` does. */
export function intArgument(value: CallArgument, name: string, position: number): number {
  return Math.trunc(Number(numberArgument(value, name, position, 'int')));
}

export function floatArgument(value: CallArgument, name: string, position: number): number {
  return Number(numberArgument(value, name, position, 'float'));
}
