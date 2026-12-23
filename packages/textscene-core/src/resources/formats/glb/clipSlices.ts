import * as THREE from 'three';
import type { ClipSlice } from '../../../godot/import/animationImport.js';
import { setClipLoopMode } from '../../../r3f/animation/clipLoopMode';

// GLTFLoader installs this factory on the track, including its custom CUBICSPLINE interpolant.
type GltfTrack = THREE.KeyframeTrack & { createInterpolant(): THREE.Interpolant };

function bakeTrack(
  track: THREE.KeyframeTrack,
  interpolant: THREE.Interpolant,
  samples: Float32Array,
  times: Float32Array
): THREE.KeyframeTrack {
  const values = new Float32Array(samples.length * interpolant.valueSize);
  for (let i = 0; i < samples.length; i++) {
    values.set(interpolant.evaluate(samples[i]!), i * interpolant.valueSize);
  }
  const Track =
    track.ValueTypeName === 'quaternion'
      ? THREE.QuaternionKeyframeTrack
      : track.ValueTypeName === 'number'
        ? THREE.NumberKeyframeTrack
        : THREE.VectorKeyframeTrack;
  return new Track(track.name, times, values);
}

// Limit time and value buffers to 128 MiB per preview, including intermediate cuts.
export const MAX_BAKED_FLOATS = 32 * 1024 * 1024;

export class SliceRangeError extends RangeError {}

function interpolantsOf(clip: THREE.AnimationClip) {
  return clip.tracks.map((track) => (track as GltfTrack).createInterpolant());
}

interface PlannedClip {
  name: string;
  duration: number;
  loopMode: number;
  stride: number;
  clip?: THREE.AnimationClip;
}

export type ClipSource = THREE.AnimationClip | PlannedClip;

export function bakedClip(source: ClipSource): THREE.AnimationClip {
  return 'tracks' in source ? source : source.clip!;
}

export class ClipBakePlan {
  private floats = 0;
  private readonly jobs: (() => void)[] = [];

  constructor(private readonly fps: number) {}

  get requiredFloats(): number {
    return this.floats;
  }

  add(source: ClipSource, slices: readonly ClipSlice[]): PlannedClip[] {
    const { fps } = this;
    if (!(fps > 0 && Number.isFinite(fps))) {
      throw new SliceRangeError(`Expected a finite positive animation/fps, got ${fps}`);
    }
    if (slices.length === 0) return [];
    // Chained cuts inherit the sampled width before their input tracks exist.
    let interpolants: THREE.Interpolant[] | undefined;
    let stride: number;
    if ('tracks' in source) {
      interpolants = interpolantsOf(source);
      stride = interpolants.reduce((sum, interpolant) => sum + interpolant.valueSize, 1);
    } else {
      stride = source.stride;
    }
    return slices.map(({ name, from, to, loopMode }) => {
      const end = Math.min(to, source.duration);
      const first = Math.round(from * fps);
      const last = Math.round(end * fps);
      // Include the exact endpoint once, whether it falls on a frame or between frames.
      const count = from > end ? 2 : last - first + (Math.fround(last / fps) < end ? 2 : 1);
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) {
        throw new SliceRangeError(
          `Slice '${name}' needs safe integer frames, got ${first} to ${last} at ${fps} fps`
        );
      }
      this.floats += count * stride;
      if (this.floats > MAX_BAKED_FLOATS) {
        throw new SliceRangeError(
          `Slice '${name}' (frames ${first} to ${last} at ${fps} fps) brings the total to ${this.floats} floats, exceeding the ${MAX_BAKED_FLOATS} limit`
        );
      }
      const result: PlannedClip = { name, duration: Math.fround(to - from), loopMode, stride };
      this.jobs.push(() => {
        const clip = bakedClip(source);
        const inputs = (interpolants ??= interpolantsOf(clip));
        const samples = new Float32Array(count);
        for (let i = 0; i < count - 1; i++) samples[i] = (first + i) / fps;
        samples[count - 1] = end;
        if (from > end) samples[0] = end;
        const times = from > end ? new Float32Array([0, to - from]) : samples.map((time) => time - from);
        const tracks = clip.tracks.map((track, i) => bakeTrack(track, inputs[i]!, samples, times));
        result.clip = new THREE.AnimationClip(name, result.duration, tracks);
        setClipLoopMode(result.clip, result.loopMode);
      });
      return result;
    });
  }

  // gltf_document.cpp:5607-5655, resource_importer_scene.cpp:1960-2084
  bake(): void {
    for (const job of this.jobs) job();
  }
}
