import * as THREE from 'three';
import type { Binding } from '../uniforms/bindingTable.js';
import { SCENE_DATA } from './sceneDataBlock.js';

/** A ReflectionProbe as its row reads it (`light_storage.cpp:1786-1825`). */
export interface ReflectionProbe {
  /** Probe space to world space, its scale dropped as Godot's probe drops it. */
  readonly transform: THREE.Matrix4;
  readonly size: THREE.Vector3;
  readonly originOffset: THREE.Vector3;
  readonly intensity: number;
  readonly blendDistance: number;
  readonly ambientMode: number;
  /** The ambient colour in linear, times its energy. */
  readonly ambient: THREE.Color;
  readonly cullMask: number;
  readonly isInterior: boolean;
  readonly boxProjection: boolean;
  /** The probe's layer of the reflection atlas. */
  readonly atlasLayer: number;
  /** The exposure the capture was taken at, 1 for none. */
  readonly capturedExposure: number;
}

/** The probes a render shows, with the atlas they were captured into. */
export interface ReflectionProbes {
  /** In Godot's order (`light_storage.cpp:1760-1772`): each probe's index in the cluster is its place here. */
  readonly probes: readonly ReflectionProbe[];
  /** The octmaps of every probe, one layer each, a roughness level each mip. */
  readonly atlas: THREE.Texture;
  /** The share of a layer's width the octmap fills inside its border (`paddedOctmap`). */
  readonly borderSize: number;
  /** The render's camera exposure factor, null for a render with no CameraAttributes. */
  readonly renderExposure: number | null;
}

/** `ReflectionData`'s words in std430 (`light_data_inc.glsl:37-55`). */
const REFLECTION_WORDS = 36;

/** The `reflections` buffer of `probes`, seen from a camera at `cameraWorld`. */
export function reflectionWords(
  probes: readonly ReflectionProbe[],
  cameraWorld: THREE.Matrix4,
  renderExposure: number | null
): Uint32Array {
  const words = new Uint32Array(probes.length * REFLECTION_WORDS);
  const floats = new Float32Array(words.buffer);
  const localMatrix = new THREE.Matrix4();
  probes.forEach((probe, index) => {
    const at = index * REFLECTION_WORDS;
    const { size, originOffset, ambient } = probe;
    floats.set([size.x / 2, size.y / 2, size.z / 2, probe.atlasLayer], at);
    floats.set([originOffset.x, originOffset.y, originOffset.z], at + 4);
    words[at + 7] = probe.cullMask >>> 0;
    floats.set([ambient.r, ambient.g, ambient.b, probe.intensity, probe.blendDistance], at + 8);
    words.set([probe.isInterior ? 0 : 1, probe.boxProjection ? 1 : 0, probe.ambientMode], at + 13);
    floats[at + 16] = renderExposure === null ? 1 : renderExposure / probe.capturedExposure;
    // `(p_camera_inverse_transform * transform).inverse()` (`light_storage.cpp:1824`).
    localMatrix.copy(probe.transform).invert().multiply(cameraWorld);
    floats.set(localMatrix.elements, at + 20);
  });
  return words;
}

/** The scene data member the probes read (`render_scene_data_rd.cpp:146-147`). */
export const REFLECTION_SCENE_BINDINGS: readonly Binding<{ readonly reflectionProbes?: ReflectionProbes }>[] =
  [
    {
      uniform: `${SCENE_DATA}.reflection_atlas_border_size`,
      godot: 'render_scene_data_rd.cpp:146-147',
      // The border's width, then the octmap's (`renderer_scene_render_rd.cpp:1402-1405`).
      value: ({ reflectionProbes }) => {
        if (!reflectionProbes) return new THREE.Vector2(0, 0);
        const filled = reflectionProbes.borderSize;
        return new THREE.Vector2((1 - filled) / 2, filled);
      },
    },
  ];
