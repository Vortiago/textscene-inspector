/**
 * The loop mode and name Godot's scene importer gives an imported glTF clip after the glTF importer
 * (`gltfImportNames.ts`): the name suffix rule, then the sidecar's `_subresources` entry.
 */

import { indexedKeyRegex } from '../classdb/indexedKey.js';
import { stringToInt } from '../string/string.js';
import { AnimationLoopMode } from '../scene/animation.js';
import type { GltfClip } from './gltfImportNames.js';

export interface ClipImportOptions {
  /** `nodes/use_name_suffixes` (`resource_importer_scene.cpp:640-645`), true by default. */
  useNameSuffixes: boolean;
  /**
   * `settings/loop_mode` of each `_subresources.animations` entry, by the clip's final name. An
   * entry without the key reads as its default, LOOP_NONE (`resource_importer_scene.cpp:1337-1344`).
   */
  sidecarLoopModes: ReadonlyMap<string, number>;
  fps: number;
  // An empty entry removes the source too (resource_importer_scene.cpp:1332-1334,2096).
  slices: ReadonlyMap<string, readonly ClipSlice[]>;
}

export interface ClipSlice {
  name: string;
  from: number;
  to: number;
  loopMode: number;
}

// resource_importer_scene.cpp:2532,3207-3210
export const DEFAULT_ANIMATION_FPS = 30;

function integer(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;
}

export function sliceAmount(entry: Record<string, unknown>): number {
  return integer(entry['slices/amount']);
}

const SLICE_NAME = indexedKeyRegex('^slice_(#)/name$', 'is_valid_int');

// resource_importer_scene.cpp:1325-1326,1949-1957,2192-2198
export function slicesOf(entry: Record<string, unknown>, fps: number): ClipSlice[] {
  const amount = sliceAmount(entry);
  const slices: ClipSlice[] = [];
  // Walk only named entries so a sparse sidecar cannot force a loop up to the declared amount.
  const indices: number[] = [];
  for (const key of Object.keys(entry)) {
    const text = SLICE_NAME.exec(key)?.[1];
    if (!text) continue;
    const index = stringToInt(text);
    if (index > 0 && index <= amount && text === String(index)) indices.push(index);
  }
  indices.sort((a, b) => a - b);
  for (const index of indices) {
    const prefix = `slice_${index}/`;
    const name = entry[prefix + 'name'];
    // animation_library.cpp:35-37,48
    if (typeof name !== 'string' || !name || /[/:,[]/.test(name)) continue;
    const from = Math.fround(integer(entry[prefix + 'start_frame']) / fps);
    const to = Math.fround(integer(entry[prefix + 'end_frame']) / fps);
    if (from < to && Number.isFinite(to - from)) {
      slices.push({ name, from, to, loopMode: integer(entry[prefix + 'loop_mode']) });
    }
  }
  return slices;
}

interface ImportedClip {
  /** The name after the importer strips a loop suffix. */
  name: string;
  loopMode: number;
}

/** The suffixes `_pre_fix_node` tests in this order (`resource_importer_scene.cpp:746-756`). */
const LOOP_SUFFIXES = ['loop_mode', 'loop', 'cycle'] as const;

/** How the scene importer imports `clip`: the suffix rule, then the sidecar entry under the name that remains. */
export function importedClip(
  clip: GltfClip,
  options: ClipImportOptions,
  names?: ReadonlySet<string>
): ImportedClip {
  let loopMode: number = clip.loops ? AnimationLoopMode.LINEAR : AnimationLoopMode.NONE;
  let name = clip.name;
  if (options.useNameSuffixes) {
    for (const suffix of LOOP_SUFFIXES) {
      const stripped = withoutMarker(name, suffix);
      if (stripped === null) continue;
      loopMode = AnimationLoopMode.LINEAR;
      if (!names?.has(stripped)) name = stripped;
    }
  }
  return { name, loopMode: options.sidecarLoopModes.get(name) ?? loopMode };
}

/** The name without the trailing digits, control characters, spaces and `_` that Blender appends. */
function trimmedName(name: string): string {
  let end = name.length;
  while (end > 0 && isTrailingFiller(name.charCodeAt(end - 1))) end--;
  return name.slice(0, end);
}

function isTrailingFiller(code: number): boolean {
  const isDigit = code >= 0x30 && code <= 0x39;
  return isDigit || code <= 32 || code === 0x5f;
}

/**
 * `name` without the `marker` suffix, or null when it has none: `_teststr` and `_fixstr`
 * (`resource_importer_scene.cpp:403-445`). The trailing filler is tested without and kept after.
 */
function withoutMarker(name: string, marker: string): string | null {
  const what = trimmedName(name);
  const filler = name.slice(what.length);
  const lower = what.toLowerCase();
  // Detected case-insensitively but removed case-sensitively: `_fixstr` calls `String::replace`.
  if (lower.includes(`$${marker}`)) return what.replaceAll(`$${marker}`, '') + filler;
  if (lower.endsWith(`-${marker}`) || lower.endsWith(`_${marker}`)) {
    return what.slice(0, what.length - (marker.length + 1)) + filler;
  }
  return null;
}
