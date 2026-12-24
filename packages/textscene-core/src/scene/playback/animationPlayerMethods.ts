import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';
import { strToVar } from '../../godot/variant/strToVar.js';
import { isEqualApprox } from '../../godot/math/math.js';
import { animationLibrariesOf, animationSetOf } from '../animationLibraries.js';
import { sceneValueOf } from '../variant.js';
import {
  boolArgument,
  floatArgument,
  nodePath,
  stringArgument,
  type MethodTarget,
  type PortedMethod,
} from '../portedMethod.js';
import * as logger from '@textscene/utils/logger';
import { perObject } from '@textscene/utils/perObject';
import type { PlaybackState, ScenePlayback } from './scenePlayback.js';
import { ANIM_MIN_LENGTH, AnimationLoopMode } from '../../godot/scene/animation.js';
import type { ClipTiming } from './playhead.js';
import { processPlayback } from './processPlayback.js';
import { isAfter, isAtOrAfter, isAtOrBefore, nameOf, nameOfVariant, numberOf } from './playbackTarget.js';

/** `animation_set`: each animation the libraries hold, by name. */
async function animationSet(target: MethodTarget): Promise<Map<string, VariantValue>> {
  const texts = await target.ownTexts();
  return animationSetOf(await animationLibrariesOf(texts), texts.texts, target.resource);
}

/** An Animation's `length` and `loop_mode`, 1 and none where it stores neither (animation.h). */
async function timingOf(target: MethodTarget, animation: VariantValue | undefined): Promise<ClipTiming> {
  const path = animation?.type === T.OBJECT ? animation.resource?.path : undefined;
  const texts = path ? (await target.resource(path))?.properties : undefined;
  return {
    length: Math.max(storedNumber(texts?.length, 1), ANIM_MIN_LENGTH),
    loopMode: storedNumber(texts?.loop_mode, AnimationLoopMode.NONE),
  };
}

function storedNumber(text: string | undefined, fallback: number): number {
  const value = text === undefined ? null : strToVar(text);
  return value?.type === T.FLOAT || value?.type === T.INT ? value.value : fallback;
}

/** A running scene plays `autoplay` on ready where a library holds it (`animation_player.cpp:150-153`). */
async function startedAnimation(target: MethodTarget): Promise<string> {
  const autoplay = nameOf(await target.readStored('autoplay'));
  return autoplay !== '' && (await animationSet(target)).has(autoplay) ? autoplay : '';
}

/** The playback the calls left, else the one the ready of a running scene starts. */
async function stateOf(target: MethodTarget): Promise<PlaybackState> {
  const state = target.playback().of(nodePath(target));
  if (state) return state;
  const animation = await startedAnimation(target);
  const isPlaying = animation !== '';
  return { animation, isPlaying, playhead: 0, keptPose: null, seeks: 0, speed: 1, hasCurrent: isPlaying };
}

/** `playback.current.pos`. */
function positionOf(target: MethodTarget): number {
  return target.playback().position(nodePath(target)) ?? 0;
}

/** `blend_times` as `_set` applies each text (animation_player.cpp:43-55, :830-842). */
async function blendTimes(target: MethodTarget): Promise<Map<string, number>> {
  const held = await animationSet(target);
  const times = new Map<string, number>();
  for (const [property, value] of (await target.ownTexts()).texts) {
    if (property !== 'blend_times' || value.type !== T.ARRAY || value.elements.length % 3 !== 0) continue;
    for (let at = 0; at < value.elements.length; at += 3) {
      const [from, to, time] = value.elements.slice(at, at + 3) as [VariantValue, VariantValue, VariantValue];
      const seconds = time.type === T.FLOAT || time.type === T.INT ? time.value : 0;
      if (!held.has(nameOfVariant(from)) || !held.has(nameOfVariant(to)) || seconds < 0) continue;
      const key = `${nameOfVariant(from)}\n${nameOfVariant(to)}`;
      if (isEqualApprox(seconds, 0)) times.delete(key);
      else times.set(key, seconds);
    }
  }
  return times;
}

/** The blend time `play_section` finds for a switch from `from` to `to` (animation_player.cpp:466-492). */
async function blendTimeOf(target: MethodTarget, from: string, to: string, custom: number): Promise<number> {
  if (isAtOrAfter(custom, 0)) return custom;
  const time = (await blendTimes(target)).get(`${from}\n${to}`);
  if (time !== undefined) return time;
  return numberOf(await target.readStored('playback_default_blend_time'), 0);
}

/** The pairs each scene's players have warned of, written only by warnOfUnportedBlend. */
const warnedBlendsOf = perObject((_playback: ScenePlayback) => new Set<string>());

function warnOfUnportedBlend(
  target: MethodTarget,
  from: string,
  to: string,
  blendTime: number,
  methodName: string
) {
  const warned = warnedBlendsOf(target.playback());
  const pair = JSON.stringify([nodePath(target), from, to]);
  if (warned.has(pair)) return;
  warned.add(pair);
  logger.warn(
    `[Animation] ${methodName}: a blend of ${blendTime} s from "${from}" to "${to}" switches at once, ` +
      'since blending is not in this release (#1225).'
  );
}

// animation_player.cpp:410-560. A blend is not ported, so the play switches at once.
interface PlayCall {
  readonly name: string;
  readonly customBlend: number;
  readonly speed: number;
  readonly fromEnd: boolean;
}

async function play(
  target: MethodTarget,
  { name, customBlend, speed, fromEnd }: PlayCall,
  methodName: string
) {
  const before = await stateOf(target);
  const animation = name === '' ? before.animation : name;
  const animations = await animationSet(target);
  if (!animations.has(animation)) throw new Error(`${methodName}: Animation not found: ${animation}.`);
  if (before.hasCurrent) {
    const blendTime = await blendTimeOf(target, before.animation, animation, customBlend);
    if (isAfter(blendTime, 0))
      warnOfUnportedBlend(target, before.animation, animation, blendTime, methodName);
  }
  const { length: end } = await timingOf(target, animations.get(animation));
  const playing = { animation, isPlaying: true, keptPose: null, speed, hasCurrent: true };
  const path = nodePath(target);
  // A view on a return pass runs back, so a play that straightens the turn sets the playhead.
  const wasTurned = target.playback().isTurned(path);
  target.playback().straighten(path);
  if (before.animation !== animation) {
    target.playback().seek(path, { ...playing, playhead: fromEnd ? end : 0 });
    return;
  }
  const position = positionOf(target);
  if (fromEnd && isAtOrBefore(position, 0)) target.playback().seek(path, { ...playing, playhead: end });
  else if (!fromEnd && isAtOrAfter(position, end)) target.playback().seek(path, { ...playing, playhead: 0 });
  else if (before.isPlaying && !wasTurned) target.playback().update(path, { ...before, ...playing });
  else target.playback().seek(path, { ...playing, playhead: position });
}

/** Godot's `cd.speed_scale`: the custom speed, which each ping-pong end the view drew turned (:191-198). */
function playingSpeed(target: MethodTarget, speed: number): number {
  return target.playback().isTurned(nodePath(target)) ? -speed : speed;
}

/** `get_current_animation_position` and its length fail with no current animation (:717-725). */
async function currentState(target: MethodTarget, methodName: string): Promise<PlaybackState> {
  const state = await stateOf(target);
  if (!state.hasCurrent) throw new Error(`${methodName}: AnimationPlayer has no current animation.`);
  return state;
}

async function isPlayerPlaying(target: MethodTarget): Promise<boolean> {
  return (await stateOf(target)).isPlaying;
}

export const ANIMATION_PLAYER_PLAYBACK_METHODS: Readonly<Record<string, PortedMethod>> = {
  play: {
    minArguments: 0,
    maxArguments: 4,
    run: async (target, [name = '', blend = -1, speed = 1, fromEnd = false], methodName) => {
      const call = {
        name: stringArgument(name, methodName, 1),
        customBlend: floatArgument(blend, methodName, 2),
        speed: floatArgument(speed, methodName, 3),
        fromEnd: boolArgument(fromEnd, methodName, 4),
      };
      await play(target, call, methodName);
      return null;
    },
  },
  // animation_player.cpp:398-400
  play_backwards: {
    minArguments: 0,
    maxArguments: 2,
    run: async (target, [name = '', blend = -1], methodName) => {
      const customBlend = floatArgument(blend, methodName, 2);
      await play(
        target,
        { name: stringArgument(name, methodName, 1), customBlend, speed: -1, fromEnd: true },
        methodName
      );
      return null;
    },
  },
  // animation_player.cpp:640-642
  pause: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      const before = await stateOf(target);
      const playhead = positionOf(target);
      target.playback().seek(nodePath(target), { ...before, isPlaying: false, playhead });
      return null;
    },
  },
  // animation_player.cpp:790-808
  stop: {
    minArguments: 0,
    maxArguments: 1,
    run: async (target, [keepState = false], methodName) => {
      const isPoseKept = boolArgument(keepState, methodName, 1);
      const { animation, speed, keptPose } = await stateOf(target);
      // animation_player.cpp:664
      const isSeekRefused = !isPoseKept && (await target.readStored('active')) === false;
      const holdsPose = isPoseKept || isSeekRefused;
      // A held pose stays the way it was drawn: the speed reset (:802) shows only through the next play.
      if (!holdsPose) target.playback().straighten(nodePath(target));
      target.playback().seek(nodePath(target), {
        animation,
        isPlaying: false,
        playhead: isSeekRefused ? positionOf(target) : 0,
        // A second kept stop holds the first one's pose (animation_player.cpp:797).
        keptPose: holdsPose ? (keptPose ?? positionOf(target)) : null,
        speed: holdsPose ? speed : 1,
        hasCurrent: false,
      });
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
      const { animation, isPlaying } = await stateOf(target);
      return sceneValueOf({ type: T.STRING_NAME, value: isPlaying ? animation : '' });
    },
  },
  get_assigned_animation: {
    accessor: { role: 'getter', property: 'assigned_animation' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => sceneValueOf({ type: T.STRING_NAME, value: (await stateOf(target)).animation }),
  },
  // animation_player.cpp:702-705, animation_mixer.cpp:2062-2064
  advance: {
    minArguments: 1,
    maxArguments: 1,
    run: async (target, [delta], methodName) => {
      const before = await stateOf(target);
      if (!before.hasCurrent) return null;
      const timing = await timingOf(target, (await animationSet(target)).get(before.animation));
      const speedScale = numberOf(await target.readStored('speed_scale'), 1);
      const speed = playingSpeed(target, speedScale * before.speed);
      const step = processPlayback(
        { position: positionOf(target), speed },
        timing,
        floatArgument(delta!, methodName, 1)
      );
      // The stored speed takes the direction over from the turn.
      target.playback().straighten(nodePath(target));
      target.playback().seek(nodePath(target), {
        ...before,
        playhead: step.position,
        speed: Math.sign(step.speed) === Math.sign(speedScale * before.speed) ? before.speed : -before.speed,
        isPlaying: before.isPlaying && !step.isEnded,
      });
      return null;
    },
  },
  get_current_animation_position: {
    accessor: { role: 'getter', property: 'current_animation_position' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target, _args, methodName) => {
      await currentState(target, methodName);
      return positionOf(target);
    },
  },
  get_current_animation_length: {
    accessor: { role: 'getter', property: 'current_animation_length' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target, _args, methodName) => {
      const { animation } = await currentState(target, methodName);
      return (await timingOf(target, (await animationSet(target)).get(animation))).length;
    },
  },
};

// animation_player.cpp:148-153
export async function readyAnimationPlayer(target: MethodTarget): Promise<void> {
  const path = nodePath(target);
  if (target.playback().of(path)) return;
  const animation = await startedAnimation(target);
  if (animation === '' || target.playback().of(path)) return;
  target.playback().seek(path, {
    animation,
    isPlaying: true,
    playhead: 0,
    keptPose: null,
    speed: 1,
    hasCurrent: true,
  });
}
