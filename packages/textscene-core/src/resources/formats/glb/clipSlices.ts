import * as THREE from 'three';
import type { ClipSlice } from '../../../godot/import/animationImport.js';
import { setImportedLoopMode } from './importedLoopMode';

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

// gltf_document.cpp:5607-5655, resource_importer_scene.cpp:1960-2084
export function sliceClip(
  clip: THREE.AnimationClip,
  slices: readonly ClipSlice[],
  fps: number
): THREE.AnimationClip[] {
  // Bound allocations from untrusted frame ranges across all slices of this source.
  let remaining = 32 * 1024 * 1024;
  const interpolants = clip.tracks.map((track) => (track as GltfTrack).createInterpolant());
  const stride = interpolants.reduce((sum, interpolant) => sum + interpolant.valueSize, 1);
  return slices.map(({ name, from, to, loopMode }) => {
    const end = Math.min(to, clip.duration);
    const first = Math.round(from * fps);
    const last = Math.round(end * fps);
    // Include the exact endpoint once, whether it falls on a frame or between frames.
    const count = from > end ? 2 : last - first + (Math.fround(last / fps) < end ? 2 : 1);
    remaining -= count * stride;
    if (!(remaining >= 0) || !Number.isSafeInteger(first) || !(fps > 0)) {
      throw new RangeError('Invalid animation slice range');
    }
    const samples = new Float32Array(count);
    for (let i = 0; i < count - 1; i++) samples[i] = (first + i) / fps;
    samples[count - 1] = end;
    if (from > end) samples[0] = end;
    const times = from > end ? new Float32Array([0, to - from]) : samples.map((time) => time - from);
    const tracks = clip.tracks.map((track, i) => bakeTrack(track, interpolants[i]!, samples, times));
    const result = new THREE.AnimationClip(name, Math.fround(to - from), tracks);
    setImportedLoopMode(result, loopMode);
    return result;
  });
}
