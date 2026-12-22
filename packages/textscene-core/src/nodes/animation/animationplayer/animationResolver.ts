/**
 * Resolves an AnimationPlayer's libraries into typed GodotAnimations, THREE-free and React-free, so a
 * linter rule can use it too. The tracks of each Animation are read by `trackParser.ts`.
 */

import type { TscnInternalResource } from '../../../parser/types';
import { EXT_RESOURCE_CALL_ANYWHERE_RE, dictSubResourceEntries } from '../../../godot/variant/resourceRef.js';
import { literalText } from '../../../godot/string/string.js';
import { findSubResource } from '../../../resources/SubResourceResolver.js';
import { ANIM_MIN_LENGTH, AnimationLoopMode } from '../../../godot/scene/animation.js';
import type { AnimationLibraryRef } from './types';
import { extractNodePathInner, numberOr, parseTracks, trackEnabled, type GodotTrack } from './trackParser';

export interface GodotAnimation {
  name: string;
  length: number;
  loopMode: number;
  step: number;
  tracks: GodotTrack[];
}

export function resolveAnimations(
  libraries: readonly AnimationLibraryRef[],
  internalResources: readonly TscnInternalResource[]
): GodotAnimation[] {
  const animations: GodotAnimation[] = [];
  for (const lib of libraries) {
    const libResource = findSubResource(internalResources, lib.subResourceId);
    if (!libResource || libResource.type !== 'AnimationLibrary') continue;

    const dataStr = libResource.data['_data'];
    if (!dataStr) continue;

    const prefix = lib.name === '' ? '' : `${lib.name}/`;
    for (const [name, animId] of parseLibraryData(dataStr)) {
      const animResource = findSubResource(internalResources, animId);
      if (!animResource || animResource.type !== 'Animation') continue;
      animations.push(parseAnimation(prefix + name, animResource));
    }
  }
  return animations;
}

/**
 * Raw relative NodePath strings on every 'audio' track, for the AudioStreamPlayer linters:
 * `AnimationMixer` plays an audio track through its own playback and never reads the target's
 * `stream` (animation_mixer.cpp:891-898). Separate from `resolveAnimations`, which drops 'audio'
 * tracks, so this never touches the render path.
 */
export function resolveAudioTrackPaths(
  libraries: readonly AnimationLibraryRef[],
  internalResources: readonly TscnInternalResource[]
): string[] {
  const paths: string[] = [];
  for (const lib of libraries) {
    const libResource = findSubResource(internalResources, lib.subResourceId);
    if (!libResource || libResource.type !== 'AnimationLibrary') continue;

    const dataStr = libResource.data['_data'];
    if (!dataStr) continue;

    for (const [, animId] of parseLibraryData(dataStr)) {
      const animResource = findSubResource(internalResources, animId);
      if (!animResource || animResource.type !== 'Animation') continue;
      paths.push(...audioTrackPaths(animResource.data));
    }
  }
  return paths;
}

/** Every enabled audio track's raw NodePath inner string within one Animation resource's data. */
function audioTrackPaths(data: Readonly<Record<string, string>>): string[] {
  const paths: string[] = [];
  for (let i = 0; data[`tracks/${i}/type`] !== undefined; i++) {
    if (!trackEnabled(data, i)) continue;
    const type = literalText(data[`tracks/${i}/type`] ?? '');
    if (type !== 'audio') continue;
    const inner = extractNodePathInner(data[`tracks/${i}/path`] ?? '');
    if (inner !== null) paths.push(inner);
  }
  return paths;
}

/** @canonical Whether an AnimationMixer keeps libraries under a raw property key */
export function isLibraryKey(key: string): boolean {
  return key === 'libraries' || key.startsWith('libraries/');
}

/** Whether the node holds a library in a file, or an inline one that names a clip in a file. */
export function hasClipsInFiles(
  rawProperties: Readonly<Record<string, string>>,
  libraries: readonly AnimationLibraryRef[],
  internalResources: readonly TscnInternalResource[]
): boolean {
  const holdsLibraryInFile = Object.entries(rawProperties).some(
    ([key, value]) => isLibraryKey(key) && EXT_RESOURCE_CALL_ANYWHERE_RE.test(value)
  );
  return holdsLibraryInFile || libraries.some((library) => namesClipInFile(library, internalResources));
}

function namesClipInFile(
  { subResourceId }: AnimationLibraryRef,
  internalResources: readonly TscnInternalResource[]
): boolean {
  const library = findSubResource(internalResources, subResourceId);
  if (library?.type !== 'AnimationLibrary') return false;
  const clips = library.data['_data'];
  return clips !== undefined && EXT_RESOURCE_CALL_ANYWHERE_RE.test(clips);
}

/** Whether Godot gives the node a clip that {@link resolveAnimations} leaves out: in a file, or from 3.x. */
export function hasUnreadClips(
  rawProperties: Readonly<Record<string, string>>,
  libraries: readonly AnimationLibraryRef[],
  internalResources: readonly TscnInternalResource[]
): boolean {
  return (
    Object.keys(rawProperties).some((key) => key.startsWith('anims/')) ||
    hasClipsInFiles(rawProperties, libraries, internalResources)
  );
}

/**
 * `_data`'s `"name": SubResource(…)` clips. An empty name is skipped:
 * `add_animation` refuses it (`animation_library.cpp:35-36,48`,
 * `is_valid_animation_name`: `!(p_name.is_empty() || …)`).
 */
function parseLibraryData(dataStr: string): Array<[string, string]> {
  return dictSubResourceEntries(dataStr)
    .filter(({ key }) => key !== '')
    .map(({ key, id }) => [key, id]);
}

function parseAnimation(name: string, resource: TscnInternalResource): GodotAnimation {
  const data = resource.data;
  return {
    name,
    length: Math.max(numberOr(data['length'], 1.0), ANIM_MIN_LENGTH),
    loopMode: numberOr(data['loop_mode'], AnimationLoopMode.NONE),
    step: numberOr(data['step'], 0.1),
    tracks: parseTracks(data),
  };
}
