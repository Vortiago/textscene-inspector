import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import { animationLibrariesOf, animationNamesOf } from '../animationLibraries.js';
import { sceneValueOf, valueOfSceneValue, type SceneValue } from '../variant.js';
import { decodeSpriteFrames } from '../../resources/textures/spriteframes/decode.js';
import {
  boolArgument,
  floatArgument,
  stringArgument,
  type CallArgument,
  type MethodTarget,
  type PortedMethod,
} from '../portedMethod.js';

/** A ported method is called only on a node, so its live path is never the root window's. */
function playerPath(target: MethodTarget): string {
  return target.livePath!;
}

/** A String passes as text, and a StringName as a Variant. */
function nameOf(value: SceneValue | null): string {
  if (typeof value === 'string') return value;
  const read = typeof value === 'object' && value !== null ? valueOfSceneValue(value) : null;
  return read?.type === T.STRING_NAME || read?.type === T.STRING ? read.value : '';
}

/** The names `animation_set` keys. */
async function heldAnimations(target: MethodTarget): Promise<string[]> {
  const texts = await target.ownTexts();
  return animationNamesOf(await animationLibrariesOf(texts), texts.texts, target.resource);
}

/** A running scene plays `autoplay` on ready where a library holds it (`animation_player.cpp:150-153`). */
async function startedAnimation(target: MethodTarget): Promise<string> {
  const autoplay = nameOf(await target.readStored('autoplay'));
  return autoplay !== '' && (await heldAnimations(target)).includes(autoplay) ? autoplay : '';
}

/** `playback.assigned`: the last `play`, else the autoplay of the ready. */
async function assignedAnimation(target: MethodTarget): Promise<string> {
  return target.playback().of(playerPath(target))?.animation ?? (await startedAnimation(target));
}

async function isPlayerPlaying(target: MethodTarget): Promise<boolean> {
  const state = target.playback().of(playerPath(target));
  return state ? state.isPlaying : (await startedAnimation(target)) !== '';
}

function refuseFromEnd(fromEnd: CallArgument, methodName: string): void {
  if (boolArgument(fromEnd, methodName))
    throw new Error(
      `${methodName}: expected from_end false, got true: a play from the end is not in this release`
    );
}

// animation_player.cpp:422-593. A blend and a play from the end are not ported.
const play: PortedMethod = {
  minArguments: 0,
  maxArguments: 4,
  run: async (target, [name = '', blend = -1, speed = 1, fromEnd = false], methodName) => {
    if (floatArgument(blend, methodName) > 0)
      throw new Error(
        `${methodName}: expected no custom_blend, got ${String(blend)}: a blend is not in this release`
      );
    refuseFromEnd(fromEnd, methodName);
    const asked = stringArgument(name, methodName);
    const animation = asked === '' ? await assignedAnimation(target) : asked;
    if (!(await heldAnimations(target)).includes(animation))
      throw new Error(`${methodName}: Animation not found: ${animation}.`);
    target.playback().play(playerPath(target), animation, floatArgument(speed, methodName));
    return null;
  },
};

export const ANIMATION_PLAYER_PLAYBACK_METHODS: Readonly<Record<string, PortedMethod>> = {
  play,
  pause: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      target.playback().pause(playerPath(target), await assignedAnimation(target));
      return null;
    },
  },
  // animation_player.cpp:790-808
  stop: {
    minArguments: 0,
    maxArguments: 1,
    run: async (target, [keepState = false], methodName) => {
      const isPoseKept = boolArgument(keepState, methodName);
      target.playback().stop(playerPath(target), await assignedAnimation(target), isPoseKept);
      return null;
    },
  },
  is_playing: { minArguments: 0, maxArguments: 0, run: isPlayerPlaying },
  // animation_player.cpp:617-619
  get_current_animation: {
    accessor: { role: 'getter', property: 'current_animation' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      const name = (await isPlayerPlaying(target)) ? await assignedAnimation(target) : '';
      return sceneValueOf({ type: T.STRING_NAME, value: name });
    },
  },
  get_assigned_animation: {
    accessor: { role: 'getter', property: 'assigned_animation' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => sceneValueOf({ type: T.STRING_NAME, value: await assignedAnimation(target) }),
  },
};

/** The frame count of each animation the node's SpriteFrames holds, by name. */
async function spriteFrameCounts(target: MethodTarget): Promise<ReadonlyMap<string, number>> {
  const frames = await target.readStored('sprite_frames');
  const read = typeof frames === 'object' && frames !== null ? valueOfSceneValue(frames) : null;
  const path = read?.type === T.OBJECT ? read.resource?.path : undefined;
  const resource = path ? await target.resource(path) : null;
  const animations = resource ? decodeSpriteFrames(resource.properties)?.animations : undefined;
  return new Map([...(animations?.values() ?? [])].map(({ name, frames }) => [name, frames.length]));
}

/** A running scene plays `autoplay` on ready where the frames hold it (`animated_sprite_2d.cpp:186-190`). */
async function startedSpriteAnimation(target: MethodTarget): Promise<string> {
  const autoplay = nameOf(await target.readStored('autoplay'));
  return ((await spriteFrameCounts(target)).get(autoplay) ?? 0) > 0 ? autoplay : '';
}

/** The `animation` the last `play` set, else the autoplay of the ready, else the stored one. */
async function spriteAnimation(target: MethodTarget): Promise<string> {
  const state = target.playback().of(playerPath(target));
  if (state) return state.animation;
  return (await startedSpriteAnimation(target)) || nameOf(await target.readStored('animation'));
}

// animated_sprite_2d.cpp:477-540. A play from the end is not ported.
export const ANIMATED_SPRITE_PLAYBACK_METHODS: Readonly<Record<string, PortedMethod>> = {
  play: {
    minArguments: 0,
    maxArguments: 3,
    run: async (target, [name = '', speed = 1, fromEnd = false], methodName) => {
      refuseFromEnd(fromEnd, methodName);
      const asked = stringArgument(name, methodName);
      const animation = asked === '' ? await spriteAnimation(target) : asked;
      const frameCount = (await spriteFrameCounts(target)).get(animation);
      if (frameCount === undefined)
        throw new Error(`${methodName}: There is no animation with name '${animation}'.`);
      if (frameCount === 0) return null;
      await target.writeStored('animation', sceneValueOf({ type: T.STRING_NAME, value: animation }));
      target.playback().play(playerPath(target), animation, floatArgument(speed, methodName));
      return null;
    },
  },
  pause: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      target.playback().pause(playerPath(target), await spriteAnimation(target));
      return null;
    },
  },
  stop: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      target.playback().stop(playerPath(target), await spriteAnimation(target), false);
      return null;
    },
  },
  is_playing: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) =>
      target.playback().of(playerPath(target))?.isPlaying ?? (await startedSpriteAnimation(target)) !== '',
  },
};

/** `play(autoplay)` on ready, unless a call moved the player first: the animation it started, else ''. */
async function readyPlayer(target: MethodTarget, started: (target: MethodTarget) => Promise<string>) {
  const path = playerPath(target);
  if (target.playback().of(path)) return '';
  const animation = await started(target);
  if (animation === '' || target.playback().of(path)) return '';
  target.playback().play(path, animation, 1);
  return animation;
}

// animation_player.cpp:148-153, animated_sprite_2d.cpp:186-190
export const READY_PLAYBACK: Readonly<Record<string, (target: MethodTarget) => Promise<void>>> = {
  AnimationPlayer: async (target) => {
    await readyPlayer(target, startedAnimation);
  },
  AnimatedSprite2D: async (target) => {
    const animation = await readyPlayer(target, startedSpriteAnimation);
    if (animation)
      await target.writeStored('animation', sceneValueOf({ type: T.STRING_NAME, value: animation }));
  },
};
