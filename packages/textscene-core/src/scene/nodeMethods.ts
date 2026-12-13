import { perObject } from '@textscene/utils/perObject';
import { classInTree, descendsFromClass, findInClassChain } from '../godot/classdb/classBaseTypes.js';
import { NIL_VALUE, type VariantValue } from '../godot/variant/variantValue.js';
import type { NodeHandle } from './nodeHandle.js';
import { VARIANT_TYPE as T } from '../godot/variant/variantType.js';
import { sceneValueOf, valueOfSceneValue } from './variant.js';
import { absolutePathOf } from './nodePathWalk.js';
import { ROOT_WINDOW_PATH } from '../godot/scene/window.js';
import { INSTANCE_SHADER_PREFIX } from '../godot/scene/instanceShaderParameters.js';
import { animationLibrariesOf } from './animationLibraries.js';
import { boneCountOf } from './listed/skeletonBones.js';
import { tileMapLayerCount, tileMapUsedCells } from './listed/tileMapLayers.js';
import { tileMapLayerCells, usedCellsValue } from './tileCells.js';
import { wildcardMatch } from '../godot/string/wildcard.js';
import {
  argumentCountError,
  boolArgument,
  intArgument,
  nodeArgument,
  nodePath,
  stringArgument,
  stringNameArgument,
  sceneValueArgument,
  type CallArgument,
  type CallResult,
  type MethodTarget,
  type PortedMethod,
} from './portedMethod.js';
import {
  ANIMATION_PLAYER_PLAYBACK_METHODS,
  readyAnimationPlayer,
} from './playback/animationPlayerMethods.js';
import { ANIMATED_SPRITE_PLAYBACK_METHODS, readyAnimatedSprite } from './playback/animatedSpriteMethods.js';

// animation_player.cpp:148-153, animated_sprite_2d.cpp:186-190
const READY_PLAYBACK: Readonly<Record<string, (target: MethodTarget) => Promise<void>>> = {
  AnimationPlayer: readyAnimationPlayer,
  AnimatedSprite2D: readyAnimatedSprite,
};

function cameraHandle(target: MethodTarget, livePath: string | null): NodeHandle | null {
  return livePath === null ? null : target.handleAt(livePath);
}

const CAMERA_3D_METHODS: Readonly<Record<string, PortedMethod>> = {
  make_current: {
    minArguments: 0,
    maxArguments: 0,
    run: (target) => (target.cameras().makeCurrent3D(nodePath(target)), null),
  },
  clear_current: {
    minArguments: 0,
    maxArguments: 1,
    run: (target, [enableNext = true], name) => {
      target.cameras().clearCurrent3D(nodePath(target), boolArgument(enableNext, name, 1));
      return null;
    },
  },
  // camera_3d.cpp:377-383
  set_current: {
    accessor: { role: 'setter', property: 'current' },
    minArguments: 1,
    maxArguments: 1,
    run: (target, [enabled], name) => {
      if (boolArgument(enabled!, name, 1)) target.cameras().makeCurrent3D(nodePath(target));
      else target.cameras().clearCurrent3D(nodePath(target), true);
      return null;
    },
  },
  is_current: {
    accessor: { role: 'getter', property: 'current' },
    minArguments: 0,
    maxArguments: 0,
    run: (target) => target.cameras().isCurrent3D(nodePath(target)),
  },
};

const CAMERA_2D_METHODS: Readonly<Record<string, PortedMethod>> = {
  make_current: {
    minArguments: 0,
    maxArguments: 0,
    run: (target) => (target.cameras().makeCurrent2D(nodePath(target)), null),
  },
  is_current: {
    minArguments: 0,
    maxArguments: 0,
    run: (target) => target.cameras().isCurrent2D(nodePath(target)),
  },
  // camera_2d.cpp:522-536: an unchanged value returns before the hand-over.
  set_enabled: {
    accessor: { role: 'setter', property: 'enabled' },
    minArguments: 1,
    maxArguments: 1,
    run: async (target, [value], name) => {
      const isEnabled = boolArgument(value!, name, 1);
      if ((await target.readStored('enabled')) === isEnabled) return null;
      target.cameras().keep();
      await target.writeStored('enabled', isEnabled);
      target.cameras().enabledChanged2D(nodePath(target), isEnabled);
      return null;
    },
  },
};

const VIEWPORT_METHODS: Readonly<Record<string, PortedMethod>> = {
  get_camera_3d: {
    minArguments: 0,
    maxArguments: 0,
    run: (target) => cameraHandle(target, target.cameras().camera3D(target.livePath)),
  },
  get_camera_2d: {
    minArguments: 0,
    maxArguments: 0,
    run: (target) => cameraHandle(target, target.cameras().camera2D(target.livePath)),
  },
};

interface ChildQuery {
  readonly pattern: string;
  readonly type: string;
  readonly isRecursive: boolean;
  readonly isOwnedOnly: boolean;
}

// No node runs a script here, so Godot's match on a script class finds nothing more.
async function matchesQuery(child: NodeHandle, { pattern, type }: ChildQuery): Promise<boolean> {
  if (pattern !== '' && !wildcardMatch(child.name, pattern)) return false;
  return type === '' || (await child.call('is_class', type)) === true;
}

/** node.cpp:2006-2040: an unowned child is skipped with all below it when only owned nodes count. */
async function findChildren(node: NodeHandle, query: ChildQuery): Promise<NodeHandle[]> {
  const found = await Promise.all(node.getChildren().map((child) => findFromChild(child, query)));
  return found.flat();
}

async function findFromChild(child: NodeHandle, query: ChildQuery): Promise<NodeHandle[]> {
  if (query.isOwnedOnly && (await child.call('get_owner')) === null) return [];
  const [isMatch, below] = await Promise.all([
    matchesQuery(child, query),
    query.isRecursive ? findChildren(child, query) : [],
  ]);
  return isMatch ? [child, ...below] : below;
}

const NODE_METHODS: Readonly<Record<string, PortedMethod>> = {
  find_children: {
    minArguments: 1,
    maxArguments: 4,
    run: (target, [pattern, type = '', recursive = true, owned = true], name) => {
      const query = {
        pattern: stringArgument(pattern!, name, 1),
        type: stringArgument(type, name, 2),
        isRecursive: boolArgument(recursive, name, 3),
        isOwnedOnly: boolArgument(owned, name, 4),
      };
      // Godot prints an error and answers an empty array (node.cpp:2009).
      if (query.pattern === '' && query.type === '') return [];
      return findChildren(target.node(), query);
    },
  },
  get_owner: {
    minArguments: 0,
    maxArguments: 0,
    run: (target) => {
      const ownerPath = target.ownerPath();
      return ownerPath === null ? null : target.handleAt(ownerPath);
    },
  },
  get_scene_file_path: {
    accessor: { role: 'getter', property: 'scene_file_path' },
    minArguments: 0,
    maxArguments: 0,
    run: (target) => target.sceneFilePath(),
  },
  // node.cpp:2696: null, or a node that is not below the caller, answers false.
  is_editable_instance: {
    minArguments: 1,
    maxArguments: 1,
    run: (target, [node], name) => {
      const instance = nodeArgument(node!, name, 1);
      if (!instance) return false;
      const callerPath = target.livePath === null ? ROOT_WINDOW_PATH : absolutePathOf(target.livePath);
      const isBelow = instance.path.startsWith(`${callerPath}/`);
      return isBelow && target.isEditableInstance(instance);
    },
  },
};

const ANIMATION_MIXER_METHODS: Readonly<Record<string, PortedMethod>> = {
  get_animation_library_list: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      const libraries = await animationLibrariesOf(await target.ownTexts());
      const elements = libraries.map(({ name }) => ({ type: T.STRING_NAME, value: name }) as const);
      return sceneValueOf({ type: T.ARRAY, elements, elementType: { builtin: T.STRING_NAME } });
    },
  },
  // animation_mixer.cpp:266-273: a name it does not hold answers a null Ref.
  get_animation_library: {
    minArguments: 1,
    maxArguments: 1,
    run: async (target, [name], methodName) => {
      const asked = stringArgument(name!, methodName, 1);
      const libraries = await animationLibrariesOf(await target.ownTexts());
      const held = libraries.find((entry) => entry.name === asked);
      return held ? sceneValueOf(held.library) : null;
    },
  },
};

// audio_stream_player_internal.cpp:93-96: a running scene plays an autoplay stream as it enters the tree.
const AUDIO_STREAM_PLAYER_METHODS: Readonly<Record<string, PortedMethod>> = {
  is_playing: {
    accessor: { role: 'getter', property: 'playing' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      if ((await target.readStored('autoplay')) !== true) return false;
      const stream = await target.readStored('stream');
      const path = typeof stream === 'object' && stream !== null ? valueOfSceneValue(stream) : null;
      if (path?.type !== T.OBJECT || !path.resource) return false;
      return (
        (await target.ownTexts().then(({ resourceClass }) => resourceClass(path.resource!.path))) !== null
      );
    },
  },
};

const SKELETON_3D_METHODS: Readonly<Record<string, PortedMethod>> = {
  get_bone_count: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => boneCountOf(await target.fileTexts()),
  },
};

const TILE_MAP_METHODS: Readonly<Record<string, PortedMethod>> = {
  get_layers_count: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => tileMapLayerCount(await target.fileTexts()),
  },
  get_used_cells: {
    minArguments: 1,
    maxArguments: 1,
    run: async (target, [layer], name) =>
      sceneValueOf(usedCellsValue(tileMapUsedCells(await target.fileTexts(), intArgument(layer!, name, 1)))),
  },
};

const TILE_MAP_LAYER_METHODS: Readonly<Record<string, PortedMethod>> = {
  get_used_cells: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => sceneValueOf(usedCellsValue(tileMapLayerCells(await target.fileTexts()))),
  },
};

const OBJECT_METHODS: Readonly<Record<string, PortedMethod>> = {
  get_class: { minArguments: 0, maxArguments: 0, run: (target) => classInTree(target.className) },
  // object.cpp:2220. The class table stops below `Object`, which every class inherits.
  is_class: {
    minArguments: 1,
    maxArguments: 1,
    run: (target, [className], name) => {
      const asked = stringArgument(className!, name, 1);
      return asked === 'Object' || descendsFromClass(classInTree(target.className), asked);
    },
  },
};

/** Names that have no 3D property spelling (visual_instance_3d.cpp:304-306,396-414). */
const literalParameters = perObject((_node: NodeHandle) => new Map<string, VariantValue>());

function literalOnly(target: MethodTarget, key: string): boolean {
  return key.includes(INSTANCE_SHADER_PREFIX) && descendsFromClass(target.className, 'GeometryInstance3D');
}

const INSTANCE_SHADER_METHODS: Readonly<Record<string, PortedMethod>> = {
  get_instance_shader_parameter: {
    minArguments: 1,
    maxArguments: 1,
    run: (target, [arg], name) => {
      const key = stringNameArgument(arg!, name, 1);
      if (literalOnly(target, key))
        return sceneValueOf(literalParameters(target.node()).get(key) ?? NIL_VALUE);
      return target.readStored(INSTANCE_SHADER_PREFIX + key);
    },
  },
  set_instance_shader_parameter: {
    minArguments: 2,
    maxArguments: 2,
    run: async (target, args, name) => {
      const key = stringNameArgument(args[0]!, name, 1);
      const value = sceneValueArgument(args[1]!, name, 2);
      if (literalOnly(target, key)) {
        const held = literalParameters(target.node());
        const variant = valueOfSceneValue(value);
        if (variant.type === T.NIL) held.delete(key);
        else held.set(key, variant);
      } else await target.writeStored(INSTANCE_SHADER_PREFIX + key, value);
      return null;
    },
  },
};

const PORTED_METHODS: Readonly<Record<string, Readonly<Record<string, PortedMethod>>>> = {
  Node: NODE_METHODS,
  GeometryInstance3D: INSTANCE_SHADER_METHODS,
  CanvasItem: INSTANCE_SHADER_METHODS,
  Camera3D: CAMERA_3D_METHODS,
  Camera2D: CAMERA_2D_METHODS,
  Viewport: VIEWPORT_METHODS,
  AnimationMixer: ANIMATION_MIXER_METHODS,
  AnimationPlayer: ANIMATION_PLAYER_PLAYBACK_METHODS,
  AnimatedSprite2D: ANIMATED_SPRITE_PLAYBACK_METHODS,
  AudioStreamPlayer: AUDIO_STREAM_PLAYER_METHODS,
  AudioStreamPlayer2D: AUDIO_STREAM_PLAYER_METHODS,
  AudioStreamPlayer3D: AUDIO_STREAM_PLAYER_METHODS,
  Skeleton3D: SKELETON_3D_METHODS,
  TileMap: TILE_MAP_METHODS,
  TileMapLayer: TILE_MAP_LAYER_METHODS,
};

interface NamedMethod {
  readonly name: string;
  readonly method: PortedMethod;
}

/** A visitor per property and role, shared by every class walk. */
class AccessorsByClass {
  readonly methods = new Map<string, NamedMethod>();
  readonly find = (type: string) => this.methods.get(type);
}

/** Index only the declared accessors. A host's property names never become keys. */
function indexAccessors() {
  const roles = {
    getter: new Map<string, AccessorsByClass>(),
    setter: new Map<string, AccessorsByClass>(),
  };
  for (const [type, methods] of Object.entries(PORTED_METHODS)) {
    for (const [name, method] of Object.entries(methods)) {
      if (!method.accessor) continue;
      const { role, property } = method.accessor;
      const index = roles[role];
      let classes = index.get(property);
      if (!classes) index.set(property, (classes = new AccessorsByClass()));
      if (!classes.methods.has(type)) classes.methods.set(type, { name, method });
    }
  }
  return roles;
}

const ACCESSORS = indexAccessors();

/**
 * The nearest class's port of the setter or the getter of `property`, with the method's name.
 * @perFrame
 */
export function findPortedAccessor(
  className: string,
  role: 'setter' | 'getter',
  property: string
): NamedMethod | undefined {
  const classes = ACCESSORS[role].get(property);
  return classes && findInClassChain(classInTree(className), classes.find);
}

/** Every method a call reaches without the property table, for the error that names them. */
export const PORTED_METHOD_NAMES: readonly string[] = [
  ...new Set([
    ...Object.keys(OBJECT_METHODS),
    ...Object.values(PORTED_METHODS).flatMap((methods) => Object.keys(methods)),
  ]),
];

/** The nearest class's port of `method`, as a call resolves a method up the class chain. */
export function findPortedMethod(className: string, method: string): PortedMethod | undefined {
  const own = findInClassChain(classInTree(className), (type) =>
    PORTED_METHODS[type] && Object.hasOwn(PORTED_METHODS[type], method)
      ? PORTED_METHODS[type][method]
      : undefined
  );
  return own ?? (Object.hasOwn(OBJECT_METHODS, method) ? OBJECT_METHODS[method] : undefined);
}

/** What the ready of a running scene does to a node of `className`, or undefined for nothing. */
export function findReadyPlayback(className: string): ((target: MethodTarget) => Promise<void>) | undefined {
  return findInClassChain(classInTree(className), (type) => READY_PLAYBACK[type]);
}

/** Runs a ported method after Godot's count check of a bound call, `name` as `Class::method`. */
export function runPortedMethod(
  method: PortedMethod,
  name: string,
  target: MethodTarget,
  args: readonly CallArgument[]
): CallResult | Promise<CallResult> {
  if (args.length > method.maxArguments) throw argumentCountError(name, method.maxArguments, args.length);
  if (args.length < method.minArguments) throw argumentCountError(name, method.minArguments, args.length);
  return method.run(target, args, name);
}
