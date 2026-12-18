import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';
import { decodeSpriteFrames } from '../../resources/textures/spriteframes/decode.js';
import {
  clipDuration,
  frameAndProgressAt,
  timeOfFrame,
} from '../../resources/textures/spriteframes/playback.js';
import {
  animationAfterFrames,
  replayedSprite,
  type LoadingSprite,
  type SpriteWriteReading,
} from '../../resources/textures/spriteframes/loadingSprite.js';
import type { SpriteFramesAnimation } from '../../resources/textures/spriteframes/types.js';
import { sceneValueOf, valueOfSceneValue } from '../variant.js';
import {
  boolArgument,
  floatArgument,
  nodePath,
  resourceArgument,
  intArgument,
  stringArgument,
  valueArguments,
  type MethodTarget,
  type PortedMethod,
} from '../portedMethod.js';
import type { PlaybackMove, PlaybackState } from './scenePlayback.js';
import { isBackward, nameOf, nameOfVariant, numberOf } from './playbackTarget.js';

type Animations = ReadonlyMap<string, SpriteFramesAnimation>;

function resourcePathOf(value: VariantValue | null): string | undefined {
  return value?.type === T.OBJECT ? value.resource?.path : undefined;
}

/** The animations of a SpriteFrames by name, null where none loads (`frames.is_null()`). */
async function animationsAt(target: MethodTarget, path: string | undefined): Promise<Animations | null> {
  const resource = path ? await target.resource(path) : null;
  return resource ? (decodeSpriteFrames(resource.properties, String)?.animations ?? new Map()) : null;
}

async function framesPathOf(target: MethodTarget): Promise<string | undefined> {
  const frames = await target.readStored('sprite_frames');
  return resourcePathOf(typeof frames === 'object' && frames !== null ? valueOfSceneValue(frames) : null);
}

async function framesOf(target: MethodTarget): Promise<Animations | null> {
  return animationsAt(target, await framesPathOf(target));
}

const VARIANT_READING: SpriteWriteReading<VariantValue> = {
  resourceRef: resourcePathOf,
  name: nameOfVariant,
  number: (value, fallback) => numberOf(sceneValueOf(value), fallback),
};

/** The sprite the node's texts and the calls' writes leave, each SpriteFrames loaded from its own path. */
async function loadedSpriteOf(target: MethodTarget): Promise<LoadingSprite> {
  const { texts } = await target.ownTexts();
  const framesByPath = new Map<string, Animations | null>();
  for (const [property, value] of texts) {
    const path = property === 'sprite_frames' ? resourcePathOf(value) : undefined;
    if (path !== undefined && !framesByPath.has(path))
      framesByPath.set(path, await animationsAt(target, path));
  }
  return replayedSprite(texts, VARIANT_READING, (path) => framesByPath.get(path) ?? null);
}

// animated_sprite_2d.cpp:327-329
async function clearAbsentAutoplay(target: MethodTarget, animations: Animations): Promise<void> {
  const autoplay = nameOf(await target.readStored('autoplay'));
  if (autoplay !== '' && !animations.has(autoplay)) await target.writeStored('autoplay', '');
}

/** A running scene plays `autoplay` on ready where the frames hold it (`animated_sprite_2d.cpp:186-190`). */
function startedAnimation(frames: ReadonlyMap<string, SpriteFramesAnimation> | null, autoplay: string) {
  return (frames?.get(autoplay)?.frames.length ?? 0) > 0 ? autoplay : '';
}

/** The node's playback: the calls', else the one a running scene's ready starts on the stored frame. */
async function stateOf(target: MethodTarget): Promise<PlaybackState> {
  const state = target.playback().of(nodePath(target));
  if (state) return state;
  const frames = await framesOf(target);
  const loaded = await loadedSpriteOf(target);
  const started = startedAnimation(frames, nameOf(await target.readStored('autoplay')));
  const animation = started || loaded.animation;
  const clip = frames?.get(animation);
  // `play(autoplay)` keeps the frame of the animation it already shows (:494-513).
  const isLoadedClip = clip && animation === loaded.animation;
  const playhead = isLoadedClip ? timeOfFrame(clip, loaded.frame, loaded.progress) : 0;
  return {
    animation,
    isPlaying: started !== '',
    playhead,
    keptPose: null,
    seeks: 0,
    speed: 1,
    hasCurrent: false,
  };
}

function positionOf(target: MethodTarget, state: PlaybackState): number {
  return target.playback().position(nodePath(target)) ?? state.playhead;
}

/** `get_playing_speed` (:394-399). */
async function playingSpeed(target: MethodTarget, state: PlaybackState): Promise<number> {
  return state.isPlaying ? numberOf(await target.readStored('speed_scale'), 1) * state.speed : 0;
}

/** `frame` and `frame_progress`: where the playback stands, else what the node stores. */
async function frameAndProgress(target: MethodTarget): Promise<{ frame: number; progress: number }> {
  const state = await stateOf(target);
  const clip = (await framesOf(target))?.get(state.animation);
  const isMoved = target.playback().of(nodePath(target)) !== null || state.isPlaying;
  if (!clip || !isMoved) {
    const { frame, progress } = await loadedSpriteOf(target);
    return { frame, progress };
  }
  const isMovingBack = isBackward(await playingSpeed(target, state));
  return frameAndProgressAt(clip, positionOf(target, state), isMovingBack);
}

interface PlayCall {
  readonly name: string;
  readonly speed: number;
  readonly fromEnd: boolean;
}

// animated_sprite_2d.cpp:477-518
async function play(target: MethodTarget, { name, speed, fromEnd }: PlayCall, methodName: string) {
  const before = await stateOf(target);
  const animation = name === '' ? before.animation : name;
  const clip = (await framesOf(target))?.get(animation);
  if (!clip) throw new Error(`${methodName}: There is no animation with name '${animation}'.`);
  if (clip.frames.length === 0) return;
  const end = clipDuration(clip);
  const playing = { ...before, animation, isPlaying: true, keptPose: null, speed };
  const path = nodePath(target);
  if (animation !== before.animation) {
    await target.writeStored('animation', sceneValueOf({ type: T.STRING_NAME, value: animation }));
    target.playback().seek(path, { ...playing, playhead: fromEnd ? end : 0 });
    return;
  }
  const position = positionOf(target, before);
  const backward = isBackward(numberOf(await target.readStored('speed_scale'), 1) * speed);
  if (fromEnd && backward && position <= 0) target.playback().seek(path, { ...playing, playhead: end });
  else if (!fromEnd && !backward && position >= end)
    target.playback().seek(path, { ...playing, playhead: 0 });
  else if (before.isPlaying && target.playback().of(path))
    target.playback().update(path, { ...before, speed });
  else target.playback().seek(path, { ...playing, playhead: position });
}

/** `_stop_internal(true)`: the first frame, at the speed of no custom scale (:524-532). */
function stopped(state: PlaybackState): PlaybackMove {
  return { ...state, isPlaying: false, playhead: 0, speed: 1 };
}

// animated_sprite_2d.cpp:359-388
async function setFrameAndProgress(target: MethodTarget, frame: number, progress: number): Promise<void> {
  const frames = await framesOf(target);
  if (!frames) return;
  const state = await stateOf(target);
  const clip = frames.get(state.animation);
  const end = clip ? Math.max(0, clip.frames.length - 1) : Infinity;
  const clamped = Math.min(Math.max(frame, 0), end);
  if (clip && (target.playback().of(nodePath(target)) || state.isPlaying)) {
    target.playback().seek(nodePath(target), { ...state, playhead: timeOfFrame(clip, clamped, progress) });
    return;
  }
  await target.writeStored('frame', clamped);
  await target.writeStored('frame_progress', progress);
}

// animated_sprite_2d.cpp:553-589
async function setAnimation(target: MethodTarget, name: string, methodName: string): Promise<void> {
  const before = await stateOf(target);
  if (name === before.animation) return;
  const path = nodePath(target);
  const frames = await framesOf(target);
  const clip = frames?.get(name);
  const animation = frames ? name : '';
  await target.writeStored('animation', sceneValueOf({ type: T.STRING_NAME, value: animation }));
  if (!clip || clip.frames.length === 0) {
    target.playback().seek(path, stopped({ ...before, animation }));
    if (!frames) throw new Error(`${methodName}: There is no animation with name '${name}'.`);
    // `get_frame_count` refuses a name the frames lack, and the sprite keeps it (sprite_frames.cpp:71).
    if (name !== '' && !clip) throw new Error(`${methodName}: Animation '${name}' doesn't exist.`);
    return;
  }
  const backward = isBackward(await playingSpeed(target, before));
  const playhead = backward ? clipDuration(clip) : 0;
  if (target.playback().of(path) || before.isPlaying)
    target.playback().seek(path, { ...before, animation: name, playhead });
  else await setFrameAndProgress(target, 0, 0);
}

export const ANIMATED_SPRITE_PLAYBACK_METHODS: Readonly<Record<string, PortedMethod>> = {
  play: {
    minArguments: 0,
    maxArguments: 3,
    run: async (target, [name = '', speed = 1, fromEnd = false], methodName) => {
      const call = {
        name: stringArgument(name, methodName, 1),
        speed: floatArgument(speed, methodName, 2),
        fromEnd: boolArgument(fromEnd, methodName, 3),
      };
      await play(target, call, methodName);
      return null;
    },
  },
  // animated_sprite_2d.cpp:520-522
  play_backwards: {
    minArguments: 0,
    maxArguments: 1,
    run: async (target, [name = ''], methodName) => {
      await play(target, { name: stringArgument(name, methodName, 1), speed: -1, fromEnd: true }, methodName);
      return null;
    },
  },
  pause: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      const before = await stateOf(target);
      const playhead = positionOf(target, before);
      target.playback().seek(nodePath(target), { ...before, isPlaying: false, playhead });
      return null;
    },
  },
  stop: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => {
      target.playback().seek(nodePath(target), stopped(await stateOf(target)));
      return null;
    },
  },
  is_playing: {
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => (await stateOf(target)).isPlaying,
  },
  get_frame: {
    accessor: { role: 'getter', property: 'frame' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => (await frameAndProgress(target)).frame,
  },
  get_frame_progress: {
    accessor: { role: 'getter', property: 'frame_progress' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => (await frameAndProgress(target)).progress,
  },
  // animated_sprite_2d.cpp:343-345
  set_frame: {
    accessor: { role: 'setter', property: 'frame' },
    minArguments: 1,
    maxArguments: 1,
    run: async (target, [frame], methodName) => {
      const backward = isBackward(await playingSpeed(target, await stateOf(target)));
      await setFrameAndProgress(target, intArgument(frame!, methodName, 1), backward ? 1 : 0);
      return null;
    },
  },
  // animated_sprite_2d.cpp:351-353
  set_frame_progress: {
    accessor: { role: 'setter', property: 'frame_progress' },
    minArguments: 1,
    maxArguments: 1,
    run: async (target, [progress], methodName) => {
      const { frame } = await frameAndProgress(target);
      await setFrameAndProgress(target, frame, floatArgument(progress!, methodName, 1));
      return null;
    },
  },
  set_frame_and_progress: {
    minArguments: 2,
    maxArguments: 2,
    run: async (target, [frame, progress], methodName) => {
      await setFrameAndProgress(
        target,
        intArgument(frame!, methodName, 1),
        floatArgument(progress!, methodName, 2)
      );
      return null;
    },
  },
  get_animation: {
    accessor: { role: 'getter', property: 'animation' },
    minArguments: 0,
    maxArguments: 0,
    run: async (target) => sceneValueOf({ type: T.STRING_NAME, value: (await stateOf(target)).animation }),
  },
  // animated_sprite_2d.cpp:305-331: an unchanged resource returns before the stop.
  set_sprite_frames: {
    accessor: { role: 'setter', property: 'sprite_frames' },
    minArguments: 1,
    maxArguments: 1,
    run: async (target, [value], methodName) => {
      const frames = resourceArgument(value!, methodName, 1);
      if (resourcePathOf(valueOfSceneValue(frames)) === (await framesPathOf(target))) return null;
      const path = nodePath(target);
      const before = await stateOf(target);
      const isMoved = target.playback().of(path) !== null || before.isPlaying;
      await target.writeStored('sprite_frames', frames);
      const animations = await framesOf(target);
      if (animations) await clearAbsentAutoplay(target, animations);
      if (!isMoved) return null;
      const animation = animations ? animationAfterFrames(animations, before.animation) : before.animation;
      target.playback().seek(path, stopped({ ...before, animation }));
      return null;
    },
  },
  set_animation: {
    accessor: { role: 'setter', property: 'animation' },
    minArguments: 1,
    maxArguments: 1,
    run: async (target, args, methodName) => {
      const [name] = valueArguments(args, methodName);
      await setAnimation(target, stringArgument(name!, methodName, 1), methodName);
      return null;
    },
  },
};

// animated_sprite_2d.cpp:186-190
export async function readyAnimatedSprite(target: MethodTarget): Promise<void> {
  const path = nodePath(target);
  if (target.playback().of(path)) return;
  const state = await stateOf(target);
  if (!state.isPlaying || target.playback().of(path)) return;
  // The game's ready leaves the scene's texts as they are, so the playback alone assigns the animation.
  const { seeks: _unmoved, ...started } = state;
  target.playback().seek(path, started);
}
